/* Client-side multi-algorithm timetable solver for NCHU Course Planner:
 * - BigInt bitmask O(1) conflict detection (5-min resolution across Mon-Fri 08:00-22:00)
 * - Cross-campus transit buffer (optional 30 min gap between NCHU <-> NTCU)
 * - 3 switchable algorithms: Beam Search (beam), CSP Backtracking + MRV (csp), Multi-Start Greedy (greedy)
 * - Strict priority tiers:
 *     Tier 1: Major department required courses (matching year first)
 *     Tier 2: Major department electives (matching year boosted)
 *     Tier 3: Requested Gen-Ed / Shared Language courses (capped by genedMode: 0 / 1 / 2)
 *     Tier 4: Other NCHU undergrad electives (plus optional TAICA / NTCU / Evening N01G)
 */
(function (global) {
  "use strict";

  const MathUtil = global.TimetableMath;
  const GRID_START = 8 * 60;
  const GRID_END = 22 * 60;
  const STEP_MIN = 5;
  const SLOTS_PER_DAY = Math.ceil((GRID_END - GRID_START) / STEP_MIN);

  function normalizeTitle(str) {
    return String(str || "")
      .replace(/（/g, "(")
      .replace(/）/g, ")")
      .trim()
      .replace(/\s+[A-Za-z0-9]$/, "")
      .replace(/\s+/g, "")
      .toLowerCase();
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function isGenEdCourse(c) {
    return c.category === "gened" || (Array.isArray(c.genedAreas) && c.genedAreas.length > 0);
  }

  function matchesGenedAreas(c, wantedAreas) {
    if (!wantedAreas || wantedAreas.length === 0) return isGenEdCourse(c);
    const areas = Array.isArray(c.genedAreas) ? c.genedAreas : [];
    return wantedAreas.some((a) => areas.includes(a));
  }

  function buildMetaCache(allCourses, periodsMeta) {
    const cache = new Map();
    for (const c of allCourses) {
      const ivs = MathUtil.expandCourseIntervals(c, periodsMeta);
      let mask = 0n;
      let paddedMask = 0n;
      const byDay = {};
      const daySet = new Set();
      let minStart = 9999;
      let valid = ivs.length > 0;

      for (const iv of ivs) {
        if (iv.day < 1 || iv.day > 5) continue;
        daySet.add(iv.day);
        if (iv.startMin < minStart) minStart = iv.startMin;
        byDay[iv.day] = byDay[iv.day] || [];
        byDay[iv.day].push([iv.startMin, iv.endMin]);

        for (const r of iv.exactRanges) {
          const b0 = Math.max(0, Math.floor((r.startMin - GRID_START) / STEP_MIN));
          const b1 = Math.min(SLOTS_PER_DAY, Math.ceil((r.endMin - GRID_START) / STEP_MIN));
          const dayOffset = BigInt((iv.day - 1) * SLOTS_PER_DAY);
          for (let b = b0; b < b1; b++) {
            mask |= 1n << (dayOffset + BigInt(b));
          }
          const p0 = Math.max(0, b0 - 5);
          const p1 = Math.min(SLOTS_PER_DAY, b1 + 5);
          for (let b = p0; b < p1; b++) {
            paddedMask |= 1n << (dayOffset + BigInt(b));
          }
        }
      }

      cache.set(c.id, {
        valid: valid && mask !== 0n,
        mask,
        paddedMask,
        school: c.school,
        byDay,
        days: Array.from(daySet),
        dayMask: Array.from(daySet).reduce((m, d) => m | (1 << d), 0),
        title: normalizeTitle(c.name),
        minStart,
      });
    }
    return cache;
  }

  function stateMasksInit(locked, metaCache) {
    let mask = 0n;
    let nchuPad = 0n;
    let ntcuPad = 0n;
    let total = 0;
    let ntcu = 0;
    let nchu = 0;
    let dayMask = 0;
    let genedCount = 0;
    const usedTitles = new Set();
    for (const c of locked) {
      const m = metaCache.get(c.id);
      if (!m) continue;
      mask |= m.mask;
      const cr = Number(c.credits) || 0;
      if (c.school === "nchu") {
        nchuPad |= m.paddedMask;
        nchu += cr;
      } else {
        ntcuPad |= m.paddedMask;
        ntcu += cr;
      }
      if (isGenEdCourse(c)) genedCount += 1;
      total += cr;
      dayMask |= m.dayMask;
      usedTitles.add(m.title);
    }
    return { chosen: locked.slice(), mask, nchuPad, ntcuPad, total, nchu, ntcu, dayMask, genedCount, usedTitles };
  }

  function canAddToState(st, cand, metaCache, periodsMeta, opts, relaxMax) {
    const m = metaCache.get(cand.id);
    if (!m || !m.valid) return false;
    if (st.usedTitles.has(m.title)) return false;
    if ((st.mask & m.mask) !== 0n) return false;
    if (opts.transitBuffer) {
      if (cand.school === "nchu" && (st.ntcuPad & m.mask) !== 0n) return false;
      if (cand.school === "ntcu" && (st.nchuPad & m.mask) !== 0n) return false;
    }
    const cr = Number(cand.credits) || 0;
    if (!relaxMax) {
      const maxTotal = Math.max(opts.targetCredits + 2, st.total);
      if (st.total + cr > maxTotal) return false;
      if (opts.enforceCrossRules && cand.school === "ntcu") {
        const maxCross =
          (periodsMeta.graduationRules && periodsMeta.graduationRules.maxCrossSchoolCredits) || 6;
        if (st.ntcu + cr > maxCross) return false;
      }
    }
    return true;
  }

  function pushToState(st, cand, metaCache) {
    const m = metaCache.get(cand.id);
    const cr = Number(cand.credits) || 0;
    const nextTitles = new Set(st.usedTitles);
    nextTitles.add(m.title);
    return {
      chosen: st.chosen.concat(cand),
      mask: st.mask | m.mask,
      nchuPad: cand.school === "nchu" ? st.nchuPad | m.paddedMask : st.nchuPad,
      ntcuPad: cand.school === "ntcu" ? st.ntcuPad | m.paddedMask : st.ntcuPad,
      total: st.total + cr,
      nchu: cand.school === "nchu" ? st.nchu + cr : st.nchu,
      ntcu: cand.school === "ntcu" ? st.ntcu + cr : st.ntcu,
      dayMask: st.dayMask | m.dayMask,
      genedCount: st.genedCount + (isGenEdCourse(cand) ? 1 : 0),
      usedTitles: nextTitles,
    };
  }

  function computeIdleGapsMinutes(courses, metaCache) {
    let gapMin = 0;
    for (let d = 1; d <= 5; d++) {
      const segs = [];
      for (const c of courses) {
        const m = metaCache.get(c.id);
        if (m && m.byDay[d]) {
          for (const s of m.byDay[d]) segs.push(s);
        }
      }
      if (segs.length < 2) continue;
      segs.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < segs.length; i++) {
        const diff = segs[i][0] - segs[i - 1][1];
        if (diff > 75) gapMin += diff - 75;
      }
    }
    return gapMin;
  }

  function noteScoreForCourse(course, notesMap) {
    if (!notesMap) return 0;
    const n = notesMap[course.id];
    if (!n) return 0;
    let s = 0;
    if (n.sweet === "sweet") s += 16;
    else if (n.sweet === "hard") s -= 18;
    if (n.workload === "light") s += 14;
    else if (n.workload === "heavy") s -= 14;
    return s;
  }

  function intervalBand(iv) {
    if (iv.startMin >= 18 * 60) return "evening";
    if (iv.startMin >= 12 * 60 + 20) return "afternoon";
    return "morning";
  }

  function getDeptGradeInfo(course, deptCode) {
    if (!deptCode) return null;
    if (course.deptGrades && course.deptGrades[deptCode]) return course.deptGrades[deptCode];
    if (course.deptCode === deptCode) return { grade: course.grade, req: course.required };
    return null;
  }

  function categoryAllowed(c, opts) {
    if (c.category === "ntcu" || c.school === "ntcu") return opts.includeNtcu;
    if (c.category === "ext") {
      // Always allow evening courses if the user's own major IS N01G
      if (opts.majorDept === "N01G") return true;
      return opts.includeExt;
    }
    if (c.category === "taica") return opts.includeTaica;
    if (c.category === "gened") return opts.genedMode !== "none";
    return true;
  }

  function courseAllowedByPrefs(course, periodsMeta, opts, isMajorRequired, metaCache) {
    const m = metaCache.get(course.id);
    if (!m || !m.valid) return false;
    if (!course.credits || Number(course.credits) <= 0) return false;
    if (opts.excludeCompleted && opts.completedMatcher && opts.completedMatcher(course)) {
      return false;
    }
    if (!isMajorRequired) {
      if (!categoryAllowed(course, opts)) return false;
      if (/實習|專題|討論與輔導|論文|獨立研究/.test(course.name || "")) return false;
      if (course.note && /限.+系學生修課|限.+系所學生/.test(course.note)) {
        if (!opts.majorDept || !(course.deptTags || []).includes(opts.majorDept)) {
          return false;
        }
      }
      const avoidDays = new Set(opts.avoidDays || []);
      const bands = new Set(opts.timeBands || ["morning", "afternoon", "evening"]);
      const ivs = MathUtil.expandCourseIntervals(course, periodsMeta);
      for (const iv of ivs) {
        if (avoidDays.has(iv.day)) return false;
        if (opts.avoidEarly8 && iv.startMin < 8 * 60 + 30) return false;
        if (!bands.has(intervalBand(iv))) return false;
      }
    } else {
      if (/實習|論文|獨立研究|討論與輔導|服務學習/.test(course.name || "")) return false;
    }
    return true;
  }

  function evaluatePlan(courses, periodsMeta, opts, majorReqIds, majorElecIds, majorCollege, metaCache) {
    let total = 0;
    let nchu = 0;
    let ntcu = 0;
    let majorReqCount = 0;
    let majorElecCount = 0;
    let genedCount = 0;
    let wantedGenedHits = 0;
    let sameCollege = 0;
    let noteBonus = 0;
    const daySet = new Set();

    for (const c of courses) {
      const cr = Number(c.credits) || 0;
      total += cr;
      if (c.school === "nchu") nchu += cr;
      else ntcu += cr;
      if (majorReqIds.has(c.id)) majorReqCount += 1;
      else if (majorElecIds.has(c.id)) majorElecCount += 1;
      if (isGenEdCourse(c)) {
        genedCount += 1;
        if (matchesGenedAreas(c, opts.genedAreas)) wantedGenedHits += 1;
      }
      if (majorCollege && (c.colleges || [c.college]).includes(majorCollege)) sameCollege += 1;
      noteBonus += noteScoreForCourse(c, opts.notesMap);
      for (const s of c.slots || []) {
        if (s.day >= 1 && s.day <= 5) daySet.add(s.day);
      }
    }

    const gapMinutes = computeIdleGapsMinutes(courses, metaCache);
    const maxCross =
      (periodsMeta.graduationRules && periodsMeta.graduationRules.maxCrossSchoolCredits) || 6;
    const ratioOk = ntcu === 0 || ntcu / Math.max(1, total) <= 1 / 3 + 0.005;
    const crossOk = ntcu <= maxCross && ratioOk;
    const diffTarget = Math.abs(total - opts.targetCredits);

    let score = 0;
    // Strict priority: Major Required >> Major Elective >> Requested Gen-Ed >> Other
    score += majorReqCount * 300;
    score += majorElecCount * 110;
    score += Math.min(genedCount, opts.maxGened) * 55;
    score += wantedGenedHits * 25;
    if (genedCount > opts.maxGened && opts.genedMode !== "none") {
      score -= (genedCount - opts.maxGened) * 90;
    }
    score += sameCollege * 6;
    score += noteBonus;
    score -= diffTarget * 18;
    score -= daySet.size * 7;
    score -= Math.round(gapMinutes / 30) * 4;
    if (opts.enforceCrossRules && !crossOk) score -= 240;

    return {
      courses,
      totalCredits: total,
      nchuCredits: nchu,
      ntcuCredits: ntcu,
      majorReqCount,
      majorElecCount,
      genedCount,
      dayCount: daySet.size,
      days: Array.from(daySet).sort((a, b) => a - b),
      gapMinutes,
      crossOk,
      score,
    };
  }

  function courseAffinityWeight(c, st, opts, majorCollege, majorElecIds, jitter) {
    const cr = Number(c.credits) || 0;
    let w = jitter;
    if (majorElecIds.has(c.id)) {
      w += 65;
      const dg = getDeptGradeInfo(c, opts.majorDept);
      if (dg && opts.majorGrade > 0 && dg.grade === opts.majorGrade) w += 20;
    } else if (isGenEdCourse(c)) {
      if (st.genedCount < opts.maxGened) {
        w += matchesGenedAreas(c, opts.genedAreas) ? 34 : 14;
      } else {
        w -= 80;
      }
    } else if (majorCollege && (c.colleges || [c.college]).includes(majorCollege)) {
      w += 10;
    }
    w += noteScoreForCourse(c, opts.notesMap);
    const dayOverlap = (c.slots || []).every((s) => (st.dayMask & (1 << s.day)) !== 0);
    if (dayOverlap && st.dayMask !== 0) w += 8;
    if (st.total + cr === opts.targetCredits) w += 12;
    else if (st.total + cr > opts.targetCredits) w -= 20;
    return w;
  }

  function finalizeCrossRule(st, fallbackPool, lockedIds, majorReqIds, metaCache, periodsMeta, opts) {
    if (!opts.enforceCrossRules) return st;
    let cur = st;
    let safety = 0;
    while (safety < 10) {
      safety += 1;
      if (cur.ntcu === 0 || cur.ntcu / Math.max(1, cur.total) <= 1 / 3 + 0.005) break;
      const bf = fallbackPool.find(
        (c) =>
          c.school === "nchu" &&
          !cur.chosen.includes(c) &&
          canAddToState(cur, c, metaCache, periodsMeta, { ...opts, targetCredits: Math.max(opts.targetCredits, cur.ntcu * 3) }, false)
      );
      if (bf) {
        cur = pushToState(cur, bf, metaCache);
        continue;
      }
      const dropIdx = [...cur.chosen]
        .map((c, idx) => ({ c, idx }))
        .reverse()
        .find((x) => x.c.school === "ntcu" && !lockedIds.has(x.c.id) && !majorReqIds.has(x.c.id));
      if (!dropIdx) break;
      const nextChosen = cur.chosen.slice();
      nextChosen.splice(dropIdx.idx, 1);
      cur = stateMasksInit(nextChosen, metaCache);
    }
    return cur;
  }

  /* Algorithm 1: CSP Backtracking with MRV (fewest sections first) for Tier 1 required */
  function solveCSPRequired(majorReqPool, baseState, metaCache, periodsMeta, opts, rng) {
    const groupsMap = new Map();
    for (const c of majorReqPool) {
      const t = normalizeTitle(c.name);
      if (baseState.usedTitles.has(t)) continue;
      if (!groupsMap.has(t)) groupsMap.set(t, []);
      groupsMap.get(t).push(c);
    }
    const groups = Array.from(groupsMap.values());
    groups.sort((a, b) => a.length - b.length || rng() - 0.5);

    let bestStates = [baseState];
    let bestCount = 0;
    let nodes = 0;
    const NODE_LIMIT = 450;

    function dfs(idx, st, picked) {
      nodes += 1;
      if (nodes > NODE_LIMIT) return;
      if (picked > bestCount) {
        bestCount = picked;
        bestStates = [st];
      } else if (picked === bestCount && bestStates.length < 8) {
        bestStates.push(st);
      }
      if (picked + (groups.length - idx) < bestCount) return;
      if (idx >= groups.length) return;

      const secList = groups[idx].slice().sort(() => rng() - 0.5);
      for (const sec of secList) {
        if (canAddToState(st, sec, metaCache, periodsMeta, opts, true)) {
          dfs(idx + 1, pushToState(st, sec, metaCache), picked + 1);
        }
      }
      dfs(idx + 1, st, picked);
    }

    dfs(0, baseState, 0);
    return bestStates;
  }

  function fillWithGreedy(st, tiers, metaCache, periodsMeta, opts, majorCollege, majorElecIds, majorReqIds, lockedIds, rng) {
    let cur = st;
    // Tier 2: Major Electives first
    const elecShuf = tiers.majorElec
      .slice()
      .map((c) => ({ c, w: courseAffinityWeight(c, cur, opts, majorCollege, majorElecIds, rng() * 14) }))
      .sort((a, b) => b.w - a.w)
      .map((x) => x.c);
    for (const c of elecShuf) {
      if (cur.total >= opts.targetCredits) break;
      if (canAddToState(cur, c, metaCache, periodsMeta, opts, false)) {
        cur = pushToState(cur, c, metaCache);
      }
    }

    // Tier 3: Requested Gen-Ed (capped at opts.maxGened)
    if (opts.maxGened > 0 && cur.total < opts.targetCredits) {
      const geShuf = tiers.gened
        .slice()
        .map((c) => ({
          c,
          w: (matchesGenedAreas(c, opts.genedAreas) ? 30 : 0) + noteScoreForCourse(c, opts.notesMap) + rng() * 16,
        }))
        .sort((a, b) => b.w - a.w)
        .map((x) => x.c);
      for (const c of geShuf) {
        if (cur.total >= opts.targetCredits || cur.genedCount >= opts.maxGened) break;
        if (canAddToState(cur, c, metaCache, periodsMeta, opts, false)) {
          cur = pushToState(cur, c, metaCache);
        }
      }
    }

    // Tier 4: Remaining electives (NCHU undergrad + optional TAICA / NTCU / Ext)
    let guard = 0;
    while (guard < 25 && cur.total < opts.targetCredits) {
      guard += 1;
      const cands = tiers.other
        .filter((c) => !cur.chosen.includes(c) && canAddToState(cur, c, metaCache, periodsMeta, opts, false))
        .map((c) => ({ c, w: courseAffinityWeight(c, cur, opts, majorCollege, majorElecIds, rng() * 14) }))
        .sort((a, b) => b.w - a.w);
      if (!cands.length) break;
      cur = pushToState(cur, cands[0].c, metaCache);
    }

    return finalizeCrossRule(cur, tiers.other, lockedIds, majorReqIds, metaCache, periodsMeta, opts);
  }

  /* Algorithm 2: Beam Search (width K=18) respecting strict tier order */
  function runBeamSearch(majorReqPool, tiers, locked, metaCache, periodsMeta, opts, majorCollege, majorElecIds, rng) {
    const majorReqIds = new Set(majorReqPool.map((c) => c.id));
    const lockedIds = new Set(locked.map((c) => c.id));
    const baseState = stateMasksInit(locked, metaCache);
    const BEAM_K = 18;

    let beam = solveCSPRequired(majorReqPool, baseState, metaCache, periodsMeta, opts, rng);

    const rankedElec = tiers.majorElec
      .slice()
      .map((c) => ({ c, w: courseAffinityWeight(c, baseState, opts, majorCollege, majorElecIds, rng() * 12) }))
      .sort((a, b) => b.w - a.w)
      .slice(0, 32)
      .map((x) => x.c);

    const rankedGened =
      opts.maxGened > 0
        ? tiers.gened
            .slice()
            .map((c) => ({
              c,
              w: (matchesGenedAreas(c, opts.genedAreas) ? 30 : 0) + noteScoreForCourse(c, opts.notesMap) + rng() * 12,
            }))
            .sort((a, b) => b.w - a.w)
            .slice(0, 28)
            .map((x) => x.c)
        : [];

    const rankedOther = tiers.other
      .slice()
      .map((c) => ({ c, w: courseAffinityWeight(c, baseState, opts, majorCollege, majorElecIds, rng() * 12) }))
      .sort((a, b) => b.w - a.w)
      .slice(0, 40)
      .map((x) => x.c);

    function expandList(candidates, maxSteps, capFn) {
      for (let step = 0; step < maxSteps; step++) {
        const next = [];
        let expandedAny = false;
        for (const st of beam) {
          if (st.total >= opts.targetCredits || (capFn && !capFn(st))) {
            next.push(st);
            continue;
          }
          let added = 0;
          for (const cand of candidates) {
            if (st.chosen.includes(cand)) continue;
            if (canAddToState(st, cand, metaCache, periodsMeta, opts, false)) {
              next.push(pushToState(st, cand, metaCache));
              expandedAny = true;
              added += 1;
              if (added >= 5) break;
            }
          }
          if (added === 0) next.push(st);
        }
        next.forEach((s) => {
          s._score = evaluatePlan(s.chosen, periodsMeta, opts, majorReqIds, majorElecIds, majorCollege, metaCache).score;
        });
        next.sort((a, b) => b._score - a._score);
        beam = dedupStates(next).slice(0, BEAM_K);
        if (!expandedAny) break;
      }
    }

    // Strict tier expansion order: Major Electives -> Requested Gen-Ed -> Other
    if (rankedElec.length) expandList(rankedElec, 5, null);
    if (rankedGened.length) expandList(rankedGened, opts.maxGened, (st) => st.genedCount < opts.maxGened);
    if (rankedOther.length) expandList(rankedOther, 6, null);

    return beam.map((st) =>
      finalizeCrossRule(st, tiers.other, lockedIds, majorReqIds, metaCache, periodsMeta, opts)
    );
  }

  function dedupStates(states) {
    const seen = new Set();
    const out = [];
    for (const s of states) {
      const sig = s.chosen
        .map((c) => c.id)
        .sort()
        .join("|");
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(s);
    }
    return out;
  }

  function generateSchedules(allCourses, periodsMeta, rawOpts) {
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const genedMode = rawOpts.genedMode || "fill1";
    const opts = {
      algorithm: rawOpts.algorithm || "beam",
      majorDept: rawOpts.majorDept || "",
      majorGrade: Number(rawOpts.majorGrade) || 0,
      targetCredits: Number(rawOpts.targetCredits) || 18,
      genedMode,
      maxGened: genedMode === "fill2" ? 2 : genedMode === "fill1" ? 1 : 0,
      genedAreas: Array.isArray(rawOpts.genedAreas) ? rawOpts.genedAreas : [],
      missingGenedAreas: Array.isArray(rawOpts.missingGenedAreas) ? rawOpts.missingGenedAreas : [],
      includeOtherDepts: Boolean(rawOpts.includeOtherDepts),
      includeTaica: Boolean(rawOpts.includeTaica),
      includeNtcu: Boolean(rawOpts.includeNtcu),
      includeExt: Boolean(rawOpts.includeExt),
      timeBands: rawOpts.timeBands || ["morning", "afternoon", "evening"],
      avoidDays: rawOpts.avoidDays || [],
      avoidEarly8: Boolean(rawOpts.avoidEarly8),
      transitBuffer: rawOpts.transitBuffer !== false,
      enforceCrossRules: rawOpts.enforceCrossRules !== false,
      excludeCompleted: rawOpts.excludeCompleted !== false,
      keepSelectedIds: rawOpts.keepSelectedIds || [],
      completedMatcher: rawOpts.completedMatcher || null,
      notesMap: rawOpts.notesMap || null,
      seedOffset: Number(rawOpts.seedOffset) || 0,
      maxResults: Number(rawOpts.maxResults) || 3,
    };

    let majorCollege = "";
    if (opts.majorDept && periodsMeta && periodsMeta.depts) {
      const allDepts = [...(periodsMeta.depts.nchu || []), ...(periodsMeta.depts.ntcu || [])];
      const found = allDepts.find((d) => d.code === opts.majorDept);
      if (found) majorCollege = found.college;
    }

    const metaCache = buildMetaCache(allCourses, periodsMeta);
    const byId = new Map(allCourses.map((c) => [c.id, c]));
    const locked = opts.keepSelectedIds.map((id) => byId.get(id)).filter(Boolean);
    const lockedIds = new Set(locked.map((c) => c.id));

    const majorReqPool = opts.majorDept
      ? allCourses.filter((c) => {
          if (lockedIds.has(c.id)) return false;
          const info = getDeptGradeInfo(c, opts.majorDept);
          if (!info || info.req !== "必修") return false;
          if (opts.majorGrade > 0 && info.grade !== opts.majorGrade) return false;
          return courseAllowedByPrefs(c, periodsMeta, opts, true, metaCache);
        })
      : [];
    const majorReqIds = new Set(majorReqPool.map((c) => c.id));

    const allowedPool = allCourses.filter(
      (c) => !lockedIds.has(c.id) && !majorReqIds.has(c.id) && courseAllowedByPrefs(c, periodsMeta, opts, false, metaCache)
    );

    const majorElec = opts.majorDept
      ? allowedPool.filter((c) => (c.deptTags || []).includes(opts.majorDept))
      : [];
    const majorElecIds = new Set(majorElec.map((c) => c.id));

    const effectiveWantedGened =
      opts.genedAreas.length > 0 ? opts.genedAreas : opts.missingGenedAreas;
    opts.genedAreas = effectiveWantedGened;

    const gened =
      opts.maxGened > 0
        ? allowedPool.filter(
            (c) => !majorElecIds.has(c.id) && isGenEdCourse(c) && (effectiveWantedGened.length === 0 || matchesGenedAreas(c, effectiveWantedGened))
          )
        : [];
    const genedIds = new Set(gened.map((c) => c.id));

    // Only pull non-major outside courses if no major is specified OR user explicitly enabled outside/cross/ext/taica
    const other = allowedPool.filter((c) => {
      if (majorElecIds.has(c.id) || genedIds.has(c.id) || isGenEdCourse(c)) return false;
      if (!opts.majorDept) return true;
      if (c.category === "ntcu" || c.school === "ntcu") return opts.includeNtcu;
      if (c.category === "taica") return opts.includeTaica;
      if (c.category === "ext") return opts.includeExt;
      return opts.includeOtherDepts;
    });

    const tiers = { majorElec, gened, other };
    const rng = mulberry32(1152029 + opts.seedOffset * 7919);
    let finalStates = [];

    if (opts.algorithm === "beam") {
      finalStates = runBeamSearch(majorReqPool, tiers, locked, metaCache, periodsMeta, opts, majorCollege, majorElecIds, rng);
    } else if (opts.algorithm === "csp") {
      const baseState = stateMasksInit(locked, metaCache);
      const reqSeeds = solveCSPRequired(majorReqPool, baseState, metaCache, periodsMeta, opts, rng);
      for (let i = 0; i < 18; i++) {
        const seedSt = reqSeeds[i % reqSeeds.length];
        finalStates.push(
          fillWithGreedy(seedSt, tiers, metaCache, periodsMeta, opts, majorCollege, majorElecIds, majorReqIds, lockedIds, rng)
        );
      }
    } else {
      const baseState = stateMasksInit(locked, metaCache);
      for (let i = 0; i < 24; i++) {
        let cur = baseState;
        const reqShuf = majorReqPool.slice().sort(() => rng() - 0.5);
        for (const c of reqShuf) {
          if (canAddToState(cur, c, metaCache, periodsMeta, opts, true)) {
            cur = pushToState(cur, c, metaCache);
          }
        }
        finalStates.push(
          fillWithGreedy(cur, tiers, metaCache, periodsMeta, opts, majorCollege, majorElecIds, majorReqIds, lockedIds, rng)
        );
      }
    }

    const deduped = dedupStates(finalStates).map((st) =>
      evaluatePlan(st.chosen, periodsMeta, opts, majorReqIds, majorElecIds, majorCollege, metaCache)
    );
    deduped.sort((a, b) => b.score - a.score);

    const elapsedMs = Math.max(
      1,
      Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0)
    );

    return {
      algorithm: opts.algorithm,
      elapsedMs,
      poolSize: allowedPool.length,
      majorReqPoolSize: majorReqPool.length,
      majorElecPoolSize: majorElec.length,
      genedPoolSize: gened.length,
      lockedCount: locked.length,
      plans: deduped.slice(0, opts.maxResults),
    };
  }

  global.TimetableScheduler = {
    generateSchedules,
    normalizeTitle,
    isGenEdCourse,
  };
})(window);
