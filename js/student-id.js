/* NCHU 7-digit student-ID prefix parser (local-only, never stores raw ID)
 * Ported from KalmanGoose/niche-pickleballV5/js/config.js and mapped to NCHU course-system codes.
 */
(function (global) {
  "use strict";

  const DEPT_LIST = [
    { code: "10F", name: "台灣人文創新學士學位學程", college: "文學院", sid: ["U10F"], courseCodes: ["U10F"] },
    { code: "11", name: "中國文學系", college: "文學院", sid: ["U11"], courseCodes: ["U11"] },
    { code: "12", name: "外國語文學系", college: "文學院", sid: ["U12"], courseCodes: ["U12"] },
    { code: "13", name: "歷史學系", college: "文學院", sid: ["U13"], courseCodes: ["U13"] },
    { code: "21", name: "財務金融學系", college: "管理學院", sid: ["U21"], courseCodes: ["U21"] },
    { code: "23", name: "企業管理學系", college: "管理學院", sid: ["U23"], courseCodes: ["U23"] },
    { code: "28", name: "會計學系", college: "管理學院", sid: ["U28"], courseCodes: ["U28"] },
    { code: "29", name: "資訊管理學系", college: "管理學院", sid: ["U29"], courseCodes: ["U29"] },
    { code: "44", name: "行銷學系", college: "管理學院", sid: ["U44"], courseCodes: ["U44"] },
    { code: "24", name: "法律學系", college: "法政學院", sid: ["U24"], courseCodes: ["U24"] },
    { code: "30F", name: "景觀與遊憩學士學位學程", college: "農資學院", sid: ["U30F"], courseCodes: ["U30F"] },
    { code: "30G", name: "生物科技學士學位學程", college: "農資學院", sid: ["U30G"], courseCodes: ["U30G"] },
    { code: "30H", name: "國際農企業學士學位學程", college: "農資學院", sid: ["U30H"], courseCodes: ["U30H"] },
    { code: "31", name: "農藝學系", college: "農資學院", sid: ["U31"], courseCodes: ["U31"] },
    { code: "32", name: "園藝學系", college: "農資學院", sid: ["U32"], courseCodes: ["U32"] },
    { code: "33", name: "森林學系", college: "農資學院", sid: ["U33"], courseCodes: ["U33A", "U33B"], splitLabels: { U33A: "林學組", U33B: "木材組" } },
    { code: "34", name: "應用經濟學系", college: "農資學院", sid: ["U34"], courseCodes: ["U34"] },
    { code: "35", name: "植物病理學系", college: "農資學院", sid: ["U35"], courseCodes: ["U35"] },
    { code: "36", name: "昆蟲學系", college: "農資學院", sid: ["U36"], courseCodes: ["U36"] },
    { code: "37", name: "動物科學系", college: "農資學院", sid: ["U37"], courseCodes: ["U37"] },
    { code: "39", name: "土壤環境科學系", college: "農資學院", sid: ["U39"], courseCodes: ["U39"] },
    { code: "40", name: "生物產業機電工程學系", college: "農資學院", sid: ["U40"], courseCodes: ["U40"] },
    { code: "42", name: "水土保持學系", college: "農資學院", sid: ["U42"], courseCodes: ["U42"] },
    { code: "43", name: "食品暨應用生物科技學系", college: "農資學院", sid: ["U43"], courseCodes: ["U43"] },
    { code: "38", name: "獸醫學系", college: "農資學院", sid: ["U38"], courseCodes: ["U38A", "U38B"], splitLabels: { U38A: "A班", U38B: "B班" } },
    { code: "51", name: "化學系", college: "理學院", sid: ["U51"], courseCodes: ["U51"] },
    { code: "53", name: "應用數學系", college: "理學院", sid: ["U53", "U53F", "U53G"], courseCodes: ["U53F", "U53G"], splitLabels: { U53F: "應數組", U53G: "數據組" } },
    { code: "54", name: "物理學系", college: "理學院", sid: ["U54"], courseCodes: ["U54A", "U54B"], splitLabels: { U54A: "一般組", U54B: "光電組" } },
    { code: "52", name: "生命科學系", college: "生命科學院", sid: ["U52"], courseCodes: ["U52"] },
    { code: "56", name: "資訊工程學系", college: "電資學院", sid: ["U56"], courseCodes: ["U56"] },
    { code: "64", name: "電機工程學系", college: "電資學院", sid: ["U64"], courseCodes: ["U64A", "U64B"], splitLabels: { U64A: "A班", U64B: "B班" } },
    { code: "64F", name: "電機資訊學院學士班", college: "電資學院", sid: ["U64F"], courseCodes: ["U64F"] },
    { code: "60G", name: "智慧創意工程學士學位學程", college: "工學院", sid: ["U60G"], courseCodes: ["U60G"] },
    { code: "61", name: "機械工程學系", college: "工學院", sid: ["U61"], courseCodes: ["U61A", "U61B"], splitLabels: { U61A: "A班", U61B: "B班" } },
    { code: "62", name: "土木工程學系", college: "工學院", sid: ["U62"], courseCodes: ["U62A", "U62B"], splitLabels: { U62A: "A班", U62B: "B班" } },
    { code: "63", name: "環境工程學系", college: "工學院", sid: ["U63"], courseCodes: ["U63"] },
    { code: "65", name: "化學工程學系", college: "工學院", sid: ["U65"], courseCodes: ["U65"] },
    { code: "66", name: "材料科學與工程學系", college: "工學院", sid: ["U66"], courseCodes: ["U66"] },
    { code: "86", name: "學士後醫學系", college: "醫學院", sid: ["U86"], courseCodes: ["U86"] },
    { code: "N01G", name: "創新產業經營學程（進修）", college: "進修部", sid: [], courseCodes: ["N01G"] },
  ];

  // Only index pure 3-digit department fields; 4-char degree program codes are excluded to prevent false hits.
  const SID_MAP = (() => {
    const m = {};
    DEPT_LIST.forEach((d) =>
      d.sid.forEach((s) => {
        const f = s.replace(/^U/, "0");
        if (f.length === 3 && /^\d{3}$/.test(f)) m[f] = d;
      })
    );
    return m;
  })();

  const EDU_MAP = {
    4: "學士班",
    3: "進修學士班",
  };

  function rocYear() {
    const d = new Date();
    const r = d.getFullYear() - 1911;
    // Academic year rolls over in August (month index >= 7)
    return d.getMonth() >= 7 ? r : r - 1;
  }

  function gradeNumberOf(entryYear) {
    const n = rocYear() - entryYear + 1;
    if (n <= 0) return 1;
    return n <= 4 ? n : 4;
  }

  function gradeLabelOf(entryYear) {
    const n = rocYear() - entryYear + 1;
    if (n <= 0) return "大一";
    return n <= 4 ? ["大一", "大二", "大三", "大四"][n - 1] : "延修／高年級";
  }

  function parseStudentId(raw) {
    const s = String(raw || "").trim().replace(/\s+/g, "");
    if (!/^\d{7}$/.test(s)) {
      return { ok: false, reason: "format", msg: "請輸入 7 位純數字" };
    }
    const eduCode = s.slice(0, 1);
    const edu = EDU_MAP[eduCode] || "";
    const entryYear = parseInt(s.slice(1, 4), 10);
    if (!(entryYear >= 90 && entryYear <= rocYear() + 1)) {
      return { ok: false, reason: "year", msg: "入學學年範圍不合理" };
    }
    const deptField = s.slice(4, 7);
    const gradeNum = gradeNumberOf(entryYear);
    const gradeLabel = gradeLabelOf(entryYear);

    if (eduCode === "3") {
      return {
        ok: true,
        isExtension: true,
        eduCode,
        edu,
        entryYear,
        deptField,
        dept: null,
        gradeNum,
        gradeLabel,
        matched: false,
      };
    }

    const hit = SID_MAP[deptField] || null;
    return {
      ok: true,
      isExtension: false,
      eduCode,
      edu,
      entryYear,
      deptField,
      dept: hit,
      gradeNum,
      gradeLabel,
      matched: Boolean(hit && eduCode === "4"),
    };
  }

  global.NCHUStudentId = {
    DEPT_LIST,
    SID_MAP,
    EDU_MAP,
    rocYear,
    gradeNumberOf,
    gradeLabelOf,
    parseStudentId,
  };
})(window);
