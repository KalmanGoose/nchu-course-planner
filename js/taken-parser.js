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
      .replace(/（/g, "(")
      .replace(/）/g, ")")
      .trim()
      .replace(/\s+[A-Za-z0-9]$/, "")
      .replace(/\s+/g, "")
      .toLowerCase();
  }

  function cleanCourseTitle(tok) {
    let s = String(tok || "").trim();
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

  function mapCategory(catToken, classifyToken, name) {
    const ct = `${catToken || ""} ${classifyToken || ""}`;
    if (/體|P\.E\.|Physical Education/i.test(ct)) return "pe";
    if (/通|人文|社會|自然|統合|核心素養|資訊素養|敘事表達|G\.E\./i.test(ct)) return "gened";
    if (/^體育/.test(name || "") && !/原理/.test(name || "")) return "pe";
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
    // Strip trailing dept & classify tokens from `middle`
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
      credits,
      passed: passEval !== false,
      hasScore: passEval !== null,
    };
  }

  function parseTakenText(raw, catalogCourses) {
    const text = String(raw || "").trim();
    if (!text) {
      return { passed: [], failedCount: 0, totals: summarizeItems([]), format: "empty" };
    }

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
    const seen = new Set();
    let failedCount = 0;
    let historyHits = 0;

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
          const norm = normalizeTitle(hHit.name);
          if (!seen.has(norm)) {
            seen.add(norm);
            passed.push({ name: hHit.name, cat: hHit.cat, credits: hHit.credits });
          }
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
        const norm = normalizeTitle(flatHit.name);
        if (!seen.has(norm)) {
          seen.add(norm);
          passed.push({ name: flatHit.name, cat: flatHit.cat, credits: flatHit.credits });
        }
        continue;
      }

      // 3) Fallback only if no 9-col history rows were matched (e.g. plain course list or graduation-check table)
      if (historyHits === 0) {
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
          if (picked && !seen.has(normalizeTitle(picked))) {
            seen.add(normalizeTitle(picked));
            const catItem = catalogMap.get(normalizeTitle(picked));
            passed.push({ name: picked, cat: "other", credits: catItem ? Number(catItem.credits) || 0 : 0 });
          }
        } else {
          const cleaned = cleanCourseTitle(line.replace(/^\s*(?:\d+[.、)\]]|[-*•·])\s*/, ""));
          if (looksLikeCourseName(cleaned) && !seen.has(normalizeTitle(cleaned))) {
            seen.add(normalizeTitle(cleaned));
            const catItem = catalogMap.get(normalizeTitle(cleaned));
            passed.push({ name: cleaned, cat: "other", credits: catItem ? Number(catItem.credits) || 0 : 0 });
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

  /* Extract text lines grouped by Y coordinate strictly in browser memory (never uploads file) */
  async function extractPdfTextLines(file) {
    const pdfjsLib = await loadPdfJs();
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const allLines = [];

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const rows = new Map();
      for (const item of tc.items) {
        if (!item.str || !item.str.trim()) continue;
        const y = Math.round(item.transform[5] / 4) * 4;
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y).push({ x: item.transform[4], str: item.str.trim() });
      }
      const ys = Array.from(rows.keys()).sort((a, b) => b - a);
      for (const y of ys) {
        const segs = rows.get(y).sort((a, b) => a.x - b.x);
        allLines.push(segs.map((s) => s.str).join("\t"));
      }
    }
    return allLines.join("\n").trim();
  }

  global.TakenCourseParser = {
    normalizeTitle,
    summarizeItems,
    parseTakenText,
    extractPdfTextLines,
  };
})(window);
