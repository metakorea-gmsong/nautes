window.MarineStorage = (function () {
  const STORAGE_KEY = "nautes_boat_maintenance_v4";
  const LEGACY_KEYS = [
    "marinelog_boat_maintenance_v1",
    "nautes_boat_maintenance_v1",
    "nautes_boat_maintenance_v2",
    "nautes_boat_maintenance_v3"
  ];

  function clearLegacyTestKeys() {
    LEGACY_KEYS.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch (_) {}
    });
  }

  function generateId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== "object") {
      return window.MarinePresets.createSampleData();
    }
    const rawApi = window.NautesRawData;
    const rawDocs =
      Array.isArray(raw.rawDocs) && raw.rawDocs.length > 0
        ? raw.rawDocs
        : rawApi && typeof rawApi.getInitialRawDocs === "function"
          ? rawApi.getInitialRawDocs()
          : [];

    const logs = Array.isArray(raw.logs)
      ? raw.logs.map((l) => {
          if (l && l.rawDetail !== undefined) return l;
          return {
            ...l,
            rawDetail:
              rawApi && typeof rawApi.findRawDetailForLog === "function"
                ? rawApi.findRawDetailForLog(l, rawDocs)
                : ""
          };
        })
      : [];

    const voyages = Array.isArray(raw.voyages)
      ? raw.voyages.map((v) => {
          if (v && v.rawDetail !== undefined) return v;
          return {
            ...v,
            rawDetail:
              rawApi && typeof rawApi.findRawDetailForVoyage === "function"
                ? rawApi.findRawDetailForVoyage(v, rawDocs)
                : ""
          };
        })
      : [];

    return {
      boats: Array.isArray(raw.boats) ? raw.boats : [],
      expiries: Array.isArray(raw.expiries) ? raw.expiries : [],
      schedules: Array.isArray(raw.schedules) ? raw.schedules : [],
      logs,
      voyages,
      notes: Array.isArray(raw.notes) ? raw.notes : [],
      rawDocs,
      checklist: raw.checklist && typeof raw.checklist === "object" ? raw.checklist : {},
      theme: raw.theme === "dark" ? "dark" : "light"
    };
  }

  function load() {
    try {
      const text = localStorage.getItem(STORAGE_KEY);
      if (!text) {
        clearLegacyTestKeys();
        const initial = window.MarinePresets.createSampleData();
        save(initial);
        return initial;
      }
      return normalizeState(JSON.parse(text));
    } catch (err) {
      console.error("Failed to load state:", err);
      return window.MarinePresets.createSampleData();
    }
  }

  function save(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      console.error("Failed to save state:", err);
      return false;
    }
  }

  function exportJson(state) {
    const payload = {
      app: "Nautes",
      version: 1,
      exportedAt: new Date().toISOString(),
      data: state
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `nautes-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function parseImportedJson(text) {
    const parsed = JSON.parse(text);
    const candidate = parsed && parsed.data ? parsed.data : parsed;
    if (!candidate || !Array.isArray(candidate.boats) || !Array.isArray(candidate.logs)) {
      throw new Error("올바른 Nautes 백업 파일 형식이 아닙니다.");
    }
    return normalizeState(candidate);
  }

  function compressImage(file, maxSize = 900, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("이미지를 읽지 못했습니다."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("이미지 형식이 올바르지 않습니다."));
        img.onload = () => {
          let { width, height } = img;
          if (width > maxSize || height > maxSize) {
            if (width >= height) {
              height = Math.round((height * maxSize) / width);
              width = maxSize;
            } else {
              width = Math.round((width * maxSize) / height);
              height = maxSize;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  return {
    generateId,
    load,
    save,
    exportJson,
    parseImportedJson,
    compressImage
  };
})();
