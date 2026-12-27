/* Local-only storage helpers (never sends any data to a server, never stores raw student IDs or grades) */
(function (global) {
  "use strict";

  const STORAGE_KEY = "nchu_course_planner_1152_v1";

  function defaultState() {
    return {
      version: 2,
      selectedIds: [],
      profile: {
        deptCode: "",
        grade: 0,
        entryYear: 0,
      },
      takenCourses: [], // Plain course titles only
      takenMeta: {
        totalCredits: 0,
        reqCredits: 0,
        elecCredits: 0,
        genedCredits: 0,
        peCredits: 0,
        courseItems: [], // [{ name, cat, credits }] — zero scores/GPA/IDs
      },
      gradGoal: {
        targetCredits: 128,
        manualPassedCredits: "", // Optional override when user hasn't imported records
        remainingSemesters: 0, // 0 = auto-estimate from profile.grade
      },
      checkedRequired: {},
      courseNotes: {},
      theme: "auto",
      palette: "studio",
      lang: "zh",
      algorithm: "beam",
      viewMode: "week",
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
        takenMeta: {
          ...base.takenMeta,
          ...(parsed.takenMeta && typeof parsed.takenMeta === "object" ? parsed.takenMeta : {}),
          courseItems:
            parsed.takenMeta && Array.isArray(parsed.takenMeta.courseItems)
              ? parsed.takenMeta.courseItems
              : [],
        },
        gradGoal: {
          ...base.gradGoal,
          ...(parsed.gradGoal && typeof parsed.gradGoal === "object" ? parsed.gradGoal : {}),
        },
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
      takenMeta: state.takenMeta,
      gradGoal: state.gradGoal,
      checkedRequired: state.checkedRequired,
      courseNotes: state.courseNotes,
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
      profile: parsed.profile && typeof parsed.profile === "object" ? parsed.profile : null,
      takenCourses: Array.isArray(parsed.takenCourses)
        ? parsed.takenCourses.filter((x) => typeof x === "string" && x.trim())
        : null,
      takenMeta: parsed.takenMeta && typeof parsed.takenMeta === "object" ? parsed.takenMeta : null,
      gradGoal: parsed.gradGoal && typeof parsed.gradGoal === "object" ? parsed.gradGoal : null,
      checkedRequired:
        parsed.checkedRequired && typeof parsed.checkedRequired === "object"
          ? parsed.checkedRequired
          : {},
      courseNotes:
        parsed.courseNotes && typeof parsed.courseNotes === "object" ? parsed.courseNotes : null,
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
