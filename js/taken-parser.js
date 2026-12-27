/* Pure local-only parser for NCHU academic history records (pasted text, CSV/TSV, JSON, or text-layer PDF).
 * Evaluates pass/fail (>= 60 or 通過) strictly in memory, then IMMEDIATELY discards scores, GPA, IDs, and names.
 * Only plain { name, cat, credits } entries leave the parser.
 */
(function (global) {
  "use strict";

  const PDFJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
  const PDFJS_SRI = "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e";
  const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  const HEADER_STOPWORDS = new Set([
    "課程名稱", "科目名稱", "課名", "選課號碼", "選課代碼", "學期", "序號",
    "開課系所", "選課系所", "開課單位", "必選修別", "必選別", "學群",
    "課程分類", "畢業學分", "學分", "學分數", "承認別", "畢審類別",
    "評分", "備註", "狀態", "通過", "必修", "選修", "通識", "校際選課",
    "本系-必修", "本系-選修", "外系-選修", "合計", "總計", "回上頁", "查詢結果",
    "列印", "匯出", "說明", "全", "半", "中文", "英文", "日文",
    "課程別", "等第", "累計平均", "歷年班排名", "歷年系排名", "年級", "學系",
  ]);

  function normalizeTitle(str) {
    return String(str || "")
      .normalize("NFKC")
      .replace(/（/g, "(")
      .replace(/）/g, ")")
      .trim()
      .replace(/\s+[A-Za-z0-9]$/, "")
      .replace(/\s+/g, "")
      .toLowerCase();
  }

  function cleanCourseTitle(tok) {
    let s = String(tok || "").normalize("NFKC").trim();
    // Strip trailing English subtitle when pasted together with Chinese title (e.g. "企業倫理 Business Ethics")
    const bi = s.match(/^([\u4e00-\u9fff0-9A-Za-z()（）「」『』·・:：／/\-\s]+?)\s+([A-Za-z][A-Za-z0-9\s,&'\-:()（）./]+)$/);
    if (bi && /[\u4e00-\u9fff]/.test(bi[1])) {
      s = bi[1].trim();
    }
    return s
      .replace(/^["'「『]+|["'」』]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function looksLikeCourseName(tok) {
    const s = String(tok || "").trim();
    if (!s || s.length < 2 || s.length > 48) return false;
    if (HEADER_STOPWORDS.has(s)) return false;
    if (/^[\d.\-/:%\s]+$/.test(s)) return false;
    if (/^[A-Za-z0-9]{1,8}$/.test(s)) return false;
    if (/^(本系|外系|跨領域|體育|通識|國文|英文)[-－—]/.test(s)) return false;
    if (/^(查詢|請選|目前|總共|共\s*\d+|第\s*\d+|註[:：])/.test(s)) return false;
    if (/^\d{3,4}[-]?[12]$/.test(s)) return false;
    if (/^(必修|選修|半|全|必|選|體|通|是|否|Y|N)$/i.test(s)) return false;
    if (/^(人文|社會|自然|統合|核心素養|校際選課|資訊素養|體育|Physical Education)$/i.test(s)) return false;
    if (/^(Continuing Bachelor|Master|Ph\.D|Bachelor|General\()/i.test(s)) return false;
    const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
    const eng = (s.match(/[A-Za-z]/g) || []).length;
    return cjk >= 2 || eng >= 4;
  }

  function detectGenedArea(classifyToken, name) {
    const s = `${classifyToken || ""} ${name || ""}`;
    if (/敘事表達|大學國文|本國語文/.test(s)) return "3";
    if (/外國語文|大一英文|學術英文|英語溝通|進階英文/.test(s)) return "N";
    if (/資訊素養/.test(s)) return "L";
    if (/核心素養/.test(s)) return "M";
    if (/人文/.test(classifyToken || "")) return "E";
    if (/社會/.test(classifyToken || "")) return "F";
    if (/自然/.test(classifyToken || "")) return "G";
    if (/統合/.test(classifyToken || "")) return "K";
    return "";
  }

  function mapCategory(catToken, classifyToken, name) {
    const ct = `${catToken || ""} ${classifyToken || ""}`;
    if (/體|P\.E\.|Physical Education/i.test(ct)) return "pe";
    if (/^體育/.test(name || "") && !/原理/.test(name || "")) return "pe";
    if (detectGenedArea(classifyToken, name) || /通|G\.E\./i.test(catToken || "")) return "gened";
    if (/必|Req/i.test(catToken || "")) return "req";
    if (/選|Elec/i.test(catToken || "")) return "elec";
    return "other";
  }

  function evaluatePassToken(scoreTok, gpaTok) {
    const s = String(scoreTok || "").trim();
    const g = String(gpaTok || "").trim().toUpperCase();
    // Explicit fail / withdraw markers
    if (/停修|撤選|不通過|未過|未通過|缺考|作弊|退選/.test(s)) return false;
    if (/^(F|X|W|WF|FAIL|NP)$/i.test(g) || /^(F|X|W)$/i.test(s)) return false;
    // Explicit pass markers
    if (/通過|抵免|合格|P$/i.test(s)) return true;
    // Numeric score check (>= 60 passes in Taiwan undergrad)
    if (/^\d{1,3}(?:\.\d+)?$/.test(s)) {
      const n = Number(s);
      if (n >= 0 && n <= 100) return n >= 60;
    }
    // Letter GPA fallback
    if (/^[A-C][+-]?$/.test(g)) return true;
    if (/^D$/.test(g)) return true;
    // Unknown score format (e.g. plain course list without score) -> assume passed
    return null;
  }

  function summarizeItems(items) {
    let totalCredits = 0;
    let reqCredits = 0;
    let elecCredits = 0;
    let genedCredits = 0;
    let peCredits = 0;
    for (const it of items) {
      const cr = Number(it.credits) || 0;
      if (it.cat === "pe") {
        peCredits += cr;
        continue; // PE tracked separately from 128 academic credits
      }
      totalCredits += cr;
      if (it.cat === "req") reqCredits += cr;
      else if (it.cat === "gened") genedCredits += cr;
      else elecCredits += cr;
    }
    return { totalCredits, reqCredits, elecCredits, genedCredits, peCredits };
  }

  /* Detect & parse a single NCHU 9-col history row:
   * [0] code (4 digits) | [1] cat (必/選/體/通) | [2] name | [3] classify | [4] dept | [5] credits | [6] score | [7] gpa | [8] emi
   */
  function tryParseNchuHistoryRow(cols) {
    if (!cols || cols.length < 5) return null;
    // Check if col 0 is a 4-digit course code
    if (!/^\d{4}$/.test(cols[0])) return null;
    const catTok = cols[1] || "";
    if (!/^(必|選|體|通|Req|Elec|P\.E\.|G\.E\.)/i.test(catTok)) return null;
    const rawName = cols[2] || "";
    const name = cleanCourseTitle(rawName);
    if (!looksLikeCourseName(name)) return null;

    // Locate credits + score near the end (handles merged/missing classify or dept columns)
    const classify = cols[3] || "";
    let credits = 0;
    let scoreTok = "";
    let gpaTok = "";
    // Prefer exact 9-col layout positions first
    if (cols.length >= 7 && /^\d+(?:\.\d+)?$/.test(cols[5]) && Number(cols[5]) <= 12) {
      credits = Number(cols[5]);
      scoreTok = cols[6] || "";
      gpaTok = cols[7] || "";
    } else {
      // Scan from index 3..end for credit integer followed by score/pass token
      for (let i = 3; i < cols.length; i++) {
        if (/^\d+(?:\.5)?$/.test(cols[i]) && Number(cols[i]) <= 12) {
          credits = Number(cols[i]);
          scoreTok = cols[i + 1] || "";
          gpaTok = cols[i + 2] || "";
          break;
        }
      }
    }

    const passEval = evaluatePassToken(scoreTok, gpaTok);
    return {
      name,
      cat: mapCategory(catTok, classify, name),
      geArea: detectGenedArea(classify, name),
      credits,
      passed: passEval !== false,
      hasScore: passEval !== null,
    };
  }

  /* Also handle flat single-line PDF text where a row looks like:
   * "1501 必 企業倫理 Business Ethics - 創經學程 2 86 A N"
   */
  function tryParseFlatHistoryLine(line) {
    const m = line.match(
      /^(\d{4})\s+(必|選|體|通)(?:\s+(?:Req|Elec|P\.E\.|G\.E\.))?\s+(.+?)\s+(\d+(?:\.\d+)?)\s+(\d{1,3}(?:\.\d+)?|通過|不通過|停修|撤選|抵免|W|F|X)(?:\s+([A-FXW][+-]?))?(?:\s+[YN])?$/i
    );
    if (!m) return null;
    const catTok = m[2];
    let middle = m[3].trim();
    const credits = Number(m[4]);
    const scoreTok = m[5];
    const gpaTok = m[6] || "";
    if (credits > 12) return null;
    middle = middle
      .replace(/\s+(?:—|–|-)\s+\S+.*$/, "")
      .replace(/\s+(?:體育|人文|社會|自然|統合|核心素養|資訊素養|校際選課)\b.*$/, "")
      .replace(/\s+(?:夜?[\u4e00-\u9fff]{2,12}(?:學系|學程|中心|系所|系別|學院))\b.*$/, "")
      .trim();
    const name = cleanCourseTitle(middle);
    if (!looksLikeCourseName(name)) return null;
    const passEval = evaluatePassToken(scoreTok, gpaTok);
    return {
      name,
      cat: mapCategory(catTok, m[3], name),
      geArea: detectGenedArea(m[3], name),
      credits,
      passed: passEval !== false,
      hasScore: passEval !== null,
    };
  }

  function parseTakenText(raw, catalogCourses) {
    const text = String(raw || "").normalize("NFKC").trim();
    if (!text) {
      return { passed: [], failedCount: 0, totals: summarizeItems([]), format: "empty" };
    }
    const looksLikeNchuTranscript = /TRANSCRIPT OF ACADEMIC RECORD|學年度\s*第\s*[12]\s*學期|cportal\.nchu\.edu\.tw/i.test(text);

    // JSON input support (our backup format or plain array)
    if (text.startsWith("[") || text.startsWith("{")) {
      try {
        const parsed = JSON.parse(text);
        const itemsSrc =
          parsed && parsed.takenMeta && Array.isArray(parsed.takenMeta.courseItems)
            ? parsed.takenMeta.courseItems
            : Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed.takenCourses)
            ? parsed.takenCourses
            : Array.isArray(parsed.names)
            ? parsed.names
            : [];
        const passed = [];
        const seen = new Set();
        for (const it of itemsSrc) {
          const name = cleanCourseTitle(typeof it === "string" ? it : it && it.name);
          const norm = normalizeTitle(name);
          if (looksLikeCourseName(name) && !seen.has(norm)) {
            seen.add(norm);
            passed.push({
              name,
              cat: typeof it === "object" && it.cat ? it.cat : "other",
              credits: typeof it === "object" ? Number(it.credits) || 0 : 0,
            });
          }
        }
        return { passed, failedCount: 0, totals: summarizeItems(passed), format: "json" };
      } catch {
        // Fall through to text parser
      }
    }

    const catalogMap = new Map();
    if (Array.isArray(catalogCourses)) {
      for (const c of catalogCourses) {
        if (c && c.name) catalogMap.set(normalizeTitle(c.name), c);
      }
    }

    const lines = text.split(/\r?\n/);
    const passed = [];
    const seenIdx = new Map();
    let failedCount = 0;
    let historyHits = 0;

    function recordPassed(name, cat, credits, allowSumSameTitle, geArea) {
      const norm = normalizeTitle(name);
      if (!seenIdx.has(norm)) {
        seenIdx.set(norm, passed.length);
        passed.push({ name, cat, credits, geArea: geArea || "" });
      } else if (allowSumSameTitle && credits > 0) {
        passed[seenIdx.get(norm)].credits += credits;
        if (geArea && !passed[seenIdx.get(norm)].geArea) {
          passed[seenIdx.get(norm)].geArea = geArea;
        }
      }
    }

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li].trim();
      if (!line) continue;

      // 1) Try exact TSV/CSV NCHU 9-col row
      const isTsv = line.includes("\t");
      const isCsv = !isTsv && line.includes(",") && line.split(",").length >= 3;
      const cols = isTsv
        ? line.split("\t").map((x) => x.trim())
        : isCsv
        ? line.split(",").map((x) => x.trim().replace(/^"|"$/g, ""))
        : null;

      if (cols && cols.length >= 5) {
        const hHit = tryParseNchuHistoryRow(cols);
        if (hHit) {
          historyHits += 1;
          if (!hHit.passed) {
            failedCount += 1;
            continue;
          }
          recordPassed(hHit.name, hHit.cat, hHit.credits, true, hHit.geArea);
          continue;
        }
      }

      // 2) Try flat single-line history row (PDF text or space-joined copy)
      const flatHit = tryParseFlatHistoryLine(line);
      if (flatHit) {
        historyHits += 1;
        if (!flatHit.passed) {
          failedCount += 1;
          continue;
        }
        recordPassed(flatHit.name, flatHit.cat, flatHit.credits, true, flatHit.geArea);
        continue;
      }

      // 3) Fallback only if no 9-col history rows were matched AND input is not a raw multi-line portal dump
      if (historyHits === 0 && !looksLikeNchuTranscript) {
        if (cols && cols.length >= 2) {
          if (cols.some((x) => /^(序號|總計|合計|選課號碼)$/.test(x))) continue;
          let picked = "";
          for (const cell of cols) {
            const norm = normalizeTitle(cell);
            if (norm && catalogMap.has(norm)) {
              picked = cleanCourseTitle(cell);
              break;
            }
          }
          if (!picked) {
            for (const cell of cols) {
              if (/學系$|學院$|學程$|研究所$|中心$|班$|大學$/.test(cell)) continue;
              if (looksLikeCourseName(cell)) {
                picked = cleanCourseTitle(cell);
                break;
              }
            }
          }
          if (picked) {
            const catItem = catalogMap.get(normalizeTitle(picked));
            recordPassed(picked, "other", catItem ? Number(catItem.credits) || 0 : 0, false);
          }
        } else {
          const cleaned = cleanCourseTitle(line.replace(/^\s*(?:\d+[.、)\]]|[-*•·])\s*/, ""));
          if (looksLikeCourseName(cleaned)) {
            const catItem = catalogMap.get(normalizeTitle(cleaned));
            recordPassed(cleaned, "other", catItem ? Number(catItem.credits) || 0 : 0, false);
          }
        }
      }
    }

    // If multi-line copy caused history rows to be mixed after plain headers, clean any stray non-history items
    const format = historyHits > 0 ? "nchu-history" : "lines";
    return {
      passed,
      failedCount,
      totals: summarizeItems(passed),
      format,
    };
  }

  /* Lazily load pinned pdf.js (with verified SRI) strictly when user picks a .pdf file */
  let pdfJsPromise = null;
  function loadPdfJs() {
    if (global.pdfjsLib) return Promise.resolve(global.pdfjsLib);
    if (pdfJsPromise) return pdfJsPromise;
    pdfJsPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = PDFJS_URL;
      s.integrity = PDFJS_SRI;
      s.crossOrigin = "anonymous";
      s.onload = () => {
        if (!global.pdfjsLib) {
          reject(new Error("pdf.js 載入異常"));
          return;
        }
        global.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
        resolve(global.pdfjsLib);
      };
      s.onerror = () => {
        pdfJsPromise = null;
        reject(new Error("無法載入本機 PDF 解析元件（請確認網路連線，或改用複製貼上文字）"));
      };
      document.head.appendChild(s);
    });
    return pdfJsPromise;
  }

  /* Geometry-aware table extraction strictly in browser memory (never uploads file).
   * Anchors on the 9-column header ("科目名稱" row) and leftmost 4-digit course codes so
   * multi-line wrapped Chinese titles & English subtitles reassemble cleanly with zero header noise.
   */
  async function extractPdfTextLines(file) {
    const pdfjsLib = await loadPdfJs();
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const tsvRows = [];
    const fallbackLines = [];
    let colBounds = null;

    const joinCol = (arr) =>
      arr
        .slice()
        .sort((a, b) => Math.round(b.y / 3) - Math.round(a.y / 3) || a.x - b.x)
        .map((t) => t.s)
        .join(" ")
        .trim();

    const joinNameCol = (arr) => {
      const sorted = arr
        .slice()
        .sort((a, b) => Math.round(b.y / 3) - Math.round(a.y / 3) || a.x - b.x);
      const cjkParts = sorted.filter((t) => /[\u4e00-\u9fff]/.test(t.s)).map((t) => t.s);
      if (!cjkParts.length) return joinCol(arr);
      let title = "";
      for (let part of cjkParts) {
        part = part.replace(/\s*[A-Za-z][A-Za-z0-9\s,&'\-:()./]*$/, "").trim();
        if (!part) continue;
        if (title && /[\u4e00-\u9fff()（）]$/.test(title) && /^[\u4e00-\u9fff()（）]/.test(part)) {
          title += part;
        } else {
          title = `${title} ${part}`.trim();
        }
      }
      return title;
    };

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const items = [];
      for (const item of tc.items) {
        const s = String(item.str || "").normalize("NFKC").trim();
        if (!s) continue;
        items.push({ x: item.transform[4], y: item.transform[5], s });
      }
      if (!items.length) continue;

      // Also collect simple Y-grouped fallback lines in case PDF is a non-NCHU format
      const yMap = new Map();
      for (const it of items) {
        const yk = Math.round(it.y / 4) * 4;
        if (!yMap.has(yk)) yMap.set(yk, []);
        yMap.get(yk).push(it);
      }
      Array.from(yMap.keys())
        .sort((a, b) => b - a)
        .forEach((yk) => {
          const segs = yMap.get(yk).sort((a, b) => a.x - b.x);
          fallbackLines.push(segs.map((x) => x.s).join("\t"));
        });

      // Detect NCHU 9-column header anchored strictly around "科目名稱" Y coordinate
      const nameHdr = items.find((it) => it.s === "科目名稱");
      if (nameHdr) {
        const hy = nameHdr.y;
        const hItems = items.filter((it) => Math.abs(it.y - hy) <= 28);
        const hm = {};
        const setMin = (k, x) => {
          hm[k] = hm[k] === undefined ? x : Math.min(hm[k], x);
        };
        for (const it of hItems) {
          if (it.s === "選課" || it.s === "號碼") setMin("code", it.x);
          else if (it.s === "課程別" || it.s === "Category") setMin("cat", it.x);
          else if (it.s === "科目名稱") setMin("name", it.x);
          else if (it.s === "課程分類" || it.s === "Classify") setMin("classify", it.x);
          else if (it.s === "開課系所" || it.s === "Offered") setMin("dept", it.x);
          else if (it.s === "學分" || it.s === "Credits") setMin("credits", it.x);
          else if (it.s === "Score" || /成/.test(it.s)) setMin("score", it.x);
          else if (it.s === "等" || it.s === "GPA") setMin("gpa", it.x);
          else if (it.s === "EMI") setMin("emi", it.x);
        }
        if (Object.keys(hm).length >= 7) {
          colBounds = Object.entries(hm).sort((a, b) => a[1] - b[1]);
        }
      }

      if (!colBounds) continue;
      const xs = Object.fromEntries(colBounds);
      const catBoundary = ((xs.code || 30) + (xs.cat || 80)) / 2;
      const anchors = items
        .filter((it) => it.x < catBoundary && /^\d{4}$/.test(it.s))
        .sort((a, b) => b.y - a.y);
      const stoppers = items
        .filter((it) => /學年度\s*第|學期總分|修習學分|實得學分|第\d+頁|https?:\/\/|科目名稱/.test(it.s))
        .map((it) => it.y);

      const cutoffs = [];
      for (let i = 0; i < colBounds.length - 1; i++) {
        cutoffs.push([colBounds[i][0], (colBounds[i][1] + colBounds[i + 1][1]) / 2]);
      }
      cutoffs.push([colBounds[colBounds.length - 1][0], 99999]);

      for (let idx = 0; idx < anchors.length; idx++) {
        const ay = anchors[idx].y;
        const code = anchors[idx].s;
        let yTop = idx > 0 ? (anchors[idx - 1].y + ay) / 2 : ay + 45;
        let yBot = idx + 1 < anchors.length ? (ay + anchors[idx + 1].y) / 2 : ay - 45;
        for (const sy of stoppers) {
          if (ay < sy && sy < yTop) yTop = sy - 2;
          if (yBot < sy && sy < ay) yBot = sy + 2;
        }
        yTop = Math.min(yTop, ay + 42);
        yBot = Math.max(yBot, ay - 42);

        const cols = {};
        for (const [cname] of colBounds) cols[cname] = [];
        for (const it of items) {
          if (it.y < yBot || it.y > yTop) continue;
          for (const [cname, rightX] of cutoffs) {
            if (it.x < rightX) {
              cols[cname].push(it);
              break;
            }
          }
        }
        const row = [
          code,
          joinCol(cols.cat || []),
          joinNameCol(cols.name || []),
          joinCol(cols.classify || []),
          joinCol(cols.dept || []),
          joinCol(cols.credits || []),
          joinCol(cols.score || []),
          joinCol(cols.gpa || []),
          joinCol(cols.emi || []),
        ];
        tsvRows.push(row.join("\t"));
      }
    }

    return (tsvRows.length > 0 ? tsvRows : fallbackLines).join("\n").trim();
  }

  global.TakenCourseParser = {
    normalizeTitle,
    detectGenedArea,
    summarizeItems,
    parseTakenText,
    extractPdfTextLines,
  };
})(window);
