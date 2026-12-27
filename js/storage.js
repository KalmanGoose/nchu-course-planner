/* Local-only storage helpers (never sends any data to a server, never stores raw student IDs) */
(function (global) {
  "use strict";

  const STORAGE_KEY = "nchu_course_planner_1152_v1";

  function defaultState() {
    return {
      version: 1,
      selectedIds: [],
      profile: {
        deptCode: "", // Course-system dept code, e.g. U23, U56, U64A, N01G
        grade: 0, // 0 = unspecified, 1..4
        entryYear: 0, // Derived ROC entry year only (no raw ID saved)
      },
      takenCourses: [], // Plain course titles imported locally by the user
      checkedRequired: {},
      courseNotes: {}, // courseId -> { sweet: "", workload: "", note: "" }
      manualCredits: {
        genEd: "",
        deptElective: "",
        external: "",
        pe: "",
      },
      theme: "auto", // auto | light | dark
      palette: "studio", // studio | graphite | pine | ink
      lang: "zh", // zh | en
      algorithm: "beam", // beam | csp | greedy
      viewMode: "week", // week (default) | day
      activeDay: 1,
    };
  }

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      return {
        ...base,
        ...parsed,
        selectedIds: Array.isArray(parsed.selectedIds) ? parsed.selectedIds : [],
        takenCourses: Array.isArray(parsed.takenCourses)
          ? parsed.takenCourses.filter((x) => typeof x === "string" && x.trim())
          : [],
        profile: {
          ...base.profile,
          ...(parsed.profile && typeof parsed.profile === "object" ? parsed.profile : {}),
        },
        checkedRequired:
          parsed.checkedRequired && typeof parsed.checkedRequired === "object"
            ? parsed.checkedRequired
            : {},
        courseNotes:
          parsed.courseNotes && typeof parsed.courseNotes === "object"
            ? parsed.courseNotes
            : {},
        manualCredits: {
          ...base.manualCredits,
          ...(parsed.manualCredits || {}),
        },
      };
    } catch {
      return defaultState();
    }
  }

  function saveState(state) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  function exportJson(state) {
    const payload = {
      app: "nchu-course-planner",
      semester: "115-2",
      exportedAt: new Date().toISOString(),
      profile: state.profile,
      selectedIds: state.selectedIds,
      takenCourses: state.takenCourses,
      checkedRequired: state.checkedRequired,
      courseNotes: state.courseNotes,
      manualCredits: state.manualCredits,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "nchu-timetable-115-2-backup.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function parseImportJson(text, validCourseIds) {
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.selectedIds)) {
      throw new Error("檔案格式不符：找不到 selectedIds 陣列。");
    }
    const filteredIds = parsed.selectedIds.filter((id) => validCourseIds.has(id));
    return {
      selectedIds: Array.from(new Set(filteredIds)),
      droppedCount: parsed.selectedIds.length - filteredIds.length,
      profile:
        parsed.profile && typeof parsed.profile === "object" ? parsed.profile : null,
      takenCourses: Array.isArray(parsed.takenCourses)
        ? parsed.takenCourses.filter((x) => typeof x === "string" && x.trim())
        : null,
      checkedRequired:
        parsed.checkedRequired && typeof parsed.checkedRequired === "object"
          ? parsed.checkedRequired
          : {},
      courseNotes:
        parsed.courseNotes && typeof parsed.courseNotes === "object"
          ? parsed.courseNotes
          : null,
      manualCredits:
        parsed.manualCredits && typeof parsed.manualCredits === "object"
          ? parsed.manualCredits
          : null,
    };
  }

  global.TimetableStorage = {
    defaultState,
    loadState,
    saveState,
    exportJson,
    parseImportJson,
  };
})(window);
