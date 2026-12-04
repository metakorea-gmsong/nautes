window.MarineLogic = (function () {
  const DUE_SOON_HOURS = 20;
  const DUE_SOON_DAYS = 30;

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatKRW(amount) {
    const num = Number(amount) || 0;
    return "₩" + num.toLocaleString("ko-KR");
  }

  function formatHours(hours) {
    const num = Number(hours) || 0;
    return `${Number.isInteger(num) ? num : num.toFixed(1)} hr`;
  }

  function addMonths(dateStr, months) {
    if (!dateStr || !months) return null;
    const parts = dateStr.split("-").map(Number);
    if (parts.length !== 3) return null;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const targetMonth = d.getMonth() + Number(months);
    d.setMonth(targetMonth);
    return d;
  }

  function daysBetween(dateA, dateB) {
    const a = new Date(dateA.getFullYear(), dateA.getMonth(), dateA.getDate());
    const b = new Date(dateB.getFullYear(), dateB.getMonth(), dateB.getDate());
    return Math.round((b - a) / (1000 * 60 * 60 * 24));
  }

  function formatDateStr(dateObj) {
    if (!dateObj) return "-";
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function evaluateSchedule(schedule, boat) {
    const currentHours = boat ? Number(boat.engineHours) || 0 : 0;
    const now = new Date();

    let hoursRatio = 0;
    let remainingHours = null;
    let nextDueHours = null;
    let hoursStatus = "ok";

    if (
      schedule.intervalHours &&
      Number(schedule.intervalHours) > 0 &&
      schedule.lastHours !== null &&
      schedule.lastHours !== undefined &&
      schedule.lastHours !== ""
    ) {
      const intervalH = Number(schedule.intervalHours);
      const lastH = Number(schedule.lastHours);
      nextDueHours = lastH + intervalH;
      const elapsedH = currentHours - lastH;
      remainingHours = nextDueHours - currentHours;
      hoursRatio = Math.max(0, Math.min(1.2, elapsedH / intervalH));

      if (remainingHours <= 0) {
        hoursStatus = "overdue";
      } else if (remainingHours <= DUE_SOON_HOURS) {
        hoursStatus = "due_soon";
      }
    }

    let dateRatio = 0;
    let remainingDays = null;
    let nextDueDate = null;
    let dateStatus = "ok";

    if (schedule.intervalMonths && Number(schedule.intervalMonths) > 0 && schedule.lastDate) {
      const dueDateObj = addMonths(schedule.lastDate, schedule.intervalMonths);
      if (dueDateObj) {
        nextDueDate = formatDateStr(dueDateObj);
        const lastDateObj = new Date(schedule.lastDate + "T00:00:00");
        const totalDays = Math.max(1, daysBetween(lastDateObj, dueDateObj));
        const elapsedDays = daysBetween(lastDateObj, now);
        remainingDays = daysBetween(now, dueDateObj);
        dateRatio = Math.max(0, Math.min(1.2, elapsedDays / totalDays));

        if (remainingDays <= 0) {
          dateStatus = "overdue";
        } else if (remainingDays <= DUE_SOON_DAYS) {
          dateStatus = "due_soon";
        }
      }
    }

    let status = "ok";
    if (hoursStatus === "overdue" || dateStatus === "overdue") {
      status = "overdue";
    } else if (hoursStatus === "due_soon" || dateStatus === "due_soon") {
      status = "due_soon";
    }

    const progressPercent = Math.min(100, Math.round(Math.max(hoursRatio, dateRatio) * 100));

    const statusLabelMap = {
      overdue: "기한 초과",
      due_soon: "점검 임박",
      ok: "정상"
    };

    const priorityScore = status === "overdue" ? 0 : status === "due_soon" ? 1 : 2;

    return {
      status,
      statusLabel: statusLabelMap[status],
      priorityScore,
      progressPercent,
      nextDueHours,
      remainingHours,
      nextDueDate,
      remainingDays
    };
  }

  function evaluateInspection(dateStr) {
    if (!dateStr) return { text: "무기한 / 미등록", badgeClass: "badge-neutral", days: null };
    const due = new Date(dateStr + "T00:00:00");
    const days = daysBetween(new Date(), due);
    if (days < 0) {
      return { text: `${Math.abs(days)}일 경과`, badgeClass: "badge-danger", days };
    }
    if (days === 0) {
      return { text: "오늘 만료", badgeClass: "badge-danger", days };
    }
    if (days <= 60) {
      return { text: `D-${days}`, badgeClass: "badge-warning", days };
    }
    return { text: `D-${days}`, badgeClass: "badge-success", days };
  }

  function getCategoryInfo(categoryId) {
    return (
      window.MarinePresets.CATEGORIES.find((c) => c.id === categoryId) || {
        id: "other",
        label: "기타",
        color: "#64748b"
      }
    );
  }

  function aggregateMonthlyCosts(logs, monthsCount = 6) {
    const now = new Date();
    const buckets = [];
    for (let i = monthsCount - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      buckets.push({
        key,
        label: `${d.getMonth() + 1}월`,
        total: 0
      });
    }

    const map = Object.fromEntries(buckets.map((b) => [b.key, b]));
    logs.forEach((log) => {
      if (!log.date) return;
      const key = log.date.slice(0, 7);
      if (map[key]) {
        map[key].total += (Number(log.partsCost) || 0) + (Number(log.laborCost) || 0);
      }
    });
    return buckets;
  }

  function aggregateCategoryCosts(logs) {
    const totals = {};
    logs.forEach((log) => {
      const cat = log.category || "other";
      const cost = (Number(log.partsCost) || 0) + (Number(log.laborCost) || 0);
      totals[cat] = (totals[cat] || 0) + cost;
    });

    return window.MarinePresets.CATEGORIES.map((cat) => ({
      id: cat.id,
      label: cat.label,
      color: cat.color,
      total: totals[cat.id] || 0
    }))
      .filter((item) => item.total > 0)
      .sort((a, b) => b.total - a.total);
  }

  function aggregateYearlyCosts(logs) {
    const totals = {};
    logs.forEach((log) => {
      if (!log.date) return;
      const y = log.date.slice(0, 4);
      if (!/^\d{4}$/.test(y)) return;
      totals[y] = (totals[y] || 0) + (Number(log.partsCost) || 0) + (Number(log.laborCost) || 0);
    });
    return Object.keys(totals)
      .sort()
      .map((y) => ({
        key: y,
        label: `${y}년`,
        total: totals[y]
      }));
  }

  const SPECIES_RULES = [
    { name: "우럭", regex: /우럭|개우럭|애럭/ },
    { name: "백조기", regex: /백조기/ },
    { name: "쭈꾸미", regex: /쭈꾸|쭈[·\.]갑|쭈낚|쭈\s*\d|쭈\s*약/ },
    { name: "갑오징어", regex: /갑오징|쭈[·\.]갑|갑\s*\d|갑\s*약/ },
    { name: "놀래미", regex: /놀래미|노래미|놀\s*\d/ },
    { name: "농어", regex: /농어|점농어|농캐/ },
    { name: "부시리", regex: /부시리|알부시리/ },
    { name: "삼치", regex: /삼치|대삼치|중삼치/ },
    { name: "갈치 · 풀치", regex: /풀치|갈치/ },
    { name: "광어", regex: /광어/ },
    { name: "수조기", regex: /수조기/ },
    { name: "문어", regex: /문어/ },
    { name: "참돔", regex: /참돔/ },
    { name: "감성돔", regex: /감성돔/ },
    { name: "고등어", regex: /고등어/ },
    { name: "방어 · 잿방어", regex: /방어|잿방어/ },
    { name: "민어", regex: /민어/ },
    { name: "아나고 · 장어", regex: /아나고|장어/ },
    { name: "양태 · 장대", regex: /양태|장대/ },
    { name: "숭어", regex: /숭어/ },
    { name: "쥐치", regex: /쥐치/ },
    { name: "볼락", regex: /볼락|뽈락/ }
  ];

  function getSolarMonth(voyage) {
    if (!voyage || !voyage.date) return null;
    const m = Number(voyage.date.slice(5, 7));
    return m >= 1 && m <= 12 ? m : null;
  }

  function getLunarMonth(voyage) {
    if (voyage && voyage.tide) {
      const m = voyage.tide.match(/음\s*(\d{1,2})\s*\./);
      if (m) {
        const num = Number(m[1]);
        if (num >= 1 && num <= 12) return num;
      }
    }
    if (voyage && voyage.date) {
      try {
        const d = new Date(voyage.date + "T12:00:00");
        const formatted = new Intl.DateTimeFormat("en-u-ca-chinese", { month: "numeric" }).format(d);
        const num = parseInt(formatted, 10);
        if (num >= 1 && num <= 12) return num;
      } catch (_) {}
    }
    return null;
  }

  function extractSpecies(voyage) {
    const text = `${(voyage && voyage.catchSummary) || ""} ${(voyage && voyage.notes) || ""}`;
    return SPECIES_RULES.filter((rule) => rule.regex.test(text)).map((rule) => rule.name);
  }

  function createEmptyVoyageBucket(key, label) {
    return {
      key,
      label,
      count: 0,
      distanceKm: 0,
      durationHours: 0,
      fuelLiters: 0,
      fuelCost: 0,
      effDist: 0,
      effFuel: 0,
      speciesCounts: {},
      voyageIds: []
    };
  }

  function addVoyageToBucket(bucket, v, speciesList) {
    bucket.count += 1;
    bucket.distanceKm += Number(v.distanceKm) || 0;
    bucket.durationHours += Number(v.durationHours) || 0;
    bucket.fuelLiters += Number(v.fuelLiters) || 0;
    bucket.fuelCost += Number(v.fuelCost) || 0;
    if (Number(v.distanceKm) > 0 && Number(v.fuelLiters) > 0) {
      bucket.effDist += Number(v.distanceKm);
      bucket.effFuel += Number(v.fuelLiters);
    }
    speciesList.forEach((sp) => {
      bucket.speciesCounts[sp] = (bucket.speciesCounts[sp] || 0) + 1;
    });
    bucket.voyageIds.push(v.id);
  }

  function finalizeBucket(b) {
    const topSpecies = Object.entries(b.speciesCounts)
      .sort((a, b2) => b2[1] - a[1])
      .slice(0, 3)
      .map(([name, cnt]) => `${name}(${cnt})`);
    return {
      ...b,
      avgEfficiency: b.effFuel > 0 ? Number((b.effDist / b.effFuel).toFixed(2)) : null,
      topSpeciesText: topSpecies.join(", ")
    };
  }

  function aggregateVoyagesBySolarMonth(voyages) {
    const buckets = [];
    for (let m = 1; m <= 12; m++) {
      buckets.push(createEmptyVoyageBucket(String(m), `${m}월`));
    }
    voyages.forEach((v) => {
      const m = getSolarMonth(v);
      if (!m) return;
      addVoyageToBucket(buckets[m - 1], v, extractSpecies(v));
    });
    return buckets.map(finalizeBucket);
  }

  function aggregateVoyagesByLunarMonth(voyages) {
    const buckets = [];
    for (let m = 1; m <= 12; m++) {
      buckets.push(createEmptyVoyageBucket(String(m), `음${m}월`));
    }
    const unknown = createEmptyVoyageBucket("unknown", "미기록");
    voyages.forEach((v) => {
      const m = getLunarMonth(v);
      const sp = extractSpecies(v);
      if (!m) {
        addVoyageToBucket(unknown, v, sp);
      } else {
        addVoyageToBucket(buckets[m - 1], v, sp);
      }
    });
    const result = buckets.map(finalizeBucket);
    if (unknown.count > 0) result.push(finalizeBucket(unknown));
    return result;
  }

  function aggregateVoyagesBySpecies(voyages) {
    const map = {};
    SPECIES_RULES.forEach((r) => {
      map[r.name] = createEmptyVoyageBucket(r.name, r.name);
    });
    const unmentioned = createEmptyVoyageBucket("기타/미언급", "기타·미언급");

    voyages.forEach((v) => {
      const spList = extractSpecies(v);
      if (spList.length === 0) {
        addVoyageToBucket(unmentioned, v, []);
      } else {
        spList.forEach((sp) => {
          addVoyageToBucket(map[sp], v, []);
        });
      }
    });

    const list = Object.values(map)
      .filter((b) => b.count > 0)
      .sort((a, b) => b.count - a.count || b.distanceKm - a.distanceKm)
      .map(finalizeBucket);

    if (unmentioned.count > 0) {
      list.push(finalizeBucket(unmentioned));
    }
    return list;
  }

  function aggregateMonthlySpeciesMatrix(voyages, calMode = "solar") {
    const months = [];
    for (let m = 1; m <= 12; m++) {
      months.push({
        month: m,
        label: calMode === "lunar" ? `음${m}월` : `${m}월`
      });
    }

    const rowMap = {};
    SPECIES_RULES.forEach((rule) => {
      rowMap[rule.name] = {
        species: rule.name,
        totalCount: 0,
        distanceKm: 0,
        durationHours: 0,
        fuelLiters: 0,
        fuelCost: 0,
        cells: months.map((m) => ({
          month: m.month,
          label: m.label,
          count: 0,
          distanceKm: 0,
          durationHours: 0,
          fuelLiters: 0,
          fuelCost: 0,
          voyageIds: []
        }))
      };
    });

    voyages.forEach((v) => {
      const m = calMode === "lunar" ? getLunarMonth(v) : getSolarMonth(v);
      if (!m || m < 1 || m > 12) return;
      const spList = extractSpecies(v);
      spList.forEach((sp) => {
        const row = rowMap[sp];
        if (!row) return;
        row.totalCount += 1;
        row.distanceKm += Number(v.distanceKm) || 0;
        row.durationHours += Number(v.durationHours) || 0;
        row.fuelLiters += Number(v.fuelLiters) || 0;
        row.fuelCost += Number(v.fuelCost) || 0;

        const cell = row.cells[m - 1];
        cell.count += 1;
        cell.distanceKm += Number(v.distanceKm) || 0;
        cell.durationHours += Number(v.durationHours) || 0;
        cell.fuelLiters += Number(v.fuelLiters) || 0;
        cell.fuelCost += Number(v.fuelCost) || 0;
        cell.voyageIds.push(v.id);
      });
    });

    const rows = Object.values(rowMap)
      .filter((r) => r.totalCount > 0)
      .sort((a, b) => b.totalCount - a.totalCount || b.distanceKm - a.distanceKm);

    let maxCellCount = 0;
    rows.forEach((r) => {
      r.cells.forEach((c) => {
        if (c.count > maxCellCount) maxCellCount = c.count;
      });
    });

    return { months, rows, maxCellCount };
  }

  function createEmptyMaintBucket(key, label, color = "#0284c7") {
    return {
      key,
      label,
      color,
      count: 0,
      diyCount: 0,
      shopCount: 0,
      partsCost: 0,
      laborCost: 0,
      totalCost: 0,
      catCounts: {},
      logIds: []
    };
  }

  function addLogToMaintBucket(bucket, log) {
    const parts = Number(log.partsCost) || 0;
    const labor = Number(log.laborCost) || 0;
    bucket.count += 1;
    if (log.serviceType === "diy") bucket.diyCount += 1;
    else bucket.shopCount += 1;
    bucket.partsCost += parts;
    bucket.laborCost += labor;
    bucket.totalCost += parts + labor;
    const catInfo = getCategoryInfo(log.category);
    bucket.catCounts[catInfo.label] = (bucket.catCounts[catInfo.label] || 0) + 1;
    bucket.logIds.push(log.id);
  }

  function finalizeMaintBucket(b) {
    const topCats = Object.entries(b.catCounts)
      .sort((a, b2) => b2[1] - a[1])
      .slice(0, 2)
      .map(([name, cnt]) => `${name}(${cnt})`);
    return {
      ...b,
      avgCost: b.count > 0 ? Math.round(b.totalCost / b.count) : 0,
      topCategoriesText: topCats.join(", ")
    };
  }

  function aggregateMaintenanceByMonth(logs) {
    const buckets = [];
    for (let m = 1; m <= 12; m++) {
      buckets.push(createEmptyMaintBucket(String(m), `${m}월`));
    }
    logs.forEach((l) => {
      if (!l.date) return;
      const m = Number(l.date.slice(5, 7));
      if (m >= 1 && m <= 12) addLogToMaintBucket(buckets[m - 1], l);
    });
    return buckets.map(finalizeMaintBucket);
  }

  function aggregateMaintenanceByYear(logs) {
    const map = {};
    logs.forEach((l) => {
      if (!l.date) return;
      const y = l.date.slice(0, 4);
      if (!/^\d{4}$/.test(y)) return;
      if (!map[y]) map[y] = createEmptyMaintBucket(y, `${y}년`);
      addLogToMaintBucket(map[y], l);
    });
    return Object.keys(map)
      .sort()
      .map((y) => finalizeMaintBucket(map[y]));
  }

  function aggregateMaintenanceByCategory(logs) {
    const map = {};
    window.MarinePresets.CATEGORIES.forEach((cat) => {
      map[cat.id] = createEmptyMaintBucket(cat.id, cat.label, cat.color);
    });
    logs.forEach((l) => {
      const catId = l.category || "other";
      if (!map[catId]) {
        const info = getCategoryInfo(catId);
        map[catId] = createEmptyMaintBucket(catId, info.label, info.color);
      }
      addLogToMaintBucket(map[catId], l);
    });
    return Object.values(map)
      .filter((b) => b.count > 0)
      .sort((a, b) => b.totalCost - a.totalCost || b.count - a.count)
      .map(finalizeMaintBucket);
  }

  function aggregateMaintenanceMatrix(logs, timeMode = "month") {
    let periods = [];
    if (timeMode === "year") {
      const years = Array.from(
        new Set(logs.map((l) => (l.date || "").slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))
      ).sort();
      periods = years.map((y) => ({ key: y, label: `${y}년` }));
    } else {
      for (let m = 1; m <= 12; m++) {
        periods.push({ key: String(m), label: `${m}월` });
      }
    }

    const rowMap = {};
    window.MarinePresets.CATEGORIES.forEach((cat) => {
      rowMap[cat.id] = {
        categoryId: cat.id,
        label: cat.label,
        color: cat.color,
        totalCount: 0,
        partsCost: 0,
        laborCost: 0,
        totalCost: 0,
        cells: periods.map((p) => ({
          periodKey: p.key,
          label: p.label,
          count: 0,
          partsCost: 0,
          laborCost: 0,
          totalCost: 0,
          logIds: []
        }))
      };
    });

    const pIdxMap = Object.fromEntries(periods.map((p, idx) => [p.key, idx]));
    logs.forEach((l) => {
      if (!l.date) return;
      const pKey = timeMode === "year" ? l.date.slice(0, 4) : String(Number(l.date.slice(5, 7)));
      const pIdx = pIdxMap[pKey];
      if (pIdx === undefined) return;

      const catId = l.category || "other";
      const row = rowMap[catId];
      if (!row) return;

      const parts = Number(l.partsCost) || 0;
      const labor = Number(l.laborCost) || 0;
      row.totalCount += 1;
      row.partsCost += parts;
      row.laborCost += labor;
      row.totalCost += parts + labor;

      const cell = row.cells[pIdx];
      cell.count += 1;
      cell.partsCost += parts;
      cell.laborCost += labor;
      cell.totalCost += parts + labor;
      cell.logIds.push(l.id);
    });

    const rows = Object.values(rowMap)
      .filter((r) => r.totalCount > 0)
      .sort((a, b) => b.totalCost - a.totalCost || b.totalCount - a.totalCount);

    let maxCellCost = 0;
    let maxCellCount = 0;
    rows.forEach((r) => {
      r.cells.forEach((c) => {
        if (c.totalCost > maxCellCost) maxCellCost = c.totalCost;
        if (c.count > maxCellCount) maxCellCount = c.count;
      });
    });

    return { periods, rows, maxCellCost, maxCellCount };
  }

  return {
    escapeHtml,
    formatKRW,
    formatHours,
    evaluateSchedule,
    evaluateInspection,
    getCategoryInfo,
    aggregateMonthlyCosts,
    aggregateYearlyCosts,
    aggregateCategoryCosts,
    getSolarMonth,
    getLunarMonth,
    extractSpecies,
    aggregateVoyagesBySolarMonth,
    aggregateVoyagesByLunarMonth,
    aggregateVoyagesBySpecies,
    aggregateMonthlySpeciesMatrix,
    aggregateMaintenanceByMonth,
    aggregateMaintenanceByYear,
    aggregateMaintenanceByCategory,
    aggregateMaintenanceMatrix
  };
})();
