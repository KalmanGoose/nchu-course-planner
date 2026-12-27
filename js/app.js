/* Main UI controller for NCHU Course Planner (115-2 full undergrad + Gen-Ed + optional cross-campus) */
(function () {
  "use strict";

  const Storage = window.TimetableStorage;
  const MathUtil = window.TimetableMath;
  const I18n = window.TimetableI18n;
  const StudentId = window.NCHUStudentId;
  const TakenParser = window.TakenCourseParser;

  const state = Storage.loadState();
  const tr = (key) => I18n.t(state.lang || "zh", key);
  const cName = (course) => I18n.courseDisplayName(course, state.lang || "zh");
  const cCampus = (campus) => I18n.campusName(campus, state.lang || "zh");
  const VALID_PALETTES = new Set(["studio", "graphite", "pine", "ink"]);

  const ICONS = {
    pin: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
    user: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.6-3.4 4.7-5 8-5s6.4 1.6 8 5"/></svg>`,
    clock: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`,
    alert: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m10.29 3.86-8.4 14.5A2 2 0 0 0 3.62 21h16.76a2 2 0 0 0 1.73-2.64l-8.4-14.5a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    check: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    plus: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    calendarEmpty: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
    sun: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
    moon: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>`,
    auto: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" stroke="none"/></svg>`,
    checkCircle: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="9 12 11 14 15 10"/></svg>`,
    note: `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
  };

  const SWEET_OPTIONS = [
    { val: "sweet", cls: "tag-sweet" },
    { val: "mid", cls: "tag-mid" },
    { val: "hard", cls: "tag-hard" },
  ];
  const WORKLOAD_OPTIONS = [
    { val: "light", cls: "tag-sweet" },
    { val: "mid", cls: "tag-mid" },
    { val: "heavy", cls: "tag-hard" },
  ];

  const filters = {
    query: "",
    cat: "all", // all | mydept | myreq | gened | taica | ext | ntcu
    college: "all",
    dept: "all",
    grade: "all",
    day: "all",
    type: "all",
    hideConflicts: false,
    hideCompleted: false,
  };

  const PAGE_SIZE = 40;
  let visibleLimit = PAGE_SIZE;
  let autoSeed = 0;
  let lastAutoPlans = [];
  let pendingParsedTaken = [];
  let draftProfileSplitDept = "";

  let periodsMeta = null;
  let allCourses = [];
  let courseMap = new Map();
  let toastTimer = null;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2400);
  }

  function takenNormSet() {
    const s = new Set();
    for (const n of state.takenCourses || []) {
      const k = TakenParser.normalizeTitle(n);
      if (k) s.add(k);
    }
    return s;
  }

  function isTakenCourse(course) {
    const set = takenNormSet();
    return set.has(TakenParser.normalizeTitle(course.name));
  }

  function getDeptGradeForProfile(course, deptCode) {
    if (!deptCode) return null;
    if (course.deptGrades && course.deptGrades[deptCode]) return course.deptGrades[deptCode];
    if (course.deptCode === deptCode) return { grade: course.grade, req: course.required };
    return null;
  }

  /* Semantic visual category: req | elec | gened | ext */
  function courseVisualCategory(course) {
    if (course.category === "ntcu" || course.category === "taica" || course.category === "ext") {
      return "ext";
    }
    if (course.category === "gened") return "gened";
    const myDept = state.profile && state.profile.deptCode;
    if (myDept) {
      const dg = getDeptGradeForProfile(course, myDept);
      if (dg) return dg.req === "必修" ? "req" : "elec";
    }
    return course.required === "必修" ? "req" : "elec";
  }

  function courseCategoryLabel(course, vcat) {
    if (course.category === "ntcu") return tr("ntcu");
    if (course.category === "taica") return tr("taica");
    if (course.category === "ext") return tr("ext");
    if (course.category === "gened") {
      const ga = (periodsMeta && periodsMeta.genedAreas) || [];
      const first = (course.genedAreas || [])[0];
      const hit = ga.find((x) => x.code === first);
      return hit ? hit.name : tr("catGened");
    }
    return vcat === "req" ? tr("catReq") : tr("catElec");
  }

  function getDeptName(code) {
    if (!code || !periodsMeta || !periodsMeta.depts) return "";
    const all = [...(periodsMeta.depts.nchu || []), ...(periodsMeta.depts.ntcu || [])];
    const hit = all.find((d) => d.code === code);
    return hit ? hit.name : code;
  }

  function updateProfileButton() {
    const btn = document.getElementById("openProfileBtn");
    const lbl = document.getElementById("profileBtnLabel");
    if (!btn || !lbl) return;
    const p = state.profile || {};
    if (p.deptCode) {
      const dn = getDeptName(p.deptCode);
      const gl = p.grade > 0 ? (state.lang === "en" ? `Y${p.grade}` : I18n.STRINGS.zh.gradeNames[p.grade]) : "";
      lbl.textContent = gl ? `${dn} ${gl}` : dn;
      btn.classList.add("has-profile");
    } else {
      lbl.textContent = tr("profileBtn");
      btn.classList.remove("has-profile");
    }
  }

  function getCourseNote(courseId) {
    const raw = state.courseNotes && state.courseNotes[courseId];
    return raw && typeof raw === "object" ? raw : { sweet: "", workload: "", note: "" };
  }

  function hasAnyCourseNote(courseId) {
    const n = getCourseNote(courseId);
    return Boolean(n.sweet || n.workload || (n.note && n.note.trim()));
  }

  function renderNoteTagsHtml(n) {
    const tags = [];
    const cur = state.lang || "zh";
    const sOpt = SWEET_OPTIONS.find((x) => x.val === n.sweet);
    if (sOpt) tags.push(`<span class="tag ${sOpt.cls}">${I18n.STRINGS[cur].sweetOpts[sOpt.val]}</span>`);
    const wOpt = WORKLOAD_OPTIONS.find((x) => x.val === n.workload);
    if (wOpt) tags.push(`<span class="tag ${wOpt.cls}">${I18n.STRINGS[cur].workOpts[wOpt.val]}</span>`);
    return tags.join("");
  }

  function applyPalette() {
    const raw = state.palette || "studio";
    const pal = VALID_PALETTES.has(raw) ? raw : "studio";
    state.palette = pal;
    document.documentElement.setAttribute("data-palette", pal);
    document.querySelectorAll("[data-palette]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.palette === pal);
    });
  }

  function applyTheme() {
    const root = document.documentElement;
    if (state.theme === "light" || state.theme === "dark") {
      root.setAttribute("data-theme", state.theme);
    } else {
      root.removeAttribute("data-theme");
    }
    const icon = document.getElementById("themeIcon");
    if (icon) {
      icon.innerHTML =
        state.theme === "dark" ? ICONS.moon : state.theme === "light" ? ICONS.sun : ICONS.auto;
    }
  }

  function applyLanguage() {
    const lang = state.lang || "zh";
    document.documentElement.lang = lang === "en" ? "en" : "zh-Hant-TW";
    const langBtn = document.getElementById("langToggle");
    if (langBtn) langBtn.textContent = lang === "en" ? "中" : "EN";

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.dataset.i18n;
      const mapPal = { palStudio: "studio", palGraphite: "graphite", palPine: "pine", palInk: "ink" };
      el.textContent = mapPal[k] ? I18n.STRINGS[lang].palettes[mapPal[k]] : tr(k);
    });

    const setTxt = (sel, txt) => {
      document.querySelectorAll(sel).forEach((el) => {
        el.textContent = txt;
      });
    };
    setTxt(".app-title", tr("appTitle"));
    setTxt("#btnViewWeek", tr("viewWeek"));
    setTxt("#btnViewDay", tr("viewDay"));
    setTxt('.nav-btn[data-tab="schedule"] .nav-label', tr("navSchedule"));
    setTxt('.nav-btn[data-tab="browse"] .nav-label', tr("navBrowse"));
    setTxt('.nav-btn[data-tab="credits"] .nav-label', tr("navCredits"));
    setTxt("#openAutoSchedBtn span", tr("autoBtn"));
    setTxt("#openImportToolbarBtn span", tr("importBtn"));
    const sIn = document.getElementById("searchInput");
    if (sIn) sIn.placeholder = tr("searchPlaceholder");
    setTxt("#resetFiltersBtn", tr("resetFilters"));
    setTxt("#runAutoBtn", tr("runAuto"));
    setTxt("#rerollAutoBtn", tr("rerollAuto"));
    setTxt("#autoTitle", tr("autoTitle"));
    setTxt("#filterCategory [data-val='all']", tr("allCats"));
    setTxt("#filterCategory [data-val='mydept']", tr("catMajorOnly"));
    setTxt("#filterCategory [data-val='myreq']", tr("catMajorReqOnly"));
    setTxt("#filterCategory [data-val='gened']", tr("catGenedOnly"));
    setTxt("#filterCategory [data-val='taica']", tr("catTaicaOnly"));
    setTxt("#filterCategory [data-val='ext']", tr("catExtOnly"));
    setTxt("#filterCategory [data-val='ntcu']", tr("catNtcuOnly"));
    setTxt("#filterDay [data-val='all']", tr("allDays"));
    setTxt("#filterType [data-val='all']", tr("allTypes"));
    setTxt("#filterType [data-val='必修']", tr("required"));
    setTxt("#filterType [data-val='選修']", tr("elective"));
    const dArr = I18n.STRINGS[lang].dayShort;
    [1, 2, 3, 4, 5].forEach((d) => setTxt(`#filterDay [data-val='${d}']`, dArr[d]));
    const gs = document.getElementById("filterGradeSelect");
    if (gs) {
      gs.options[0].textContent = tr("allGrades");
      for (let i = 1; i <= 4; i++) gs.options[i].textContent = I18n.STRINGS[lang].gradeNames[i];
      gs.options[5].textContent = tr("gradeOther");
    }
    [document.getElementById("autoMajorGrade"), document.getElementById("profileGradeSelect")].forEach((sel) => {
      if (!sel) return;
      sel.options[0].textContent = tr("allGrades");
      for (let i = 1; i <= 4; i++) sel.options[i].textContent = I18n.STRINGS[lang].gradeNames[i];
    });
    setTxt("#autoBands [data-val='morning']", tr("bandMorning"));
    setTxt("#autoBands [data-val='afternoon']", tr("bandAfternoon"));
    setTxt("#autoBands [data-val='evening']", tr("bandEvening"));
    setTxt("#autoAvoid [data-val='early8']", tr("avoidEarly8"));
    setTxt("#autoAvoid [data-val='day1']", tr("avoidDay1"));
    setTxt("#autoAvoid [data-val='day5']", tr("avoidDay5"));
    const hc = document.querySelector("#hideCompletedToggle + .switch-ui + span");
    if (hc) hc.textContent = tr("hideDone");
    const hf = document.querySelector("#hideConflictToggle + .switch-ui + span");
    if (hf) hf.textContent = tr("hideConflict");
    setTxt(".swipe-hint", tr("swipeHint"));
    updateProfileButton();
  }

  function getSelectedCourses() {
    return state.selectedIds.map((id) => courseMap.get(id)).filter(Boolean);
  }

  function persist() {
    Storage.saveState(state);
  }

  function computeCategorySummary(selected) {
    let total = 0;
    let req = 0;
    let elec = 0;
    let gened = 0;
    let ext = 0;
    let nchu = 0;
    let ntcu = 0;
    for (const c of selected) {
      const cr = Number(c.credits) || 0;
      total += cr;
      if (c.school === "nchu") nchu += cr;
      else ntcu += cr;
      const vcat = courseVisualCategory(c);
      if (vcat === "req") req += cr;
      else if (vcat === "elec") elec += cr;
      else if (vcat === "gened") gened += cr;
      else ext += cr;
    }
    const crossRatio = total > 0 ? ntcu / total : 0;
    const warnings = [];
    if (ntcu > 6) {
      warnings.push({
        level: "danger",
        text: `跨校（中教大）共 ${ntcu} 學分，超過一般原則上限 6 學分（特殊需求須確認核准）。`,
      });
    }
    if (ntcu > 0 && crossRatio > 1 / 3 + 0.005) {
      warnings.push({
        level: "warning",
        text: `跨校占比 ${Math.round(crossRatio * 100)}%（超過一般原則 1/3）；${ntcu} 學分跨校需搭配總計至少 ${ntcu * 3} 學分。`,
      });
    }
    return { total, req, elec, gened, ext, nchu, ntcu, crossRatio, warnings };
  }

  function renderAll() {
    const selected = getSelectedCourses();
    const conflicts = MathUtil.findAllConflicts(selected, periodsMeta);
    const summary = computeCategorySummary(selected);

    updateProfileButton();
    renderHeader(summary, conflicts);
    renderScheduleTab(selected, conflicts);
    renderBrowseTab(selected);
    renderCreditsTab(selected, summary, conflicts);
    const atc = document.getElementById("autoTakenCount");
    if (atc) atc.textContent = (state.takenCourses || []).length;
  }

  function renderHeader(summary, conflicts) {
    ["hdrTotal", "hdrTotalD"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = summary.total;
    });
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    set("hdrReq", summary.req);
    set("hdrElec", summary.elec);
    set("hdrGened", summary.gened);

    const hasConf = conflicts.pairs.length > 0;
    ["hdrConflictCount", "hdrConflictCountD"].forEach((id) => {
      const el = document.getElementById(id);
      if (el && hasConf) el.textContent = conflicts.pairs.length;
    });
    ["hdrConflict", "hdrConflictD", "navConflictDot", "topNavConflictDot"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle("hidden", !hasConf);
    });
  }

  function renderScheduleTab(selected, conflicts) {
    const btnDay = document.getElementById("btnViewDay");
    const btnWeek = document.getElementById("btnViewWeek");
    const dayView = document.getElementById("dayView");
    const weekView = document.getElementById("weekView");

    const isWeek = state.viewMode === "week";
    btnDay.classList.toggle("active", !isWeek);
    btnWeek.classList.toggle("active", isWeek);
    dayView.classList.toggle("hidden", isWeek);
    weekView.classList.toggle("hidden", !isWeek);

    const dNames = I18n.STRINGS[state.lang || "zh"].days;
    const dShorts = I18n.STRINGS[state.lang || "zh"].dayShort;
    const banner = document.getElementById("scheduleConflictBanner");
    if (conflicts.pairs.length > 0) {
      const firstPair = conflicts.pairs[0];
      const jumpDay = firstPair.hits[0].day;
      const items = conflicts.pairs
        .map((p) => `${esc(cName(p.a))} ↔ ${esc(cName(p.b))}（${dNames[p.hits[0].day]}）`)
        .join("；");
      const prefix =
        state.lang === "en"
          ? `${conflicts.pairs.length} conflict(s): `
          : `偵測到 ${conflicts.pairs.length} 組衝堂：`;
      const jumpLbl = state.lang === "en" ? `View ${dNames[jumpDay]}` : `查看${dNames[jumpDay]}`;
      banner.innerHTML = `${ICONS.alert}<div><strong>${prefix}</strong>${items} <button type="button" data-jump-day="${jumpDay}">${jumpLbl}</button></div>`;
      banner.classList.remove("hidden");
      const jb = banner.querySelector("[data-jump-day]");
      if (jb) {
        jb.onclick = () => {
          state.viewMode = "day";
          state.activeDay = Number(jb.dataset.jumpDay);
          persist();
          renderAll();
        };
      }
    } else {
      banner.classList.add("hidden");
    }

    const dayBuckets = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    for (const c of selected) {
      const ivs = MathUtil.expandCourseIntervals(c, periodsMeta);
      for (const iv of ivs) {
        if (dayBuckets[iv.day]) dayBuckets[iv.day].push({ course: c, iv });
      }
    }
    for (const d of [1, 2, 3, 4, 5]) {
      dayBuckets[d].sort((a, b) => a.iv.startMin - b.iv.startMin);
    }

    // Day tabs
    const pillsEl = document.getElementById("dayPills");
    pillsEl.innerHTML = [1, 2, 3, 4, 5]
      .map((d) => {
        const list = dayBuckets[d];
        const hasConf = list.some((item) =>
          (conflicts.byCourse[item.course.id] || []).some((x) => x.day === d)
        );
        const dots = list
          .slice(0, 4)
          .map((item) => {
            const isC = (conflicts.byCourse[item.course.id] || []).some((x) => x.day === d);
            const cls = isC ? "conflict" : `cat-${courseVisualCategory(item.course)}`;
            return `<span class="mini-dot ${cls}"></span>`;
          })
          .join("");
        return `<button class="day-tab ${state.activeDay === d ? "active" : ""} ${hasConf ? "has-conflict" : ""}" type="button" data-day="${d}">
          <span>${dShorts[d]}</span>
          <span class="day-dots">${dots}</span>
        </button>`;
      })
      .join("");
    pillsEl.querySelectorAll(".day-tab").forEach((btn) => {
      btn.onclick = () => {
        state.activeDay = Number(btn.dataset.day);
        persist();
        renderAll();
      };
    });

    const dayHead = document.getElementById("dayHeader");
    const items = dayBuckets[state.activeDay] || [];
    const dayCredits = items.reduce((acc, it) => acc + (Number(it.course.credits) || 0), 0);
    dayHead.innerHTML = `<h2>${dNames[state.activeDay]}</h2><span>${items.length ? `${items.length} ${state.lang === "en" ? "classes" : "堂"} · ${dayCredits} ${tr("creditsUnit")}` : tr("dayEmptyTitle")}</span>`;

    const emptyHtml = () => `
      <div class="empty-state">
        <div class="empty-icon">${ICONS.calendarEmpty}</div>
        <h3>${tr("emptyTitle")}</h3>
        <p>${tr("emptyDesc")}</p>
        <button class="btn btn-primary btn-block" type="button" data-empty-profile style="margin-bottom:8px">${tr("emptyProfile")}</button>
        <div class="btn-row">
          <button class="btn btn-secondary" type="button" data-empty-auto>${tr("emptyAuto")}</button>
          <button class="btn btn-secondary" type="button" data-empty-browse>${tr("emptyBrowse")}</button>
        </div>
      </div>`;

    const bindEmptyButtons = (root) => {
      root.querySelectorAll("[data-empty-profile]").forEach((b) => (b.onclick = openProfileModal));
      root.querySelectorAll("[data-empty-auto]").forEach((b) => (b.onclick = () => document.getElementById("openAutoSchedBtn").click()));
      root.querySelectorAll("[data-empty-browse]").forEach((b) => (b.onclick = () => switchTab("browse")));
    };

    const dayListEl = document.getElementById("daySwipeArea");
    if (selected.length === 0) {
      dayListEl.innerHTML = emptyHtml();
      bindEmptyButtons(dayListEl);
    } else if (items.length === 0) {
      dayListEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${ICONS.calendarEmpty}</div>
          <h3>${dNames[state.activeDay]} ${tr("dayEmptyTitle")}</h3>
          <p>${tr("dayEmptyDesc")}</p>
        </div>`;
    } else {
      dayListEl.innerHTML = items
        .map(({ course, iv }) => {
          const vcat = courseVisualCategory(course);
          const cConflicts = (conflicts.byCourse[course.id] || []).filter(
            (x) => x.day === state.activeDay
          );
          const confHtml = cConflicts.length
            ? `<div class="slot-conflict-note">${ICONS.alert}<span>${tr("conflict")}：${cConflicts
                .map((x) => `${esc(cName(x.other))}（${x.time}）`)
                .join("、")}</span></div>`
            : "";
          const roomText = course.room
            ? `${esc(course.room)}${course.campus ? " · " + esc(cCampus(course.campus)) : ""}`
            : state.lang === "en" ? "Room TBD" : "教室未定";
          const cNote = getCourseNote(course.id);
          const noteTags = renderNoteTagsHtml(cNote);
          const hasNote = hasAnyCourseNote(course.id);
          const noteBarHtml = `
            <div class="slot-note-bar">
              <div class="slot-note-top">
                <div class="badges">${noteTags || `<span class="muted-meta">${tr("noNoteYet")}</span>`}</div>
                <button class="note-edit-btn" type="button" data-note-id="${esc(course.id)}">${ICONS.note}<span>${hasNote ? tr("editNote") : tr("addNote")}</span></button>
              </div>
              ${cNote.note && cNote.note.trim() ? `<p class="slot-note-text">${esc(cNote.note.trim())}</p>` : ""}
            </div>`;
          return `
            <article class="agenda-row" data-course-id="${esc(course.id)}">
              <div class="agenda-time">
                <div>
                  <div class="agenda-start">${iv.start}</div>
                  <div class="agenda-period">${esc(iv.periodLabel)}${state.lang === "en" ? "" : " 節"}</div>
                </div>
                <div class="agenda-end">${iv.end}</div>
              </div>
              <div class="agenda-body cat-${vcat} ${cConflicts.length ? "conflict" : ""}">
                <div class="agenda-meta-top">
                  <span class="cat-sq ${vcat}"></span>
                  <span>${esc(courseCategoryLabel(course, vcat))} · ${esc(course.dept)} · <span class="mono">${esc(course.credits)}</span> ${tr("creditsUnit")}</span>
                  <span class="mono">${esc(course.code)}</span>
                </div>
                <h3 class="agenda-title">${esc(cName(course))}</h3>
                <div class="agenda-info">
                  <span class="meta-item">${ICONS.pin}${roomText}</span>
                  <span class="meta-item">${ICONS.user}${esc(course.instructor || "TBD")}</span>
                </div>
                ${confHtml}
                ${noteBarHtml}
              </div>
            </article>`;
        })
        .join("");
      dayListEl.querySelectorAll("[data-note-id]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          openCourseDetail(btn.dataset.noteId, true);
        };
      });
      dayListEl.querySelectorAll("[data-course-id]").forEach((card) => {
        card.onclick = () => openCourseDetail(card.dataset.courseId, false);
      });
    }

    const weekViewEl = document.getElementById("weekView");
    if (selected.length === 0) {
      weekViewEl.innerHTML = emptyHtml();
      bindEmptyButtons(weekViewEl);
    } else {
      weekViewEl.innerHTML = `<div id="weekGrid" class="week-grid"></div>`;
      renderWeekGrid(dayBuckets, conflicts);
    }
  }

  function renderWeekGrid(dayBuckets, conflicts) {
    const grid = document.getElementById("weekGrid");
    const START_MIN = 8 * 60;
    const TOTAL_MIN = 14 * 60;

    const headers = `<div class="week-head"></div>${[1, 2, 3, 4, 5]
      .map((d) => `<div class="week-head">${I18n.STRINGS[state.lang || "zh"].dayShort[d]}</div>`)
      .join("")}`;

    const hourMarks = [];
    for (let h = 8; h <= 22; h++) {
      const topPct = ((h - 8) / 14) * 100;
      const cls = h === 8 ? " first" : h === 22 ? " last" : "";
      hourMarks.push(`<span class="hour-mark${cls}" style="top:${topPct}%">${String(h).padStart(2, "0")}</span>`);
    }
    const hoursCol = `<div class="week-hours">${hourMarks.join("")}</div>`;

    const breakBands = [
      { start: 12 * 60 + 10, end: 13 * 60 + 10 },
      { start: 18 * 60, end: 18 * 60 + 20 },
    ]
      .map((b) => {
        const topPct = ((b.start - START_MIN) / TOTAL_MIN) * 100;
        const hPct = ((b.end - b.start) / TOTAL_MIN) * 100;
        return `<div class="break-band" style="top:${topPct}%;height:${hPct}%"></div>`;
      })
      .join("");

    const dayCols = [1, 2, 3, 4, 5]
      .map((d) => {
        const list = dayBuckets[d] || [];
        const placed = list.map((item) => ({ ...item, col: 0, totalCols: 1 }));
        for (let i = 0; i < placed.length; i++) {
          const group = [placed[i]];
          for (let j = 0; j < placed.length; j++) {
            if (i === j) continue;
            if (
              placed[i].iv.startMin < placed[j].iv.endMin &&
              placed[j].iv.startMin < placed[i].iv.endMin
            ) {
              group.push(placed[j]);
            }
          }
          if (group.length > 1) {
            group.sort((a, b) => a.iv.startMin - b.iv.startMin || a.course.id.localeCompare(b.course.id));
            group.forEach((g, idx) => {
              g.col = idx;
              g.totalCols = Math.max(g.totalCols, group.length);
            });
          }
        }
        const blocks = placed
          .map((p) => {
            const durMin = p.iv.endMin - p.iv.startMin;
            const shortCls = durMin <= 65 ? "is-short" : "";
            const narrowCls = p.totalCols >= 2 ? "is-narrow" : "";
            const vcat = courseVisualCategory(p.course);
            const topPct = Math.max(0, ((p.iv.startMin - START_MIN) / TOTAL_MIN) * 100);
            const hPct = Math.max(3.6, (durMin / TOTAL_MIN) * 100);
            const wPct = 100 / p.totalCols;
            const leftPct = p.col * wPct;
            const isConf = (conflicts.byCourse[p.course.id] || []).some((x) => x.day === d);
            const noteDot = hasAnyCourseNote(p.course.id) ? `<span class="week-note-dot" title="已有註記"></span>` : "";
            return `<div class="week-block cat-${vcat} ${isConf ? "conflict" : ""} ${shortCls} ${narrowCls}" style="top:${topPct}%;height:${hPct}%;left:calc(${leftPct}% + 2px);width:calc(${wPct}% - 4px);" data-course-id="${esc(p.course.id)}" title="${esc(p.course.name)} ${p.iv.start}-${p.iv.end}">
              ${noteDot}
              <span class="week-block-time">${p.iv.start}–${p.iv.end}</span>
              <span class="week-block-name">${esc(cName(p.course))}</span>
              <span class="week-block-room">${esc(p.course.room || "")}</span>
            </div>`;
          })
          .join("");
        return `<div class="week-day-col">${breakBands}${blocks}</div>`;
      })
      .join("");

    grid.innerHTML = headers + hoursCol + dayCols;
    grid.querySelectorAll("[data-course-id]").forEach((el) => {
      el.onclick = () => openCourseDetail(el.dataset.courseId);
    });
  }

  function courseMatchesFilters(course, selected) {
    const myDept = state.profile && state.profile.deptCode;
    if (filters.cat === "mydept") {
      if (!myDept || !(course.deptTags || []).includes(myDept)) return false;
    } else if (filters.cat === "myreq") {
      const dg = myDept ? getDeptGradeForProfile(course, myDept) : null;
      if (!dg || dg.req !== "必修") return false;
    } else if (filters.cat === "gened") {
      if (course.category !== "gened" && !(course.genedAreas || []).length) return false;
    } else if (filters.cat === "taica") {
      if (course.category !== "taica") return false;
    } else if (filters.cat === "ext") {
      if (course.category !== "ext") return false;
    } else if (filters.cat === "ntcu") {
      if (course.category !== "ntcu") return false;
    }

    if (filters.college !== "all") {
      const cols = Array.isArray(course.colleges) ? course.colleges : [course.college];
      if (!cols.includes(filters.college)) return false;
    }

    const activeDept = filters.dept !== "all" ? filters.dept : filters.cat === "mydept" || filters.cat === "myreq" ? myDept : "";
    if (filters.dept !== "all") {
      if (filters.dept.startsWith("GE_")) {
        const area = filters.dept.slice(3);
        if (!(course.genedAreas || []).includes(area)) return false;
      } else {
        const tags = Array.isArray(course.deptTags) ? course.deptTags : [course.deptCode];
        if (!tags.includes(filters.dept)) return false;
      }
    }

    const dg = activeDept && course.deptGrades ? course.deptGrades[activeDept] : null;
    const effectiveGrade = dg ? dg.grade : course.grade;
    const effectiveReq = dg ? dg.req : course.required;

    if (filters.grade !== "all") {
      if (filters.grade === "other") {
        if (!(effectiveGrade === 0 || effectiveGrade >= 5)) return false;
      } else {
        if (Number(effectiveGrade) !== Number(filters.grade)) return false;
      }
    }
    if (filters.type !== "all" && effectiveReq !== filters.type) return false;
    if (filters.day !== "all") {
      const targetDay = Number(filters.day);
      if (!(course.slots || []).some((s) => s.day === targetDay)) return false;
    }
    if (filters.query) {
      const q = filters.query.toLowerCase();
      const hay = [
        course.name,
        course.nameEn,
        course.code,
        course.instructor,
        course.room,
        course.dept,
        course.className,
        course.note,
        ...(course.genedGroups || []),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filters.hideCompleted && isTakenCourse(course) && !state.selectedIds.includes(course.id)) {
      return false;
    }
    if (filters.hideConflicts && !state.selectedIds.includes(course.id)) {
      if (MathUtil.findConflictsWithSelection(course, selected, periodsMeta).length > 0) {
        return false;
      }
    }
    return true;
  }

  function renderBrowseTab(selected) {
    const filtered = allCourses.filter((c) => courseMatchesFilters(c, selected));
    const shown = filtered.slice(0, visibleLimit);
    document.getElementById("browseCount").textContent =
      state.lang === "en"
        ? `Showing ${shown.length} / ${filtered.length} (${allCourses.length} total)`
        : `顯示 ${shown.length} / ${filtered.length} 門（共 ${allCourses.length} 門）`;

    const loadMoreBtn = document.getElementById("loadMoreBtn");
    if (loadMoreBtn) {
      const remain = filtered.length - shown.length;
      loadMoreBtn.classList.toggle("hidden", remain <= 0);
      loadMoreBtn.textContent =
        state.lang === "en"
          ? `${tr("loadMore")} (${remain} left)`
          : `${tr("loadMore")}（還有 ${remain} 門）`;
    }

    const listEl = document.getElementById("courseList");
    if (filtered.length === 0) {
      const hint =
        (filters.cat === "mydept" || filters.cat === "myreq") && !(state.profile && state.profile.deptCode)
          ? `<button class="btn btn-primary btn-sm" type="button" id="browseSetProfileBtn" style="margin-top:8px">${tr("profileBtn")}</button>`
          : "";
      listEl.innerHTML = `<div class="empty-state"><h3>${tr("noResultsTitle")}</h3><p>${tr("noResultsDesc")}</p>${hint}</div>`;
      const bp = document.getElementById("browseSetProfileBtn");
      if (bp) bp.onclick = openProfileModal;
      return;
    }

    listEl.innerHTML = shown
      .map((c) => {
        const vcat = courseVisualCategory(c);
        const isAdded = state.selectedIds.includes(c.id);
        const isDone = isTakenCourse(c);
        const wouldConf = isAdded
          ? []
          : MathUtil.findConflictsWithSelection(c, selected, periodsMeta);
        const timeStr = MathUtil.formatCourseTime(c, periodsMeta);
        const btnCls = isAdded ? "added" : wouldConf.length ? "would-conflict" : "";
        const btnHtml = isAdded
          ? `${ICONS.check}<span>${tr("btnAdded")}</span>`
          : wouldConf.length
          ? `${ICONS.alert}<span>${tr("btnConflict")}</span>`
          : `${ICONS.plus}<span>${tr("btnAdd")}</span>`;
        const emiTag =
          c.lang && (c.lang.includes("EMI") || c.lang.includes("全英") || c.lang === "英")
            ? `<span class="tag tag-warning">EMI</span>`
            : "";
        const doneTag = isDone ? `<span class="tag tag-done">${tr("tagDone")}</span>` : "";
        const geGrp =
          c.genedGroups && c.genedGroups.length
            ? `<span class="tag tag-gened">${esc(c.genedGroups[0])}</span>`
            : "";
        return `
          <article class="course-item cat-${vcat} ${isAdded ? "selected" : ""} ${isDone && !isAdded ? "is-completed" : ""}">
            <div class="course-item-main" data-detail-id="${esc(c.id)}">
              <div class="course-meta-line">
                <span class="cat-sq ${vcat}"></span>
                <strong>${esc(courseCategoryLabel(c, vcat))}</strong>
                <span>· ${esc(c.dept)} · <span class="mono">${esc(c.credits)}</span> ${tr("creditsUnit")}</span>
                <span class="mono">${esc(c.code)}</span>
                ${geGrp}${emiTag}${doneTag}
              </div>
              <h3 class="course-name">${esc(cName(c))}</h3>
              <div class="course-sub">
                <span class="course-sub-line mono">${ICONS.clock}<span>${esc(timeStr)}</span></span>
                <span class="course-sub-line">${ICONS.pin}<span>${esc(c.room || "TBD")}${c.campus ? " · " + esc(cCampus(c.campus)) : ""} · ${esc(c.instructor || "TBD")}</span></span>
                ${c.note ? `<div class="course-note">${esc(c.note)}</div>` : ""}
              </div>
            </div>
            <button class="course-action ${btnCls}" type="button" data-toggle-id="${esc(c.id)}">${btnHtml}</button>
          </article>`;
      })
      .join("");

    listEl.querySelectorAll("[data-detail-id]").forEach((el) => {
      el.onclick = () => openCourseDetail(el.dataset.detailId);
    });
    listEl.querySelectorAll("[data-toggle-id]").forEach((btn) => {
      btn.onclick = () => toggleCourse(btn.dataset.toggleId);
    });
  }

  function renderCreditsTab(selected, summary, conflicts) {
    document.getElementById("statTotal").textContent = summary.total;
    document.getElementById("statReq").textContent = summary.req;
    document.getElementById("statElec").textContent = summary.elec;
    document.getElementById("statGened").textContent = summary.gened;

    const total = summary.total;
    const setW = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.style.width = total > 0 ? `${(val / total) * 100}%` : "0%";
    };
    setW("segReq", summary.req);
    setW("segElec", summary.elec);
    setW("segGened", summary.gened);
    setW("segExt", summary.ext);

    renderGraduationProgress(summary);
    renderGenedChecklist(selected);

    document.getElementById("ruleWarnings").innerHTML = summary.warnings
      .map(
        (w) =>
          `<div class="alert-card ${w.level}">${w.level === "info" ? ICONS.checkCircle : ICONS.alert}<div>${esc(w.text)}</div></div>`
      )
      .join("");

    const confListEl = document.getElementById("creditsConflictList");
    if (conflicts.pairs.length > 0) {
      confListEl.innerHTML = conflicts.pairs
        .map(
          (p) =>
            `<div class="alert-card danger">${ICONS.alert}<div><strong>衝堂：</strong>${esc(p.a.name)} ↔ ${esc(p.b.name)}（${MathUtil.DAY_LABELS[p.hits[0].day]}）</div></div>`
        )
        .join("");
    } else if (selected.length > 0) {
      confListEl.innerHTML = `<div class="alert-card info">${ICONS.checkCircle}<div>目前所選課程無衝堂。</div></div>`;
    } else {
      confListEl.innerHTML = "";
    }

    const tBadge = document.getElementById("takenCountBadge");
    if (tBadge) tBadge.textContent = `${(state.takenCourses || []).length} ${state.lang === "en" ? "taken" : "門已修"}`;

    renderRequiredChecklist();

    const tl = (periodsMeta && periodsMeta.timeline) || [];
    document.getElementById("timelineList").innerHTML = tl
      .map((t) => `<li><span class="timeline-date">${esc(t.date)}</span><span>${esc(t.label)}</span></li>`)
      .join("");
  }

  function defaultRemainingSemesters(grade) {
    // Spring semester 115-2: Y1 -> 7 left, Y2 -> 5 left, Y3 -> 3 left, Y4 -> 1 left
    if (grade === 1) return 7;
    if (grade === 2) return 5;
    if (grade === 3) return 3;
    if (grade === 4) return 1;
    return 7;
  }

  function renderGraduationProgress(summary) {
    const goal = state.gradGoal || { targetCredits: 128, manualPassedCredits: "", remainingSemesters: 0 };
    const meta = state.takenMeta || { totalCredits: 0, reqCredits: 0, elecCredits: 0, genedCredits: 0, peCredits: 0 };
    const target = Math.max(1, Number(goal.targetCredits) || 128);
    const hasManual = goal.manualPassedCredits !== "" && goal.manualPassedCredits !== null && goal.manualPassedCredits !== undefined;
    const doneCredits = hasManual ? Math.max(0, Number(goal.manualPassedCredits) || 0) : Number(meta.totalCredits) || 0;
    const planCredits = summary.total || 0;
    const combined = doneCredits + planCredits;
    const remainAfterNow = Math.max(0, target - combined);
    const remainBeforeNow = Math.max(0, target - doneCredits);
    const pct = Math.min(100, Math.round((combined / target) * 100));
    const semLeft = Math.max(1, Number(goal.remainingSemesters) || defaultRemainingSemesters(state.profile && state.profile.grade));

    const hl = document.getElementById("gradHeadline");
    const pctEl = document.getElementById("gradPct");
    const barDone = document.getElementById("gradBarDone");
    const barPlan = document.getElementById("gradBarPlan");
    const paceEl = document.getElementById("gradPace");
    const catRow = document.getElementById("gradCatRow");
    const tIn = document.getElementById("gradTargetInput");
    const pIn = document.getElementById("gradPassedInput");
    const sIn = document.getElementById("gradSemInput");

    if (hl) {
      hl.innerHTML =
        remainAfterNow === 0
          ? `預計達標 <strong class="mono">${combined}</strong> / ${target} 學分`
          : `距離畢業還差 <strong class="mono">${remainAfterNow}</strong> 學分 <span class="muted-meta mono">（已過 ${doneCredits}＋本學期 ${planCredits}）</span>`;
    }
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (barDone) barDone.style.width = `${Math.min(100, (doneCredits / target) * 100)}%`;
    if (barPlan) barPlan.style.width = `${Math.min(Math.max(0, 100 - (doneCredits / target) * 100), (planCredits / target) * 100)}%`;
    if (paceEl) {
      if (remainAfterNow === 0) {
        paceEl.textContent = "加上本學期預選課表後已達設定的畢業總學分門檻（實際採計仍請依系辦畢業審查為準）。";
      } else if (semLeft <= 1) {
        const needNow = remainBeforeNow;
        paceEl.textContent = `目標最後 1 學期修完：含本學期總計需修 ${needNow} 學分，目前預選尚差 ${remainAfterNow} 學分。`;
      } else {
        const futureSems = semLeft - 1;
        const avgFuture = (remainAfterNow / futureSems).toFixed(1).replace(/\.0$/, "");
        const avgAll = (remainBeforeNow / semLeft).toFixed(1).replace(/\.0$/, "");
        paceEl.textContent = `依剩餘 ${semLeft} 學期（含本學期）：全程平均每學期 ${avgAll} 學分；本學期後 ${futureSems} 學期平均需修 ${avgFuture} 學分。`;
      }
    }
    if (catRow) {
      const hasMeta = (meta.courseItems && meta.courseItems.length > 0) || doneCredits > 0;
      catRow.innerHTML = hasMeta
        ? [
            `<span class="tag tag-req mono">必修 ${meta.reqCredits || 0}${summary.req ? `+${summary.req}` : ""}</span>`,
            `<span class="tag tag-elec mono">選修 ${meta.elecCredits || 0}${summary.elec ? `+${summary.elec}` : ""}</span>`,
            `<span class="tag tag-gened mono">通識 ${meta.genedCredits || 0}${summary.gened ? `+${summary.gened}` : ""}</span>`,
            `<span class="tag mono">體育 ${meta.peCredits || 0}</span>`,
          ].join("")
        : `<span class="muted-meta">匯入歷年紀錄或手動填入已通過學分，即可自動計算畢業進度與每學期平均學分。</span>`;
    }
    if (tIn && document.activeElement !== tIn) tIn.value = String(target);
    if (pIn && document.activeElement !== pIn) pIn.value = hasManual ? String(goal.manualPassedCredits) : "";
    if (sIn && document.activeElement !== sIn) sIn.value = goal.remainingSemesters ? String(goal.remainingSemesters) : "";
  }

  function computeGenedProgress(selected) {
    // Official NCHU 110+ Gen-Ed 28-credit structure
    const done = { E: 0, F: 0, G: 0, K: 0, M: 0, L: 0, "3": 0, N: 0, other: 0 };
    const plan = { E: 0, F: 0, G: 0, K: 0, M: 0, L: 0, "3": 0, N: 0, other: 0 };

    const items = (state.takenMeta && state.takenMeta.courseItems) || [];
    for (const it of items) {
      if (it.cat !== "gened") continue;
      const cr = Number(it.credits) || 0;
      const area = it.geArea || TakenParser.detectGenedArea("", it.name);
      if (area && done[area] !== undefined) done[area] += cr;
      else done.other += cr;
    }
    for (const c of selected || []) {
      const isGe = c.category === "gened" || (c.genedAreas && c.genedAreas.length > 0);
      if (!isGe) continue;
      const cr = Number(c.credits) || 0;
      const area = (c.genedAreas && c.genedAreas[0]) || TakenParser.detectGenedArea("", c.name);
      if (area && plan[area] !== undefined) plan[area] += cr;
      else plan.other += cr;
    }

    const totalDone = Object.values(done).reduce((a, b) => a + b, 0);
    const totalPlan = Object.values(plan).reduce((a, b) => a + b, 0);
    const coreDone = done.M + done.L;
    const corePlan = plan.M + plan.L;

    const buckets = [
      { key: "3", label: "國文／敘事", done: done["3"], plan: plan["3"], min: 4, hint: "語文必 4" },
      { key: "N", label: "外國語文", done: done.N, plan: plan.N, min: 4, hint: "語文 ≥ 4" },
      { key: "L", label: "資訊素養", done: done.L, plan: plan.L, min: 1, hint: "校定必 1" },
      { key: "M", label: "核心素養", done: coreDone, plan: corePlan, min: 3, hint: "含資素 ≥ 3" },
      { key: "E", label: "人文領域", done: done.E, plan: plan.E, min: 2, hint: "至少 1 門" },
      { key: "F", label: "社會領域", done: done.F, plan: plan.F, min: 2, hint: "至少 1 門" },
      { key: "G", label: "自然領域", done: done.G, plan: plan.G, min: 2, hint: "至少 1 門" },
      { key: "K", label: "統合領域", done: done.K, plan: plan.K, min: 4, hint: "至少 4 學分" },
    ];

    const missingAreas = buckets
      .filter((b) => b.done + b.plan < b.min)
      .map((b) => b.key);

    return { totalDone, totalPlan, totalTarget: 28, buckets, missingAreas };
  }

  function renderGenedChecklist(selected) {
    const grid = document.getElementById("genedGrid");
    const badge = document.getElementById("genedTotalBadge");
    if (!grid) return;
    const gp = computeGenedProgress(selected);
    const totalAll = gp.totalDone + gp.totalPlan;
    if (badge) {
      badge.textContent = `${gp.totalDone}${gp.totalPlan ? `+${gp.totalPlan}` : ""} / ${gp.totalTarget} 學分`;
    }
    grid.innerHTML = gp.buckets
      .map((b) => {
        const cur = b.done + b.plan;
        const met = cur >= b.min;
        return `<div class="ge-cell ${met ? "met" : ""}">
          <div class="ge-cell-top"><span>${esc(b.label)}</span><span>${met ? "✓" : `缺 ${b.min - cur}`}</span></div>
          <div class="ge-cell-val mono">${b.done}${b.plan ? `<span style="opacity:.75">+${b.plan}</span>` : ""} / ${b.min}</div>
          <div class="ge-cell-sub">${esc(b.hint)}</div>
        </div>`;
      })
      .join("");
  }

  function renderRequiredChecklist() {
    const sub = document.getElementById("reqCheckSub");
    const box = document.getElementById("requiredChecklist");
    if (!box) return;
    const myDept = state.profile && state.profile.deptCode;
    if (!myDept) {
      if (sub) sub.textContent = "尚未設定系所";
      box.innerHTML = `<div class="check-row" style="justify-content:space-between;cursor:default"><span>設定系級後自動列出該系 115-2 必修</span><button class="link-btn" type="button" id="reqSetProfileBtn">${tr("profileBtn")}</button></div>`;
      const b = document.getElementById("reqSetProfileBtn");
      if (b) b.onclick = openProfileModal;
      return;
    }
    const reqCourses = [];
    const seenTitle = new Set();
    for (const c of allCourses) {
      const dg = getDeptGradeForProfile(c, myDept);
      if (!dg || dg.req !== "必修") continue;
      if (state.profile.grade > 0 && dg.grade !== state.profile.grade) continue;
      const norm = TakenParser.normalizeTitle(c.name);
      if (seenTitle.has(norm)) continue;
      seenTitle.add(norm);
      reqCourses.push({ ...c, _grade: dg.grade });
    }
    reqCourses.sort((a, b) => a._grade - b._grade || a.name.localeCompare(b.name));
    const taken = takenNormSet();
    const doneCnt = reqCourses.filter((c) => taken.has(TakenParser.normalizeTitle(c.name))).length;
    if (sub) {
      const gl = state.profile.grade > 0 ? I18n.STRINGS.zh.gradeNames[state.profile.grade] : "全年級";
      sub.textContent = `${getDeptName(myDept)} ${gl} · ${doneCnt}/${reqCourses.length}`;
    }
    if (!reqCourses.length) {
      box.innerHTML = `<div class="check-row"><span>查無該年級當學期必修課，可切換「不限年級」檢視。</span></div>`;
      return;
    }
    box.innerHTML = reqCourses
      .map((c) => {
        const isDone = taken.has(TakenParser.normalizeTitle(c.name));
        return `<label class="check-row">
          <input type="checkbox" data-req-title="${esc(c.name)}" ${isDone ? "checked" : ""} />
          <span>${esc(cName(c))}</span>
          <em>${c._grade ? `Y${c._grade} · ` : ""}${c.credits}</em>
        </label>`;
      })
      .join("");
    box.querySelectorAll("[data-req-title]").forEach((cb) => {
      cb.onchange = () => {
        const name = cb.dataset.reqTitle;
        const norm = TakenParser.normalizeTitle(name);
        if (cb.checked) {
          if (!takenNormSet().has(norm)) state.takenCourses.push(name);
        } else {
          state.takenCourses = state.takenCourses.filter(
            (x) => TakenParser.normalizeTitle(x) !== norm
          );
        }
        recomputeTakenMetaFromList();
        persist();
        renderAll();
      };
    });
  }

  function toggleCourse(courseId) {
    const course = courseMap.get(courseId);
    if (!course) return;
    const idx = state.selectedIds.indexOf(courseId);
    if (idx >= 0) {
      state.selectedIds.splice(idx, 1);
      persist();
      renderAll();
      showToast(`已移除「${course.name}」`);
      return;
    }
    const conf = MathUtil.findConflictsWithSelection(course, getSelectedCourses(), periodsMeta);
    state.selectedIds.push(courseId);
    persist();
    renderAll();
    if (conf.length > 0) {
      showToast(`已加入（與 ${conf[0].other.name} 衝堂）`);
    } else if (isTakenCourse(course)) {
      showToast(`已加入（提醒：與已修課程清單重複）`);
    } else {
      showToast(`已加入「${course.name}」`);
    }
  }

  function openCourseDetail(courseId, focusNote) {
    const c = courseMap.get(courseId);
    if (!c) return;
    const vcat = courseVisualCategory(c);
    const isAdded = state.selectedIds.includes(c.id);
    const conflicts = MathUtil.findConflictsWithSelection(c, getSelectedCourses(), periodsMeta);
    const confHtml = conflicts.length
      ? `<div class="alert-card danger">${ICONS.alert}<div><strong>與已選課程衝堂：</strong>${conflicts.map((x) => esc(x.other.name)).join("、")}</div></div>`
      : "";
    const roomStr = `${c.room || "未定"}${c.campus ? "（" + c.campus + "）" : ""}`;
    const rows = [
      ["開課單位", `${c.dept}（${c.className}）`],
      ["課程代碼", `${c.code}${c.serial ? " / 序號 " + c.serial : ""}`],
      ["上課時間", MathUtil.formatCourseTime(c, periodsMeta)],
      ["教室校區", roomStr],
      ["授課教師", c.instructor || "待聘"],
      ["授課語言", c.lang || "中文"],
    ];
    if (c.genedGroups && c.genedGroups.length) rows.push(["通識領域", c.genedGroups.join(" / ")]);
    if (c.note) rows.push(["備註", c.note]);
    const dlHtml = rows
      .map(([k, v]) => `<div class="detail-dl-row"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
      .join("");

    const cNote = getCourseNote(c.id);
    const curLang = state.lang || "zh";
    const sweetChips = SWEET_OPTIONS.map(
      (o) => `<button class="chip ${cNote.sweet === o.val ? "active" : ""}" type="button" data-sweet-val="${o.val}">${I18n.STRINGS[curLang].sweetOpts[o.val]}</button>`
    ).join("");
    const workChips = WORKLOAD_OPTIONS.map(
      (o) => `<button class="chip ${cNote.workload === o.val ? "active" : ""}" type="button" data-work-val="${o.val}">${I18n.STRINGS[curLang].workOpts[o.val]}</button>`
    ).join("");

    document.getElementById("detailBody").innerHTML = `
      <div class="badges">
        <span class="tag tag-${vcat}">${esc(courseCategoryLabel(c, vcat))}</span>
        <span class="tag">${esc(c.dept)}</span>
        <span class="tag mono">${esc(c.credits)} ${tr("creditsUnit")}</span>
        ${isTakenCourse(c) ? `<span class="tag tag-done">${tr("tagDone")}</span>` : ""}
      </div>
      <h2 id="detailTitle" class="detail-title">${esc(cName(c))}</h2>
      <p class="detail-en">${esc(curLang === "en" ? c.name : c.nameEn || "")}</p>
      ${confHtml}
      <div class="note-editor" id="noteEditorBox">
        <div class="note-editor-head">${tr("noteEditorTitle")}<span>${tr("noteEditorSub")}</span></div>
        <div class="auto-group">
          <span class="auto-label">${tr("noteSweetLabel")}</span>
          <div class="chip-row" id="noteSweetGroup">${sweetChips}</div>
        </div>
        <div class="auto-group">
          <span class="auto-label">${tr("noteWorkLabel")}</span>
          <div class="chip-row" id="noteWorkGroup">${workChips}</div>
        </div>
        <textarea id="noteTextarea" class="note-textarea" placeholder="${esc(tr("notePlaceholder"))}">${esc(cNote.note || "")}</textarea>
        <button id="saveNoteBtn" class="btn btn-secondary btn-block" type="button">${tr("saveNote")}</button>
      </div>
      <dl class="detail-dl">${dlHtml}</dl>
      <div class="detail-actions">
        <button id="detailToggleBtn" class="btn ${isAdded ? "btn-danger-outline" : "btn-primary"}" type="button">${isAdded ? tr("detailRemove") : tr("detailAdd")}</button>
        <button id="detailCloseBtn" class="btn btn-secondary" type="button">${tr("close")}</button>
      </div>
    `;
    document.getElementById("detailBackdrop").classList.remove("hidden");

    let draftSweet = cNote.sweet || "";
    let draftWork = cNote.workload || "";
    document.querySelectorAll("#noteSweetGroup .chip").forEach((chip) => {
      chip.onclick = () => {
        draftSweet = draftSweet === chip.dataset.sweetVal ? "" : chip.dataset.sweetVal;
        document.querySelectorAll("#noteSweetGroup .chip").forEach((x) => {
          x.classList.toggle("active", x.dataset.sweetVal === draftSweet);
        });
      };
    });
    document.querySelectorAll("#noteWorkGroup .chip").forEach((chip) => {
      chip.onclick = () => {
        draftWork = draftWork === chip.dataset.workVal ? "" : chip.dataset.workVal;
        document.querySelectorAll("#noteWorkGroup .chip").forEach((x) => {
          x.classList.toggle("active", x.dataset.workVal === draftWork);
        });
      };
    });
    document.getElementById("saveNoteBtn").onclick = () => {
      const text = document.getElementById("noteTextarea").value.trim();
      state.courseNotes = state.courseNotes || {};
      if (!draftSweet && !draftWork && !text) delete state.courseNotes[c.id];
      else state.courseNotes[c.id] = { sweet: draftSweet, workload: draftWork, note: text };
      persist();
      renderAll();
      showToast("已儲存課程註記（僅存本機）");
    };
    document.getElementById("detailCloseBtn").onclick = closeDetail;
    document.getElementById("detailToggleBtn").onclick = () => {
      toggleCourse(c.id);
      closeDetail();
    };
    if (focusNote) setTimeout(() => document.getElementById("noteTextarea")?.focus(), 80);
  }

  function closeDetail() {
    document.getElementById("detailBackdrop").classList.add("hidden");
  }

  /* Profile & 7-digit Student ID Modal */
  function openProfileModal() {
    document.getElementById("sidInput").value = "";
    draftProfileSplitDept = "";
    document.getElementById("sidSplitGroup").classList.add("hidden");
    const msg = document.getElementById("sidMsg");
    msg.className = "sid-msg";
    msg.textContent = "學士班前 7 碼：4 ＋ 3 碼入學學年 ＋ 3 碼系所代碼";
    const ds = document.getElementById("profileDeptSelect");
    const gs = document.getElementById("profileGradeSelect");
    if (ds) ds.value = (state.profile && state.profile.deptCode) || "";
    if (gs) gs.value = String((state.profile && state.profile.grade) || 0);
    document.getElementById("profileBackdrop").classList.remove("hidden");
    setTimeout(() => document.getElementById("sidInput")?.focus(), 60);
  }

  function closeProfileModal() {
    document.getElementById("profileBackdrop").classList.add("hidden");
  }

  function handleSidInput(val) {
    const msg = document.getElementById("sidMsg");
    const splitGrp = document.getElementById("sidSplitGroup");
    const splitBtns = document.getElementById("sidSplitBtns");
    const ds = document.getElementById("profileDeptSelect");
    const gs = document.getElementById("profileGradeSelect");

    const cleaned = String(val || "").replace(/\D/g, "").slice(0, 7);
    if (!cleaned) {
      msg.className = "sid-msg";
      msg.textContent = "學士班前 7 碼：4 ＋ 3 碼入學學年 ＋ 3 碼系所代碼";
      splitGrp.classList.add("hidden");
      return;
    }
    if (cleaned.length < 7) {
      msg.className = "sid-msg";
      msg.textContent = `已輸入 ${cleaned.length} / 7 碼…`;
      splitGrp.classList.add("hidden");
      return;
    }

    const r = StudentId.parseStudentId(cleaned);
    if (!r.ok) {
      msg.className = "sid-msg bad";
      msg.textContent = `⚠ ${r.msg}`;
      splitGrp.classList.add("hidden");
      return;
    }
    if (r.isExtension) {
      msg.className = "sid-msg warn";
      msg.textContent = `偵測為進修學士班（${r.entryYear} 學年入學・${r.gradeLabel}），請於下方手動選取系所（如 N01G 創經學程）。`;
      gs.value = String(r.gradeNum);
      splitGrp.classList.add("hidden");
      return;
    }
    if (!r.matched || !r.dept) {
      msg.className = "sid-msg warn";
      msg.textContent = `入學 ${r.entryYear} 學年（${r.gradeLabel}），無法自動對應 4 碼學程／此系代碼，請於下方手動選擇。`;
      gs.value = String(r.gradeNum);
      splitGrp.classList.add("hidden");
      return;
    }

    msg.className = "sid-msg ok";
    msg.textContent = `✅ ${r.dept.name} · ${r.gradeLabel}（入學 ${r.entryYear} 學年）`;
    gs.value = String(r.gradeNum);

    if (r.dept.courseCodes && r.dept.courseCodes.length > 1) {
      draftProfileSplitDept = r.dept.courseCodes[0];
      ds.value = draftProfileSplitDept;
      splitBtns.innerHTML = r.dept.courseCodes
        .map((code, i) => {
          const lbl = (r.dept.splitLabels && r.dept.splitLabels[code]) || code;
          return `<button class="chip ${i === 0 ? "active" : ""}" type="button" data-split-code="${code}">${esc(lbl)}（${code}）</button>`;
        })
        .join("");
      splitBtns.querySelectorAll("[data-split-code]").forEach((btn) => {
        btn.onclick = () => {
          draftProfileSplitDept = btn.dataset.splitCode;
          ds.value = draftProfileSplitDept;
          splitBtns.querySelectorAll("[data-split-code]").forEach((x) => x.classList.remove("active"));
          btn.classList.add("active");
        };
      });
      splitGrp.classList.remove("hidden");
    } else {
      const code = r.dept.courseCodes ? r.dept.courseCodes[0] : "";
      ds.value = code;
      splitGrp.classList.add("hidden");
    }
  }

  /* Taken Courses Importer Modal */
  function openTakenModal() {
    pendingParsedTaken = [];
    document.getElementById("takenPreviewBox").classList.add("hidden");
    document.getElementById("takenPasteArea").value = "";
    renderTakenSavedChips();
    document.getElementById("takenBackdrop").classList.remove("hidden");
  }

  function closeTakenModal() {
    document.getElementById("takenBackdrop").classList.add("hidden");
  }

  function recomputeTakenMetaFromList() {
    const itemsMap = new Map(
      ((state.takenMeta && state.takenMeta.courseItems) || []).map((it) => [TakenParser.normalizeTitle(it.name), it])
    );
    const items = (state.takenCourses || []).map((name) => {
      const hit = itemsMap.get(TakenParser.normalizeTitle(name));
      return hit || { name, cat: "other", credits: 0 };
    });
    const totals = TakenParser.summarizeItems(items);
    state.takenMeta = { ...totals, courseItems: items };
  }

  function renderTakenSavedChips() {
    const list = state.takenCourses || [];
    const cnt = document.getElementById("takenModalCount");
    if (cnt) cnt.textContent = list.length;
    const box = document.getElementById("takenSavedChips");
    if (!box) return;
    if (!list.length) {
      box.innerHTML = `<span class="muted-meta">目前尚未記錄任何已修課程。</span>`;
      return;
    }
    box.innerHTML = list
      .map(
        (name, idx) =>
          `<span class="taken-chip"><span>${esc(name)}</span><button type="button" data-rm-taken="${idx}" aria-label="移除 ${esc(name)}">×</button></span>`
      )
      .join("");
    box.querySelectorAll("[data-rm-taken]").forEach((btn) => {
      btn.onclick = () => {
        state.takenCourses.splice(Number(btn.dataset.rmTaken), 1);
        recomputeTakenMetaFromList();
        persist();
        renderTakenSavedChips();
        renderAll();
      };
    });
  }

  function showTakenPreview(parsed) {
    const items = Array.isArray(parsed) ? parsed.map((n) => ({ name: n, cat: "other", credits: 0 })) : (parsed.passed || []);
    const failedCount = parsed && !Array.isArray(parsed) ? parsed.failedCount || 0 : 0;
    const totals = parsed && !Array.isArray(parsed) ? parsed.totals : TakenParser.summarizeItems(items);
    pendingParsedTaken = items;
    const box = document.getElementById("takenPreviewBox");
    const lbl = document.getElementById("takenPreviewLabel");
    const sum = document.getElementById("takenPreviewSummary");
    const chips = document.getElementById("takenPreviewChips");
    if (!items.length) {
      box.classList.add("hidden");
      showToast("沒有解析出課程名稱，請確認內容格式");
      return;
    }
    const existing = takenNormSet();
    const newCount = items.filter((it) => !existing.has(TakenParser.normalizeTitle(it.name))).length;
    lbl.textContent = `已通過 ${items.length} 門（新增 ${newCount} 門）`;
    if (sum) {
      const failNote = failedCount > 0 ? `｜已略過 ${failedCount} 門未通過（保留可重修）` : "";
      sum.textContent = `學分小計 ${totals.totalCredits}（必修 ${totals.reqCredits}・選修 ${totals.elecCredits}・通識 ${totals.genedCredits}・體育 ${totals.peCredits}）${failNote}｜已丟棄分數等其他欄位`;
    }
    chips.innerHTML = items
      .map((it) => {
        const cls = it.cat === "req" ? "tag-req" : it.cat === "elec" ? "tag-elec" : it.cat === "gened" ? "tag-gened" : "";
        return `<span class="tag ${cls}">${esc(it.name)}${it.credits ? ` (${it.credits})` : ""}</span>`;
      })
      .join("");
    box.classList.remove("hidden");
  }

  function switchTab(tabName) {
    document.querySelectorAll(".tab-panel").forEach((el) => {
      el.classList.toggle("active", el.id === `tab-${tabName}`);
    });
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function populateCatalogSelectors() {
    if (!periodsMeta) return;
    const colleges = periodsMeta.colleges || [];
    const nchuDepts = (periodsMeta.depts && periodsMeta.depts.nchu) || [];
    const ntcuDepts = (periodsMeta.depts && periodsMeta.depts.ntcu) || [];
    const allDepts = [
      ...nchuDepts.map((d) => ({ ...d, school: "nchu" })),
      ...ntcuDepts.map((d) => ({ ...d, school: "ntcu" })),
    ];

    renderCollegeChips();
    renderDeptSelect();

    const groupsHtml = colleges
      .filter((col) => col.id !== "gened" && col.id !== "taica" && col.id !== "ntcu")
      .map((col) => {
        const opts = allDepts
          .filter((d) => d.college === col.id)
          .map((d) => `<option value="${esc(d.code)}">${esc(d.name)}（${d.code}）</option>`)
          .join("");
        return `<optgroup label="${esc(col.name)}">${opts}</optgroup>`;
      })
      .join("");

    const profileSel = document.getElementById("profileDeptSelect");
    if (profileSel) {
      profileSel.innerHTML = `<option value="">— 未指定 —</option>${groupsHtml}`;
      profileSel.value = (state.profile && state.profile.deptCode) || "";
    }
    const majorSel = document.getElementById("autoMajorDept");
    if (majorSel) {
      majorSel.innerHTML = `<option value="">不指定（依通識與選修排）</option>${groupsHtml}`;
      majorSel.value = (state.profile && state.profile.deptCode) || "";
    }
    const autoGrade = document.getElementById("autoMajorGrade");
    if (autoGrade && state.profile && state.profile.grade) {
      autoGrade.value = String(state.profile.grade);
    }
  }

  function renderCollegeChips() {
    const grp = document.getElementById("filterCollege");
    if (!grp || !periodsMeta) return;
    let cols = periodsMeta.colleges || [];
    if (filters.cat === "gened") cols = cols.filter((c) => c.id === "gened");
    else if (filters.cat === "taica") cols = cols.filter((c) => c.id === "taica");
    else if (filters.cat === "ext") cols = cols.filter((c) => c.id === "ext");
    else if (filters.cat === "ntcu") cols = cols.filter((c) => c.id === "ntcu");
    else if (filters.cat === "mydept" || filters.cat === "myreq") cols = [];

    grp.classList.toggle("hidden", cols.length <= 1);
    grp.innerHTML =
      `<button class="chip ${filters.college === "all" ? "active" : ""}" type="button" data-val="all">${tr("allColleges")}</button>` +
      cols
        .map(
          (c) => `<button class="chip ${filters.college === c.id ? "active" : ""}" type="button" data-val="${esc(c.id)}">${esc(c.name)}</button>`
        )
        .join("");
    grp.querySelectorAll(".chip").forEach((chip) => {
      chip.onclick = () => {
        filters.college = chip.dataset.val;
        filters.dept = "all";
        visibleLimit = PAGE_SIZE;
        grp.querySelectorAll(".chip").forEach((x) => x.classList.remove("active"));
        chip.classList.add("active");
        renderDeptSelect();
        renderBrowseTab(getSelectedCourses());
      };
    });
  }

  function renderDeptSelect() {
    const sel = document.getElementById("filterDeptSelect");
    if (!sel || !periodsMeta) return;
    if (filters.cat === "gened" || filters.college === "gened") {
      const areas = periodsMeta.genedAreas || [];
      sel.innerHTML =
        `<option value="all">${tr("allGenedAreas")} (${areas.length})</option>` +
        areas
          .map((a) => `<option value="GE_${esc(a.code)}" ${filters.dept === `GE_${a.code}` ? "selected" : ""}>${esc(a.name)}</option>`)
          .join("");
      return;
    }
    const allDepts = [
      ...((periodsMeta.depts && periodsMeta.depts.nchu) || []),
      ...((periodsMeta.depts && periodsMeta.depts.ntcu) || []),
    ].filter((d) => {
      if (filters.college !== "all" && d.college !== filters.college) return false;
      if (filters.cat === "ntcu" && d.college !== "ntcu") return false;
      if (filters.cat === "ext" && d.college !== "ext") return false;
      if (filters.cat === "taica" && d.college !== "taica") return false;
      return true;
    });
    sel.innerHTML =
      `<option value="all">${tr("allDepts")} (${allDepts.length})</option>` +
      allDepts
        .map((d) => `<option value="${esc(d.code)}" ${filters.dept === d.code ? "selected" : ""}>${esc(d.name)}</option>`)
        .join("");
  }

  function closeAuto() {
    document.getElementById("autoBackdrop").classList.add("hidden");
  }

  function getActiveVals(containerId) {
    return Array.from(document.querySelectorAll(`#${containerId} .chip.active`)).map(
      (el) => el.dataset.val
    );
  }

  function runAutoSchedule() {
    const Scheduler = window.TimetableScheduler;
    if (!Scheduler || !periodsMeta) return;
    const algorithm = getActiveVals("autoAlgo")[0] || state.algorithm || "beam";
    state.algorithm = algorithm;
    persist();

    const majorDept = document.getElementById("autoMajorDept").value;
    const majorGrade = Number(document.getElementById("autoMajorGrade").value || 0);
    const targetCredits = Number(getActiveVals("autoCredits")[0] || 18);
    const genedMode = getActiveVals("autoGenedMode")[0] || "fill1";
    const genedAreas = getActiveVals("autoGenedAreas");
    const timeBands = getActiveVals("autoBands");
    if (!timeBands.length) {
      showToast(state.lang === "en" ? "Pick at least one time band" : "請至少選一個允許時段");
      return;
    }
    const avoidVals = getActiveVals("autoAvoid");
    const avoidDays = [];
    if (avoidVals.includes("day1")) avoidDays.push(1);
    if (avoidVals.includes("day5")) avoidDays.push(5);

      const gp = computeGenedProgress(getSelectedCourses());
      const res = Scheduler.generateSchedules(allCourses, periodsMeta, {
      algorithm,
      majorDept,
      majorGrade,
      targetCredits,
      genedMode,
      genedAreas,
      missingGenedAreas: gp.missingAreas,
      includeOtherDepts: Boolean(document.getElementById("autoIncludeOtherDepts")?.checked),
      includeTaica: document.getElementById("autoIncludeTaica").checked,
      includeNtcu: document.getElementById("autoIncludeNtcu").checked,
      includeExt: document.getElementById("autoIncludeExt").checked,
      transitBuffer: document.getElementById("autoTransitBuffer").checked,
      excludeCompleted: document.getElementById("autoExcludeDone").checked,
      keepSelectedIds: document.getElementById("autoKeepCurrent").checked ? state.selectedIds : [],
      timeBands,
      avoidDays,
      avoidEarly8: avoidVals.includes("early8"),
      completedMatcher: isTakenCourse,
      notesMap: state.courseNotes,
      seedOffset: autoSeed,
      maxResults: 3,
    });

    lastAutoPlans = res.plans;
    const out = document.getElementById("autoResults");
    if (!res.plans.length || res.plans[0].courses.length === 0) {
      out.innerHTML = `<div class="alert-card warning">${ICONS.alert}<div>${esc(tr("noPlanWarn"))}</div></div>`;
      return;
    }

    const algoNames = { beam: "Beam Search", csp: "CSP + MRV", greedy: "Greedy" };
    const perfLine = `<div class="algo-perf">${algoNames[res.algorithm] || res.algorithm} · ${res.elapsedMs} ms · ${res.poolSize} candidates · BigInt Bitmask</div>`;
    const isEn = state.lang === "en";

    out.innerHTML =
      perfLine +
      res.plans
        .map((plan, idx) => {
          const dArr = I18n.STRINGS[isEn ? "en" : "zh"].dayShort;
          const dayStr = plan.days.map((d) => (isEn ? dArr[d] : `週${dArr[d]}`)).join("・") || "—";
          const stats = isEn
            ? `Req ${plan.majorReqCount} · Elec ${plan.majorElecCount} · GE ${plan.genedCount}`
            : `必修 ${plan.majorReqCount} · 選修 ${plan.majorElecCount} · 通識 ${plan.genedCount}`;
          const gapNote =
            plan.gapMinutes > 0
              ? isEn
                ? ` · idle ${plan.gapMinutes}m`
                : `｜空堂 ${plan.gapMinutes} 分`
              : isEn
              ? " · compact"
              : "｜無長空堂";
          const chips = plan.courses
            .slice()
            .sort((a, b) => (a.slots[0]?.day || 9) - (b.slots[0]?.day || 9))
            .map((c) => {
              const vc = courseVisualCategory(c);
              return `<span class="tag tag-${vc}">${esc(cName(c))} (${esc(c.credits)})</span>`;
            })
            .join("");
          return `
            <div class="auto-plan-card">
              <div class="auto-plan-head">
                <div class="auto-plan-title">${isEn ? `Plan ${idx + 1}` : `方案 ${idx + 1}`} · ${plan.totalCredits} ${tr("creditsUnit")}</div>
                <span class="tag mono">${stats}</span>
              </div>
              <div class="auto-plan-meta">${isEn ? `${plan.dayCount} days` : `上課 ${plan.dayCount} 天`}（${dayStr}）${gapNote}</div>
              <div class="auto-plan-courses">${chips}</div>
              <button class="btn btn-primary btn-block" type="button" data-apply-plan="${idx}">${esc(tr("applyPlan"))}</button>
            </div>`;
        })
        .join("");

    out.querySelectorAll("[data-apply-plan]").forEach((btn) => {
      btn.onclick = () => {
        const plan = lastAutoPlans[Number(btn.dataset.applyPlan)];
        if (!plan) return;
        state.selectedIds = plan.courses.map((c) => c.id);
        persist();
        renderAll();
        closeAuto();
        switchTab("schedule");
        showToast(`已套用方案 ${Number(btn.dataset.applyPlan) + 1}（${plan.totalCredits} 學分）`);
      };
    });
  }

  function wireEvents() {
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });
    document.getElementById("btnViewDay").onclick = () => {
      state.viewMode = "day";
      persist();
      renderAll();
    };
    document.getElementById("btnViewWeek").onclick = () => {
      state.viewMode = "week";
      persist();
      renderAll();
    };
    document.getElementById("themeToggle").onclick = () => {
      const order = ["auto", "light", "dark"];
      state.theme = order[(order.indexOf(state.theme) + 1) % order.length];
      persist();
      applyTheme();
      const labels = { auto: "跟隨系統", light: "淺色", dark: "深色" };
      showToast(`主題：${labels[state.theme]}`);
    };
    document.getElementById("langToggle").onclick = () => {
      state.lang = state.lang === "en" ? "zh" : "en";
      persist();
      applyLanguage();
      renderCollegeChips();
      renderDeptSelect();
      renderAll();
      if (lastAutoPlans.length) runAutoSchedule();
      showToast(state.lang === "en" ? "Language: English" : "語言：繁體中文");
    };
    document.querySelectorAll("[data-palette]").forEach((btn) => {
      btn.onclick = () => {
        state.palette = btn.dataset.palette;
        persist();
        applyPalette();
        const label = I18n.STRINGS[state.lang || "zh"].palettes[state.palette] || state.palette;
        showToast(`${tr("paletteTitle")}：${label}`);
      };
    });

    // Swipe on Day View
    const swipeArea = document.getElementById("daySwipeArea");
    let touchX = null;
    swipeArea.addEventListener("touchstart", (e) => { touchX = e.changedTouches[0].clientX; }, { passive: true });
    swipeArea.addEventListener("touchend", (e) => {
      if (touchX === null) return;
      const dx = e.changedTouches[0].clientX - touchX;
      touchX = null;
      if (Math.abs(dx) < 55) return;
      if (dx < 0 && state.activeDay < 5) state.activeDay += 1;
      else if (dx > 0 && state.activeDay > 1) state.activeDay -= 1;
      else return;
      persist();
      renderAll();
    }, { passive: true });

    // Browse filters
    const searchInput = document.getElementById("searchInput");
    const clearBtn = document.getElementById("clearSearchBtn");
    searchInput.oninput = () => {
      filters.query = searchInput.value.trim();
      visibleLimit = PAGE_SIZE;
      clearBtn.classList.toggle("hidden", !filters.query);
      renderBrowseTab(getSelectedCourses());
    };
    clearBtn.onclick = () => {
      searchInput.value = "";
      filters.query = "";
      visibleLimit = PAGE_SIZE;
      clearBtn.classList.add("hidden");
      renderBrowseTab(getSelectedCourses());
    };

    document.querySelectorAll("#filterCategory .chip").forEach((chip) => {
      chip.onclick = () => {
        filters.cat = chip.dataset.val;
        filters.college = "all";
        filters.dept = "all";
        visibleLimit = PAGE_SIZE;
        document.querySelectorAll("#filterCategory .chip").forEach((x) => x.classList.remove("active"));
        chip.classList.add("active");
        renderCollegeChips();
        renderDeptSelect();
        renderBrowseTab(getSelectedCourses());
      };
    });

    ["filterDay", "filterType"].forEach((id) => {
      const key = id === "filterDay" ? "day" : "type";
      document.querySelectorAll(`#${id} .chip`).forEach((chip) => {
        chip.onclick = () => {
          filters[key] = chip.dataset.val;
          visibleLimit = PAGE_SIZE;
          document.querySelectorAll(`#${id} .chip`).forEach((x) => x.classList.remove("active"));
          chip.classList.add("active");
          renderBrowseTab(getSelectedCourses());
        };
      });
    });

    document.getElementById("filterDeptSelect").onchange = (e) => {
      filters.dept = e.target.value;
      visibleLimit = PAGE_SIZE;
      renderBrowseTab(getSelectedCourses());
    };
    document.getElementById("filterGradeSelect").onchange = (e) => {
      filters.grade = e.target.value;
      visibleLimit = PAGE_SIZE;
      renderBrowseTab(getSelectedCourses());
    };
    document.getElementById("loadMoreBtn").onclick = () => {
      visibleLimit += PAGE_SIZE;
      renderBrowseTab(getSelectedCourses());
    };
    document.getElementById("hideCompletedToggle").onchange = (e) => {
      filters.hideCompleted = e.target.checked;
      visibleLimit = PAGE_SIZE;
      renderBrowseTab(getSelectedCourses());
    };
    document.getElementById("hideConflictToggle").onchange = (e) => {
      filters.hideConflicts = e.target.checked;
      visibleLimit = PAGE_SIZE;
      renderBrowseTab(getSelectedCourses());
    };
    document.getElementById("resetFiltersBtn").onclick = () => {
      Object.assign(filters, {
        query: "",
        cat: "all",
        college: "all",
        dept: "all",
        grade: "all",
        day: "all",
        type: "all",
        hideConflicts: false,
        hideCompleted: false,
      });
      visibleLimit = PAGE_SIZE;
      searchInput.value = "";
      clearBtn.classList.add("hidden");
      document.getElementById("hideConflictToggle").checked = false;
      document.getElementById("hideCompletedToggle").checked = false;
      document.getElementById("filterGradeSelect").value = "all";
      [
        ["filterCategory", "all"],
        ["filterDay", "all"],
        ["filterType", "all"],
      ].forEach(([id, def]) => {
        document.querySelectorAll(`#${id} .chip`).forEach((c) => c.classList.toggle("active", c.dataset.val === def));
      });
      renderCollegeChips();
      renderDeptSelect();
      renderBrowseTab(getSelectedCourses());
    };

    // Profile modal
    document.getElementById("openProfileBtn").onclick = openProfileModal;
    document.getElementById("closeProfileBtn").onclick = closeProfileModal;
    document.getElementById("profileBackdrop").onclick = (e) => {
      if (e.target.id === "profileBackdrop") closeProfileModal();
    };
    document.getElementById("sidInput").oninput = (e) => handleSidInput(e.target.value);
    document.getElementById("saveProfileBtn").onclick = () => {
      const deptCode = document.getElementById("profileDeptSelect").value;
      const grade = Number(document.getElementById("profileGradeSelect").value || 0);
      const rawSid = document.getElementById("sidInput").value.trim();
      const parsed = /^\d{7}$/.test(rawSid) ? StudentId.parseStudentId(rawSid) : null;
      state.profile = {
        deptCode,
        grade,
        entryYear: parsed && parsed.ok ? parsed.entryYear : 0,
      };
      persist();
      // Sync into auto-scheduler dropdowns
      const am = document.getElementById("autoMajorDept");
      const ag = document.getElementById("autoMajorGrade");
      if (am) am.value = deptCode;
      if (ag) ag.value = String(grade);
      closeProfileModal();
      renderAll();
      showToast(deptCode ? `已設定系級：${getDeptName(deptCode)}${grade ? " " + I18n.STRINGS.zh.gradeNames[grade] : ""}` : "已清除系級設定");
    };
    document.getElementById("clearProfileBtn").onclick = () => {
      state.profile = { deptCode: "", grade: 0, entryYear: 0 };
      persist();
      const am = document.getElementById("autoMajorDept");
      const ag = document.getElementById("autoMajorGrade");
      if (am) am.value = "";
      if (ag) ag.value = "0";
      closeProfileModal();
      renderAll();
      showToast("已清除系級設定");
    };

    // Taken courses modal (accessible from Schedule toolbar, Credits tab, and Auto Scheduler)
    document.getElementById("openTakenBtn").onclick = openTakenModal;
    const tbImport = document.getElementById("openImportToolbarBtn");
    if (tbImport) tbImport.onclick = openTakenModal;
    document.getElementById("closeTakenBtn").onclick = closeTakenModal;
    document.getElementById("takenBackdrop").onclick = (e) => {
      if (e.target.id === "takenBackdrop") closeTakenModal();
    };
    document.getElementById("parseTakenBtn").onclick = () => {
      const raw = document.getElementById("takenPasteArea").value;
      const parsed = TakenParser.parseTakenText(raw, allCourses);
      showTakenPreview(parsed);
    };
    document.getElementById("takenFileInput").onchange = async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
      try {
        let text = "";
        if (isPdf) {
          showToast("正在於本機解析 PDF…（檔案不會上傳）");
          text = await TakenParser.extractPdfTextLines(file);
          if (!text || text.length < 20) {
            showToast("這份 PDF 是空白的（沒有文字層），請改用瀏覽器「列印 → 另存為 PDF」或全選複製貼上。");
            return;
          }
        } else {
          text = await file.text();
        }
        const parsed = TakenParser.parseTakenText(text, allCourses);
        showTakenPreview(parsed);
      } catch (err) {
        showToast(`解析失敗：${err.message}`);
      }
    };
    document.getElementById("confirmTakenBtn").onclick = () => {
      const existing = takenNormSet();
      state.takenMeta = state.takenMeta || { totalCredits: 0, reqCredits: 0, elecCredits: 0, genedCredits: 0, peCredits: 0, courseItems: [] };
      const curItems = Array.isArray(state.takenMeta.courseItems) ? state.takenMeta.courseItems.slice() : [];
      const itemIdx = new Map(curItems.map((x, i) => [TakenParser.normalizeTitle(x.name), i]));
      let added = 0;
      for (const it of pendingParsedTaken) {
        const norm = TakenParser.normalizeTitle(it.name);
        if (!existing.has(norm)) {
          existing.add(norm);
          state.takenCourses.push(it.name);
          curItems.push({ name: it.name, cat: it.cat || "other", geArea: it.geArea || "", credits: Number(it.credits) || 0 });
          itemIdx.set(norm, curItems.length - 1);
          added += 1;
        } else if (itemIdx.has(norm) && it.credits > 0 && !(curItems[itemIdx.get(norm)].credits > 0)) {
          curItems[itemIdx.get(norm)] = { name: it.name, cat: it.cat || "other", geArea: it.geArea || "", credits: Number(it.credits) || 0 };
        }
      }
      const totals = TakenParser.summarizeItems(curItems);
      state.takenMeta = { ...totals, courseItems: curItems };
      pendingParsedTaken = [];
      document.getElementById("takenPreviewBox").classList.add("hidden");
      document.getElementById("takenPasteArea").value = "";
      persist();
      renderTakenSavedChips();
      renderAll();
      showToast(`已匯入 ${added} 門新課程（目前合計 ${totals.totalCredits} 學分，僅存本機）`);
    };
    const addSingle = () => {
      const input = document.getElementById("takenSingleInput");
      const val = input.value.trim();
      if (!val) return;
      const norm = TakenParser.normalizeTitle(val);
      if (!takenNormSet().has(norm)) {
        state.takenCourses.push(val);
        recomputeTakenMetaFromList();
        persist();
        renderTakenSavedChips();
        renderAll();
        showToast(`已新增「${val}」`);
      } else {
        showToast("此課名已在清單中");
      }
      input.value = "";
    };
    document.getElementById("addSingleTakenBtn").onclick = addSingle;
    document.getElementById("takenSingleInput").onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addSingle();
      }
    };
    document.getElementById("clearTakenBtn").onclick = () => {
      if (!state.takenCourses.length) return;
      if (window.confirm("確定要清空所有已修課程紀錄嗎？")) {
        state.takenCourses = [];
        state.takenMeta = { totalCredits: 0, reqCredits: 0, elecCredits: 0, genedCredits: 0, peCredits: 0, courseItems: [] };
        persist();
        renderTakenSavedChips();
        renderAll();
        showToast("已清空已修清單");
      }
    };

    // Graduation progress inline inputs
    const wireGoalInput = (id, key, isStr) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.oninput = () => {
        state.gradGoal = state.gradGoal || { targetCredits: 128, manualPassedCredits: "", remainingSemesters: 0 };
        state.gradGoal[key] = isStr ? el.value.trim() : Number(el.value) || 0;
        persist();
        renderGraduationProgress(computeCategorySummary(getSelectedCourses()));
      };
    };
    wireGoalInput("gradTargetInput", "targetCredits", false);
    wireGoalInput("gradPassedInput", "manualPassedCredits", true);
    wireGoalInput("gradSemInput", "remainingSemesters", false);

    // Auto scheduler modal
    document.getElementById("openAutoSchedBtn").onclick = () => {
      const am = document.getElementById("autoMajorDept");
      const ag = document.getElementById("autoMajorGrade");
      if (am && !am.value && state.profile && state.profile.deptCode) am.value = state.profile.deptCode;
      if (ag && ag.value === "0" && state.profile && state.profile.grade) ag.value = String(state.profile.grade);
      document.getElementById("autoTakenCount").textContent = (state.takenCourses || []).length;
      document.getElementById("autoBackdrop").classList.remove("hidden");
      if (!lastAutoPlans.length) runAutoSchedule();
    };
    document.getElementById("closeAutoBtn").onclick = closeAuto;
    document.getElementById("autoBackdrop").onclick = (e) => {
      if (e.target.id === "autoBackdrop") closeAuto();
    };
    document.getElementById("autoOpenProfileBtn").onclick = () => {
      closeAuto();
      openProfileModal();
    };
    document.getElementById("autoOpenTakenBtn").onclick = () => {
      closeAuto();
      openTakenModal();
    };
    document.querySelectorAll("#autoAlgo .chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.val === (state.algorithm || "beam"));
    });
    ["autoAlgo", "autoCredits", "autoGenedMode"].forEach((id) => {
      const grp = document.getElementById(id);
      grp.querySelectorAll(".chip").forEach((c) => {
        c.onclick = () => {
          grp.querySelectorAll(".chip").forEach((x) => x.classList.remove("active"));
          c.classList.add("active");
          if (id === "autoGenedMode") {
            document.getElementById("autoGenedAreasGroup").classList.toggle("hidden", c.dataset.val === "none");
          }
        };
      });
    });
    ["autoGenedAreas", "autoBands", "autoAvoid"].forEach((id) => {
      document.querySelectorAll(`#${id} .chip`).forEach((c) => {
        c.onclick = () => c.classList.toggle("active");
      });
    });
    document.getElementById("runAutoBtn").onclick = () => {
      autoSeed = 0;
      runAutoSchedule();
      document.getElementById("autoResults").scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
    document.getElementById("rerollAutoBtn").onclick = () => {
      autoSeed += 1;
      runAutoSchedule();
      document.getElementById("autoResults").scrollIntoView({ behavior: "smooth", block: "nearest" });
    };

    // Backup / Export / Clear
    document.getElementById("clearAllBtn").onclick = () => {
      if (!state.selectedIds.length) {
        showToast("目前課表已經是空的");
        return;
      }
      if (window.confirm("確定要清空目前課表嗎？（不會清除已修課程清單與系級）")) {
        state.selectedIds = [];
        persist();
        renderAll();
        showToast("已清空課表");
      }
    };
    document.getElementById("exportIcsBtn").onclick = () => {
      const sel = getSelectedCourses();
      if (!sel.length) {
        showToast(state.lang === "en" ? "Schedule is empty" : "課表目前是空的");
        return;
      }
      window.TimetableICS.downloadIcs(sel, periodsMeta);
      showToast(state.lang === "en" ? "Exported .ics calendar" : "已匯出 .ics 行事曆檔");
    };
    document.getElementById("exportBtn").onclick = () => {
      Storage.exportJson(state);
      showToast("已匯出 JSON 備份檔");
    };
    document.getElementById("importInput").onchange = async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        const text = await file.text();
        const validIds = new Set(allCourses.map((c) => c.id));
        const res = Storage.parseImportJson(text, validIds);
        state.selectedIds = res.selectedIds;
        if (res.profile) state.profile = { ...state.profile, ...res.profile };
        if (res.takenCourses) state.takenCourses = res.takenCourses;
        if (res.takenMeta) state.takenMeta = { ...state.takenMeta, ...res.takenMeta };
        if (res.gradGoal) state.gradGoal = { ...state.gradGoal, ...res.gradGoal };
        if (res.courseNotes) state.courseNotes = { ...state.courseNotes, ...res.courseNotes };
        persist();
        renderAll();
        showToast(`已匯入 ${res.selectedIds.length} 門課程`);
      } catch (err) {
        showToast(`匯入失敗：${err.message}`);
      }
    };

    document.getElementById("detailBackdrop").onclick = (e) => {
      if (e.target.id === "detailBackdrop") closeDetail();
    };
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeDetail();
        closeAuto();
        closeProfileModal();
        closeTakenModal();
      }
    });
  }

  async function init() {
    applyTheme();
    applyPalette();
    applyLanguage();
    wireEvents();
    try {
      const ver = "20261228-nchu-v4";
      const [periodsRes, nchuRes, ntcuRes] = await Promise.all([
        fetch(`./data/periods.json?v=${ver}`, { cache: "no-store" }),
        fetch(`./data/nchu-1152-courses.json?v=${ver}`, { cache: "no-store" }),
        fetch(`./data/ntcu-1152.json?v=${ver}`, { cache: "no-store" }),
      ]);
      periodsMeta = await periodsRes.json();
      const nchuData = await nchuRes.json();
      const ntcuData = await ntcuRes.json();
      allCourses = [...nchuData.courses, ...ntcuData.courses];
      courseMap = new Map(allCourses.map((c) => [c.id, c]));
      populateCatalogSelectors();
      renderAll();
    } catch (err) {
      document.getElementById("weekView").innerHTML = `
        <div class="empty-state">
          <h3>載入課表資料失敗</h3>
          <p>${esc(err.message)}。請確認透過 HTTPS 或本機 HTTP 伺服器開啟此頁面。</p>
        </div>`;
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  init();
})();
