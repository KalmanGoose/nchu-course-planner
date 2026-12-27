/* Pure local-only parser for user-imported taken course titles.
 * Immediately discards grades, semesters, credits, IDs, and metadata — retains ONLY course names.
 */
(function (global) {
  "use strict";

  const HEADER_STOPWORDS = new Set([
    "課程名稱", "科目名稱", "課名", "選課號碼", "選課代碼", "學期", "序號",
    "開課系所", "選課系所", "開課單位", "必選修別", "必選別", "學群",
    "課程分類", "畢業學分", "學分", "學分數", "承認別", "畢審類別",
    "評分", "備註", "狀態", "通過", "必修", "選修", "通識", "校際選課",
    "本系-必修", "本系-選修", "外系-選修", "合計", "總計", "回上頁", "查詢結果",
    "列印", "匯出", "說明", "全", "半", "中文", "英文", "日文",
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

  function looksLikeCourseName(tok) {
    const s = String(tok || "").trim();
    if (!s || s.length < 2 || s.length > 48) return false;
    if (HEADER_STOPWORDS.has(s)) return false;
    // Skip pure numbers, floats, codes, dates, percentages
    if (/^[\d.\-/:%\s]+$/.test(s)) return false;
    if (/^[A-Za-z0-9]{1,8}$/.test(s)) return false;
    if (/^(本系|外系|跨領域|體育|通識|國文|英文)[-－—]/.test(s)) return false;
    if (/^(查詢|請選|目前|總共|共\s*\d+|第\s*\d+)/.test(s)) return false;
    if (/^\d{3,4}[-]?[12]$/.test(s)) return false;
    if (/^(必修|選修|半|全|必|選|是|否|Y|N)$/i.test(s)) return false;
    if (/^(人文|社會|自然|統合|核心素養|校際選課|資訊素養)$/.test(s)) return false;
    // Must contain at least 2 CJK chars or 4 ASCII letters
    const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
    const eng = (s.match(/[A-Za-z]/g) || []).length;
    return cjk >= 2 || eng >= 4;
  }

  function cleanCourseTitle(tok) {
    return String(tok || "")
      .trim()
      .replace(/^["'「『（]+|["'」』]+$/g, "")
      .replace(/\s+/g, " ")
      .replace(/[（]/g, "（")
      .replace(/[）]/g, "）")
      .trim();
  }

  /**
   * Parse pasted text (plain lines, CSV, or copied TSV rows from NCHU academic portal tables).
   * If `catalogCourses` is supplied, rows with multiple columns are matched against catalog names first
   * to avoid accidentally picking department names or notes.
   */
  function parseTakenText(raw, catalogCourses) {
    const text = String(raw || "").trim();
    if (!text) return [];

    // JSON input support (arrays, { names }, { takenCourses })
    if (text.startsWith("[") || text.startsWith("{")) {
      try {
        const parsed = JSON.parse(text);
        const arr = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.takenCourses)
          ? parsed.takenCourses
          : Array.isArray(parsed.names)
          ? parsed.names
          : [];
        const out = [];
        const seen = new Set();
        arr.forEach((item) => {
          const val = typeof item === "string" ? item : item && item.name ? item.name : "";
          const c = cleanCourseTitle(val);
          const norm = normalizeTitle(c);
          if (looksLikeCourseName(c) && !seen.has(norm)) {
            seen.add(norm);
            out.push(c);
          }
        });
        return out;
      } catch {
        // Fall through to plain text parsing
      }
    }

    // Build optional catalog normalized title lookup
    const catalogMap = new Map();
    if (Array.isArray(catalogCourses)) {
      catalogCourses.forEach((c) => {
        if (c && c.name) catalogMap.set(normalizeTitle(c.name), c.name);
      });
    }

    const lines = text.split(/\r?\n/);
    const result = [];
    const seen = new Set();
    let titleColIdx = -1;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      // Detect tab-separated or comma-separated multi-column table
      const isTsv = line.includes("\t");
      const isCsv = !isTsv && line.includes(",") && line.split(",").length >= 3;
      const cols = isTsv
        ? line.split("\t").map((x) => x.trim())
        : isCsv
        ? line.split(",").map((x) => x.trim().replace(/^"|"$/g, ""))
        : null;

      if (cols && cols.length >= 2) {
        // Check header row to lock onto the exact course-name column
        const hIdx = cols.findIndex((x) => /^(課程名稱|科目名稱|課名|Course Title|Course Name)$/i.test(x));
        if (hIdx >= 0) {
          titleColIdx = hIdx;
          continue;
        }
        // Skip obvious summary/header lines
        if (cols.some((x) => /^(序號|總計|合計)$/.test(x))) continue;

        let picked = "";
        if (titleColIdx >= 0 && cols[titleColIdx] && looksLikeCourseName(cols[titleColIdx])) {
          picked = cleanCourseTitle(cols[titleColIdx]);
        } else {
          // 1st priority: cell matching a known NCHU/NTCU catalog title
          for (const cell of cols) {
            const norm = normalizeTitle(cell);
            if (norm && catalogMap.has(norm)) {
              picked = cleanCourseTitle(cell);
              break;
            }
          }
          // 2nd priority: pick first plausible non-dept course name column (skip trailing dept/note cols)
          if (!picked) {
            for (const cell of cols) {
              if (/學系$|學院$|學程$|研究所$|中心$|班$|大學$/.test(cell)) continue;
              if (looksLikeCourseName(cell)) {
                picked = cleanCourseTitle(cell);
                break;
              }
            }
          }
        }
        if (picked) {
          const norm = normalizeTitle(picked);
          if (!seen.has(norm)) {
            seen.add(norm);
            result.push(picked);
          }
        }
        continue;
      }

      // Single-line plain text (could still be space-separated row from PDF/HTML copy)
      const spaceTokens = line.split(/\s{2,}/).map((x) => x.trim()).filter(Boolean);
      if (spaceTokens.length >= 2) {
        let picked = "";
        for (const tok of spaceTokens) {
          if (catalogMap.has(normalizeTitle(tok))) {
            picked = cleanCourseTitle(tok);
            break;
          }
        }
        if (!picked) {
          for (const tok of spaceTokens) {
            if (/學系$|學院$|學程$|研究所$|中心$/.test(tok)) continue;
            if (looksLikeCourseName(tok)) {
              picked = cleanCourseTitle(tok);
              break;
            }
          }
        }
        if (picked && !seen.has(normalizeTitle(picked))) {
          seen.add(normalizeTitle(picked));
          result.push(picked);
        }
        continue;
      }

      // Plain single course title per line (strip optional leading numbering/bullet)
      const cleaned = cleanCourseTitle(line.replace(/^\s*(?:\d+[.、)\]]|[-*•·])\s*/, ""));
      if (looksLikeCourseName(cleaned)) {
        const norm = normalizeTitle(cleaned);
        if (!seen.has(norm)) {
          seen.add(norm);
          result.push(cleaned);
        }
      }
    }

    return result;
  }

  global.TakenCourseParser = {
    normalizeTitle,
    parseTakenText,
  };
})(window);
