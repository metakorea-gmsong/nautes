(function () {
  const {
    BOAT_TYPES,
    ENGINE_TYPES,
    CATEGORIES,
    DEFAULT_SCHEDULE_TEMPLATES,
    PRE_DEPARTURE_CHECKLIST,
    createSampleData
  } = window.MarinePresets;

  const {
    generateId,
    load,
    save,
    exportJson,
    parseImportedJson,
    compressImage
  } = window.MarineStorage;

  const {
    escapeHtml,
    formatKRW,
    formatHours,
    evaluateSchedule,
    evaluateInspection,
    getCategoryInfo,
    aggregateMonthlyCosts,
    aggregateYearlyCosts,
    aggregateCategoryCosts,
    aggregateVoyagesBySolarMonth,
    aggregateVoyagesByLunarMonth,
    aggregateVoyagesBySpecies,
    aggregateMonthlySpeciesMatrix,
    aggregateMaintenanceByMonth,
    aggregateMaintenanceByYear,
    aggregateMaintenanceByCategory,
    aggregateMaintenanceMatrix
  } = window.MarineLogic;

  const {
    renderMonthlyBarChart,
    renderCategoryChart,
    renderMetricBarChart,
    renderHorizontalBarChart
  } = window.MarineCharts;

  const {
    parseVoyageBlock,
    parseMaintenanceSection,
    parseRawTextBatch
  } = window.MarineRawParser || {};

  let state = load();
  let currentView = "dashboard";
  let selectedBoatId = "all";
  let scheduleStatusFilter = "all";
  let noteGroupFilter = "all";
  let analyticsCalMode = "solar";
  let maintTimeMode = "month";
  let selectedRawDocId = "";
  let lastRawPreview = null;
  let lastAnalyticsBuckets = { month: [], species: [], matrix: { months: [], rows: [], maxCellCount: 0 } };
  let lastMaintAnalytics = { period: [], category: [], matrix: { periods: [], rows: [], maxCellCost: 0, maxCellCount: 0 } };
  let draftLogPhotos = [];

  const NOTE_GROUP_LABELS = {
    equipment: "장비 · 스펙",
    contact: "정비소 · 연락처",
    manual: "매뉴얼 · 기술메모",
    todo: "예정 · 미확인"
  };

  const VIEW_META = {
    dashboard: {
      title: "대시보드",
      subtitle: "보트 상태와 다가오는 정비·만기 일정을 한눈에 확인하세요."
    },
    schedules: {
      title: "정기 점검 · 소모품",
      subtitle: "엔진 가동시간(hr)과 경과 기간 중 먼저 도래한 기준으로 알림을 표시합니다."
    },
    voyages: {
      title: "출항 일지",
      subtitle: "날짜별 출항 코스, 물때·수온, 운항거리·시간, 주유량(연비) 및 조황·점검 메모를 관리합니다."
    },
    "voyage-analytics": {
      title: "출항 분석 대시보드",
      subtitle: "출항 일지를 기반으로 양력·음력 월별 운항 지표 및 월별 어종 분포를 분석합니다."
    },
    logs: {
      title: "정비 내역",
      subtitle: "자가정비(DIY)와 마리나·정비소 작업 이력 및 비용을 기록합니다."
    },
    "maintenance-analytics": {
      title: "정비 분석 대시보드",
      subtitle: "정비 분야별, 월별·연도별 작업 건수와 부품비·공임비를 비교 분석합니다."
    },
    boats: {
      title: "내 보트 · 만기일",
      subtitle: "보트 제원, 엔진 아워, 검사·면허·보험 만기일 및 출항 전 체크리스트를 관리합니다."
    },
    specs: {
      title: "장비 · 연락처 · 기술노트",
      subtitle: "어탐기·무전기 시리얼, 정비 업체 연락처, 게이지/배터리 매뉴얼 및 예정 작업을 보관합니다."
    },
    "raw-records": {
      title: "세부기록 · 일괄변환",
      subtitle: "원본 txt 세부기록을 보관·편집하고, 새 원문을 출항일지·정비내역으로 자동 변환해 추가합니다."
    }
  };

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(message) {
    const container = $("toastContainer");
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 2800);
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme || "light");
    $("btnThemeToggle").textContent = state.theme === "dark" ? "☀️" : "🌙";
  }

  function persistAndRender() {
    save(state);
    renderAll();
  }

  function getBoatById(boatId) {
    return state.boats.find((b) => b.id === boatId) || null;
  }

  function getFilteredBoats() {
    if (selectedBoatId === "all") return state.boats;
    return state.boats.filter((b) => b.id === selectedBoatId);
  }

  function getFilteredSchedules() {
    if (selectedBoatId === "all") return state.schedules;
    return state.schedules.filter((s) => s.boatId === selectedBoatId);
  }

  function getFilteredLogs() {
    const base =
      selectedBoatId === "all"
        ? state.logs
        : state.logs.filter((l) => l.boatId === selectedBoatId);
    return [...base].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }

  function getFilteredVoyages() {
    const list = state.voyages || [];
    const base =
      selectedBoatId === "all"
        ? list
        : list.filter((v) => v.boatId === selectedBoatId);
    return [...base].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }

  function switchView(viewName) {
    currentView = viewName;
    document.querySelectorAll(".view-section").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `view-${viewName}`);
    });
    document.querySelectorAll(".nav-item, .mobile-nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    const meta = VIEW_META[viewName] || VIEW_META.dashboard;
    $("pageTitle").textContent = meta.title;
    $("pageSubtitle").textContent = meta.subtitle;
    renderAll();
  }

  function openModal(modalId) {
    const dlg = $(modalId);
    if (dlg && typeof dlg.showModal === "function") {
      dlg.showModal();
    }
  }

  function closeModal(modalId) {
    const dlg = $(modalId);
    if (dlg && dlg.open) {
      dlg.close();
    }
  }

  function populateStaticSelects() {
    $("boatType").innerHTML = BOAT_TYPES.map(
      (t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`
    ).join("");
    $("boatEngineType").innerHTML = ENGINE_TYPES.map(
      (t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`
    ).join("");

    const catOptions = CATEGORIES.map(
      (c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.label)}</option>`
    ).join("");
    $("logCategory").innerHTML = catOptions;
    $("scheduleCategory").innerHTML = catOptions;
    $("logCategoryFilter").innerHTML =
      `<option value="all">전체 카테고리</option>` + catOptions;
  }

  function renderBoatFilterSelects() {
    if (selectedBoatId !== "all" && !getBoatById(selectedBoatId)) {
      selectedBoatId = "all";
    }
    const opts =
      `<option value="all">전체 보트 (${state.boats.length}척)</option>` +
      state.boats
        .map(
          (b) =>
            `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)} (${escapeHtml(formatHours(b.engineHours))})</option>`
        )
        .join("");

    $("globalBoatFilter").innerHTML = opts;
    $("globalBoatFilter").value = selectedBoatId;
    $("mobileBoatFilter").innerHTML = opts;
    $("mobileBoatFilter").value = selectedBoatId;
  }

  function renderNavBadge() {
    const urgentCount = state.schedules.filter((s) => {
      const ev = evaluateSchedule(s, getBoatById(s.boatId));
      return ev.status === "overdue" || ev.status === "due_soon";
    }).length;
    const badge = $("navAlertBadge");
    if (urgentCount > 0) {
      badge.hidden = false;
      badge.textContent = urgentCount;
    } else {
      badge.hidden = true;
    }
  }

  function formatRemainingSummary(ev) {
    const parts = [];
    if (ev.remainingHours !== null) {
      if (ev.remainingHours <= 0) {
        parts.push(`${Math.abs(ev.remainingHours).toFixed(1).replace(/\.0$/, "")} hr 초과`);
      } else {
        parts.push(`${ev.remainingHours.toFixed(1).replace(/\.0$/, "")} hr 남음`);
      }
    }
    if (ev.remainingDays !== null) {
      if (ev.remainingDays <= 0) {
        parts.push(`${Math.abs(ev.remainingDays)}일 경과`);
      } else {
        parts.push(`${ev.remainingDays}일 남음`);
      }
    }
    return parts.length ? parts.join(" · ") : "주기 미설정";
  }

  function renderDashboard() {
    const boats = getFilteredBoats();
    const schedules = getFilteredSchedules();
    const logs = getFilteredLogs();
    const voyages = getFilteredVoyages();

    const evaluated = schedules
      .map((s) => {
        const boat = getBoatById(s.boatId);
        return { schedule: s, boat, ev: evaluateSchedule(s, boat) };
      })
      .sort((a, b) => a.ev.priorityScore - b.ev.priorityScore || b.ev.progressPercent - a.ev.progressPercent);

    const overdueCount = evaluated.filter((x) => x.ev.status === "overdue").length;
    const dueSoonCount = evaluated.filter((x) => x.ev.status === "due_soon").length;

    const currentYear = String(new Date().getFullYear());
    const yearCost = logs
      .filter((l) => (l.date || "").startsWith(currentYear))
      .reduce((acc, l) => acc + (Number(l.partsCost) || 0) + (Number(l.laborCost) || 0), 0);

    const totalHours = boats.reduce((acc, b) => acc + (Number(b.engineHours) || 0), 0);

    $("dashboardKpis").innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">관리 중인 보트 / 누적 아워</span>
        <strong class="kpi-value">${boats.length}척 · ${escapeHtml(formatHours(totalHours))}</strong>
        <span class="kpi-sub">${boats[0] ? escapeHtml(boats[0].marina || "계류지 정보 확인") : "보트를 등록해 시작하세요"}</span>
      </div>
      <div class="kpi-card ${overdueCount > 0 ? "is-danger" : ""}">
        <span class="kpi-label">기한 초과 점검</span>
        <strong class="kpi-value">${overdueCount}건</strong>
        <span class="kpi-sub">${overdueCount > 0 ? "즉시 점검 또는 교체가 필요합니다" : "기한 초과 항목 없음"}</span>
      </div>
      <div class="kpi-card ${dueSoonCount > 0 ? "is-warning" : ""}">
        <span class="kpi-label">점검 임박 (20hr / 30일 이내)</span>
        <strong class="kpi-value">${dueSoonCount}건</strong>
        <span class="kpi-sub">미리 소모품을 준비해 두세요</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">${escapeHtml(currentYear)}년 누적 정비 지출</span>
        <strong class="kpi-value">${escapeHtml(formatKRW(yearCost))}</strong>
        <span class="kpi-sub">정비 ${logs.length}건 · 출항 일지 ${voyages.length}회</span>
      </div>
    `;

    // Urgent Alerts (Schedules + Upcoming Expiries within 60 days)
    const urgentSchedules = evaluated.filter((x) => x.ev.status !== "ok");
    const urgentExpiries = (state.expiries || [])
      .map((ex) => ({ ex, insp: evaluateInspection(ex.date) }))
      .filter((x) => x.insp.days !== null && x.insp.days <= 60)
      .sort((a, b) => a.insp.days - b.insp.days);

    const alertsEl = $("dashboardAlerts");
    if (urgentSchedules.length === 0 && urgentExpiries.length === 0) {
      alertsEl.innerHTML = `<div class="empty-state"><strong>모든 정기 점검 및 만기 일정이 정상입니다 ⚓</strong>다음 운항 후 엔진 아워만 업데이트하세요.</div>`;
    } else {
      const schHtml = urgentSchedules
        .slice(0, 4)
        .map(({ schedule, boat, ev }) => {
          const badgeClass = ev.status === "overdue" ? "badge-danger" : "badge-warning";
          return `
            <div class="alert-row">
              <div class="alert-row-main">
                <div class="alert-row-title">
                  <span class="badge ${badgeClass}">${escapeHtml(ev.statusLabel)}</span>
                  <span>${escapeHtml(schedule.title)}</span>
                </div>
                <div class="alert-row-meta">
                  ${escapeHtml(boat ? boat.name : "미상")} · ${escapeHtml(formatRemainingSummary(ev))}
                </div>
              </div>
              <button class="btn btn-outline btn-sm" data-complete-schedule="${escapeHtml(schedule.id)}" type="button">완료 처리</button>
            </div>
          `;
        })
        .join("");

      const expHtml = urgentExpiries
        .slice(0, 3)
        .map(({ ex, insp }) => {
          return `
            <div class="alert-row">
              <div class="alert-row-main">
                <div class="alert-row-title">
                  <span class="badge ${insp.badgeClass}">${escapeHtml(insp.text)}</span>
                  <span>📅 ${escapeHtml(ex.title)}</span>
                </div>
                <div class="alert-row-meta">
                  만료일: ${escapeHtml(ex.date)}${ex.notes ? " · " + escapeHtml(ex.notes.split("\n")[0]) : ""}
                </div>
              </div>
              <button class="btn btn-outline btn-sm" data-edit-expiry="${escapeHtml(ex.id)}" type="button">확인</button>
            </div>
          `;
        })
        .join("");

      alertsEl.innerHTML = schHtml + expHtml;
    }

    // Boats Summary
    const boatsEl = $("dashboardBoats");
    if (boats.length === 0) {
      boatsEl.innerHTML = `<div class="empty-state"><strong>등록된 보트가 없습니다</strong>내 보트 탭에서 첫 보트를 등록하세요.</div>`;
    } else {
      boatsEl.innerHTML = boats
        .map((b) => {
          const insp = evaluateInspection(b.inspectionDue);
          return `
            <div class="alert-row">
              <div class="alert-row-main">
                <div class="alert-row-title">
                  <span>🛥️ ${escapeHtml(b.name)}</span>
                  <span class="badge badge-info">${escapeHtml(formatHours(b.engineHours))}</span>
                </div>
                <div class="alert-row-meta">
                  ${escapeHtml(b.engineModel || b.model || b.type)} · 안전검사 <span class="badge ${insp.badgeClass}">${escapeHtml(insp.text)}</span>
                </div>
              </div>
              <button class="btn btn-outline btn-sm" data-update-hours="${escapeHtml(b.id)}" type="button">+ 아워</button>
            </div>
          `;
        })
        .join("");
    }

    // Charts
    const rangeVal = $("chartRangeSelect") ? $("chartRangeSelect").value : "12m";
    const chartBuckets =
      rangeVal === "yearly"
        ? aggregateYearlyCosts(logs)
        : aggregateMonthlyCosts(logs, rangeVal === "6m" ? 6 : 12);
    renderMonthlyBarChart($("monthlyChartBox"), chartBuckets);
    renderCategoryChart($("categoryChartBox"), aggregateCategoryCosts(logs));

    // Recent Logs
    const recentEl = $("dashboardRecentLogs");
    const recentLogs = logs.slice(0, 4);
    if (recentLogs.length === 0) {
      recentEl.innerHTML = `<div class="empty-state"><strong>아직 기록된 정비 내역이 없습니다</strong>우측 상단 '+ 정비 기록' 버튼을 눌러 기록을 남겨보세요.</div>`;
    } else {
      recentEl.innerHTML = recentLogs
        .map((l) => {
          const boat = getBoatById(l.boatId);
          const cat = getCategoryInfo(l.category);
          const total = (Number(l.partsCost) || 0) + (Number(l.laborCost) || 0);
          return `
            <div class="alert-row">
              <div class="alert-row-main">
                <div class="alert-row-title">
                  <span class="badge badge-neutral">${escapeHtml(cat.label)}</span>
                  <span>${escapeHtml(l.title)}</span>
                </div>
                <div class="alert-row-meta">
                  ${escapeHtml(l.date)} · ${escapeHtml(boat ? boat.name : "")}${l.engineHours !== null && l.engineHours !== undefined && l.engineHours !== "" ? " · " + escapeHtml(formatHours(l.engineHours)) : ""} · ${l.serviceType === "diy" ? "자가정비" : escapeHtml(l.provider || "업체정비")}
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:10px">
                <strong>${escapeHtml(formatKRW(total))}</strong>
                <button class="btn btn-ghost btn-sm" data-edit-log="${escapeHtml(l.id)}" type="button">상세</button>
              </div>
            </div>
          `;
        })
        .join("");
    }

    // Recent Voyages
    const recentVoyEl = $("dashboardRecentVoyages");
    const recentVoyages = voyages.slice(0, 4);
    if (recentVoyages.length === 0) {
      recentVoyEl.innerHTML = `<div class="empty-state"><strong>아직 기록된 출항 일지가 없습니다</strong>상단 '+ 출항 일지' 버튼을 눌러 운항 기록을 남겨보세요.</div>`;
    } else {
      recentVoyEl.innerHTML = recentVoyages
        .map((v) => {
          const distText = v.distanceKm !== null && v.distanceKm !== undefined ? `${v.distanceKm}km` : "";
          const durText = v.durationHours !== null && v.durationHours !== undefined ? `${v.durationHours}h` : "";
          const fuelText = v.fuelLiters !== null && v.fuelLiters !== undefined ? `${v.fuelLiters}L` : "";
          const metaParts = [v.date, v.route, distText, durText, fuelText].filter(Boolean);
          return `
            <div class="alert-row">
              <div class="alert-row-main">
                <div class="alert-row-title">
                  ${v.code ? `<span class="badge badge-info">${escapeHtml(v.code)}</span>` : ""}
                  <span>${escapeHtml(v.catchSummary || v.route || "출항 기록")}</span>
                </div>
                <div class="alert-row-meta">${escapeHtml(metaParts.join(" · "))}</div>
              </div>
              <button class="btn btn-ghost btn-sm" data-edit-voyage="${escapeHtml(v.id)}" type="button">상세</button>
            </div>
          `;
        })
        .join("");
    }
  }

  function renderSchedules() {
    const schedules = getFilteredSchedules();
    const evaluated = schedules
      .map((s) => {
        const boat = getBoatById(s.boatId);
        return { schedule: s, boat, ev: evaluateSchedule(s, boat) };
      })
      .filter((item) => scheduleStatusFilter === "all" || item.ev.status === scheduleStatusFilter)
      .sort((a, b) => a.ev.priorityScore - b.ev.priorityScore || b.ev.progressPercent - a.ev.progressPercent);

    const container = $("schedulesList");
    if (evaluated.length === 0) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><strong>표시할 정기 점검 항목이 없습니다</strong>'기본 주기 프리셋 추가' 또는 '+ 점검 항목 추가'로 관리 항목을 등록하세요.</div>`;
      return;
    }

    container.innerHTML = evaluated
      .map(({ schedule, boat, ev }) => {
        const cat = getCategoryInfo(schedule.category);
        const badgeClass =
          ev.status === "overdue"
            ? "badge-danger"
            : ev.status === "due_soon"
            ? "badge-warning"
            : "badge-success";

        const hourTargetText = schedule.intervalHours
          ? `${ev.nextDueHours} hr (매 ${schedule.intervalHours}hr)`
          : "미사용";
        const dateTargetText = schedule.intervalMonths
          ? `${ev.nextDueDate || "-"} (매 ${schedule.intervalMonths}개월)`
          : "미사용";

        return `
          <article class="schedule-card status-${ev.status}">
            <div class="schedule-top">
              <div>
                <h3 class="schedule-title">${escapeHtml(schedule.title)}</h3>
                <div class="schedule-boat">🛥️ ${escapeHtml(boat ? boat.name : "미상")} · ${escapeHtml(cat.label)}</div>
              </div>
              <span class="badge ${badgeClass}">${escapeHtml(ev.statusLabel)}</span>
            </div>

            <div class="progress-track" title="주기 진행률 ${ev.progressPercent}%">
              <div class="progress-fill" style="width:${ev.progressPercent}%"></div>
            </div>

            <div style="font-size:0.84rem;font-weight:650;color:var(--text)">
              상태: ${escapeHtml(formatRemainingSummary(ev))}
            </div>

            <div class="schedule-metrics">
              <div class="metric-item">
                <span>다음 엔진 아워</span>
                <strong>${escapeHtml(hourTargetText)}</strong>
              </div>
              <div class="metric-item">
                <span>다음 예정일</span>
                <strong>${escapeHtml(dateTargetText)}</strong>
              </div>
              <div class="metric-item">
                <span>최근 작업 아워</span>
                <strong>${schedule.lastHours !== null && schedule.lastHours !== "" ? escapeHtml(formatHours(schedule.lastHours)) : "-"}</strong>
              </div>
              <div class="metric-item">
                <span>최근 작업일</span>
                <strong>${escapeHtml(schedule.lastDate || "-")}</strong>
              </div>
            </div>

            ${schedule.notes ? `<div style="font-size:0.8rem;color:var(--text-muted)">${escapeHtml(schedule.notes)}</div>` : ""}

            <div class="schedule-actions">
              <button class="btn btn-ghost btn-sm" data-edit-schedule="${escapeHtml(schedule.id)}" type="button">수정</button>
              <button class="btn btn-primary btn-sm" data-complete-schedule="${escapeHtml(schedule.id)}" type="button">✓ 정비 완료 기록</button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function getSearchFilteredLogs() {
    const query = ($("logSearchInput").value || "").trim().toLowerCase();
    const catFilter = $("logCategoryFilter").value;
    const typeFilter = $("logTypeFilter").value;

    return getFilteredLogs().filter((log) => {
      if (catFilter !== "all" && log.category !== catFilter) return false;
      if (typeFilter !== "all" && log.serviceType !== typeFilter) return false;
      if (query) {
        const boat = getBoatById(log.boatId);
        const hay = [
          log.title,
          log.partsUsed,
          log.provider,
          log.notes,
          boat ? boat.name : ""
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }

  function renderLogs() {
    const filtered = getSearchFilteredLogs();
    const totalParts = filtered.reduce((acc, l) => acc + (Number(l.partsCost) || 0), 0);
    const totalLabor = filtered.reduce((acc, l) => acc + (Number(l.laborCost) || 0), 0);
    const totalAll = totalParts + totalLabor;

    $("logsSummaryBar").innerHTML = `
      <span>조회된 정비: <strong>${filtered.length}건</strong></span>
      <span>총 지출: <strong>${escapeHtml(formatKRW(totalAll))}</strong></span>
      <span>부품·소모품비: <strong>${escapeHtml(formatKRW(totalParts))}</strong></span>
      <span>공임비: <strong>${escapeHtml(formatKRW(totalLabor))}</strong></span>
    `;

    const container = $("logsList");
    if (filtered.length === 0) {
      container.innerHTML = `<div class="empty-state"><strong>조건에 맞는 정비 내역이 없습니다</strong>검색어를 변경하거나 새 정비 기록을 추가하세요.</div>`;
      return;
    }

    container.innerHTML = filtered
      .map((log) => {
        const boat = getBoatById(log.boatId);
        const cat = getCategoryInfo(log.category);
        const partsCost = Number(log.partsCost) || 0;
        const laborCost = Number(log.laborCost) || 0;
        const total = partsCost + laborCost;
        const serviceBadge =
          log.serviceType === "diy"
            ? `<span class="badge badge-success">자가정비 (DIY)</span>`
            : `<span class="badge badge-info">업체: ${escapeHtml(log.provider || "마리나/정비소")}</span>`;

        const photosHtml =
          Array.isArray(log.photos) && log.photos.length > 0
            ? `<div class="log-photos">
                ${log.photos
                  .map(
                    (src, idx) =>
                      `<img src="${src}" class="log-thumb" data-view-photo="${escapeHtml(log.id)}:${idx}" alt="정비 사진">`
                  )
                  .join("")}
              </div>`
            : "";

        return `
          <article class="log-card">
            <div class="log-card-header">
              <div class="log-title-wrap">
                <h3 class="log-title">${escapeHtml(log.title)}</h3>
                <div class="log-meta-row">
                  <span>📅 ${escapeHtml(log.date)}</span>
                  <span>🛥️ ${escapeHtml(boat ? boat.name : "미상")}</span>
                  ${log.engineHours !== null && log.engineHours !== undefined && log.engineHours !== "" ? `<span>⏱️ ${escapeHtml(formatHours(log.engineHours))}</span>` : ""}
                  <span class="badge badge-neutral">${escapeHtml(cat.label)}</span>
                  ${log.source === "voyage" ? `<span class="badge badge-info">출항일지 연계</span>` : ""}
                  ${serviceBadge}
                </div>
              </div>
              <div class="log-cost-block">
                <div class="log-total-cost">${escapeHtml(formatKRW(total))}</div>
                <div class="log-cost-sub">부품 ${escapeHtml(formatKRW(partsCost))} · 공임 ${escapeHtml(formatKRW(laborCost))}</div>
              </div>
            </div>

            ${
              log.partsUsed || log.notes || log.rawDetail
                ? `<div class="log-details">
                    ${log.partsUsed ? `<div><strong>사용 부품/오일:</strong> ${escapeHtml(log.partsUsed)}</div>` : ""}
                    ${log.notes ? `<div class="log-notes-pre"><strong>메모:</strong> ${escapeHtml(log.notes)}</div>` : ""}
                    ${
                      log.rawDetail
                        ? `<details class="raw-detail-toggle">
                            <summary>📄 세부기록 (원본 텍스트 보기)</summary>
                            <pre class="raw-detail-pre">${escapeHtml(log.rawDetail)}</pre>
                          </details>`
                        : ""
                    }
                  </div>`
                : ""
            }

            ${photosHtml}

            <div class="log-card-footer">
              <button class="btn btn-outline btn-sm" data-edit-log="${escapeHtml(log.id)}" type="button">수정 / 상세</button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderBoatsAndChecklist() {
    const boats = getFilteredBoats();
    const grid = $("boatsGrid");

    if (boats.length === 0) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><strong>등록된 보트가 없습니다</strong>'+ 보트 등록' 버튼을 눌러 내 보트 정보를 추가하세요.</div>`;
    } else {
      grid.innerHTML = boats
        .map((b) => {
          const insp = evaluateInspection(b.inspectionDue);
          const logCount = state.logs.filter((l) => l.boatId === b.id).length;
          return `
            <article class="boat-card">
              <div class="boat-card-head">
                <div>
                  <h3 class="boat-name">${escapeHtml(b.name)}</h3>
                  <div class="boat-sub">${escapeHtml(b.type)} ${b.model ? "· " + escapeHtml(b.model) : ""}</div>
                </div>
                <span class="boat-hours-pill">${escapeHtml(formatHours(b.engineHours))}</span>
              </div>

              <div class="boat-specs">
                <div><span>엔진</span><strong>${escapeHtml(b.engineModel || b.engineType || "-")}</strong></div>
                <div><span>길이 / 연식</span><strong>${b.length ? escapeHtml(b.length) + "ft" : "-"} / ${b.year || "-"}</strong></div>
                <div><span>계류지 / 마리나</span><strong>${escapeHtml(b.marina || "-")}</strong></div>
                <div><span>선박등록번호</span><strong>${escapeHtml(b.regNo || "-")}</strong></div>
                <div><span>안전검사 만료</span><strong>${escapeHtml(b.inspectionDue || "-")} <span class="badge ${insp.badgeClass}">${escapeHtml(insp.text)}</span></strong></div>
                <div><span>누적 정비 기록</span><strong>${logCount}건</strong></div>
              </div>

              ${b.notes ? `<div style="font-size:0.82rem;color:var(--text-muted)">📝 ${escapeHtml(b.notes)}</div>` : ""}

              <div class="boat-card-actions">
                <button class="btn btn-primary btn-sm" data-update-hours="${escapeHtml(b.id)}" type="button">⏱️ 엔진 아워 갱신</button>
                <button class="btn btn-outline btn-sm" data-new-log-boat="${escapeHtml(b.id)}" type="button">+ 정비 기록</button>
                <button class="btn btn-ghost btn-sm" data-edit-boat="${escapeHtml(b.id)}" type="button">정보 수정</button>
              </div>
            </article>
          `;
        })
        .join("");
    }

    // Expiries
    const expiriesEl = $("expiriesGrid");
    const expiries = [...(state.expiries || [])].sort((a, b) => {
      if (!a.date && !b.date) return 0;
      if (!a.date) return 1;
      if (!b.date) return -1;
      return a.date.localeCompare(b.date);
    });
    if (expiries.length === 0) {
      expiriesEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><strong>등록된 만기일 항목이 없습니다</strong>보트 안전검사, 무선국 검사, 보험, 면허 만료일을 등록해 보세요.</div>`;
    } else {
      expiriesEl.innerHTML = expiries
        .map((ex) => {
          const insp = evaluateInspection(ex.date);
          return `
            <div class="expiry-card">
              <div class="expiry-card-top">
                <h3 class="expiry-title">${escapeHtml(ex.title)}</h3>
                <span class="badge ${insp.badgeClass}">${escapeHtml(insp.text)}</span>
              </div>
              <div class="expiry-date">만료일: ${escapeHtml(ex.date || "무기한")}</div>
              ${ex.notes ? `<div class="expiry-notes">${escapeHtml(ex.notes)}</div>` : ""}
              <div style="margin-top:auto;display:flex;justify-content:flex-end">
                <button class="btn btn-ghost btn-sm" data-edit-expiry="${escapeHtml(ex.id)}" type="button">수정</button>
              </div>
            </div>
          `;
        })
        .join("");
    }

    // Pre-departure Checklist
    const checkedMap = state.checklist || {};
    const doneCount = PRE_DEPARTURE_CHECKLIST.filter((item) => checkedMap[item.id]).length;
    $("checklistProgressText").textContent = `${doneCount} / ${PRE_DEPARTURE_CHECKLIST.length} 완료`;

    $("preDepartureChecklist").innerHTML = PRE_DEPARTURE_CHECKLIST.map((item) => {
      const checked = Boolean(checkedMap[item.id]);
      return `
        <label class="check-item ${checked ? "checked" : ""}">
          <input type="checkbox" data-check-item="${escapeHtml(item.id)}" ${checked ? "checked" : ""}>
          <div>
            <span class="check-item-title">${escapeHtml(item.title)}</span>
            <span class="check-item-desc">${escapeHtml(item.desc)}</span>
          </div>
        </label>
      `;
    }).join("");
  }

  function renderSpecsAndNotes() {
    const query = ($("noteSearchInput").value || "").trim().toLowerCase();
    const list = (state.notes || []).filter((n) => {
      if (noteGroupFilter !== "all" && n.group !== noteGroupFilter) return false;
      if (selectedBoatId !== "all" && n.boatId && n.boatId !== selectedBoatId) return false;
      if (query) {
        const hay = `${n.title} ${n.subtitle || ""} ${n.body || ""}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    const grid = $("notesGrid");
    if (list.length === 0) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><strong>표시할 장비·기술노트가 없습니다</strong>'+ 항목 추가' 버튼으로 장비 시리얼, 연락처, 기술 메모를 추가하세요.</div>`;
      return;
    }

    grid.innerHTML = list
      .map((n) => {
        const groupLabel = NOTE_GROUP_LABELS[n.group] || "메모";
        const boat = n.boatId ? getBoatById(n.boatId) : null;
        return `
          <article class="note-card">
            <div class="note-card-head">
              <div>
                <h3 class="note-title">${escapeHtml(n.title)}</h3>
                ${n.subtitle ? `<div class="note-subtitle">${escapeHtml(n.subtitle)}</div>` : ""}
              </div>
              <span class="badge badge-neutral">${escapeHtml(groupLabel)}</span>
            </div>
            ${n.body ? `<div class="note-body">${escapeHtml(n.body)}</div>` : ""}
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto">
              <small style="color:var(--text-muted)">${boat ? "🛥️ " + escapeHtml(boat.name) : "공통 메모"}</small>
              <button class="btn btn-ghost btn-sm" data-edit-note="${escapeHtml(n.id)}" type="button">수정</button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function getSearchFilteredVoyages() {
    const query = ($("voyageSearchInput").value || "").trim().toLowerCase();
    const yearFilter = $("voyageYearFilter").value;

    return getFilteredVoyages().filter((v) => {
      if (yearFilter !== "all" && !(v.date || "").startsWith(yearFilter)) return false;
      if (query) {
        const boat = getBoatById(v.boatId);
        const hay = [
          v.code,
          v.route,
          v.crew,
          v.tide,
          v.catchSummary,
          v.notes,
          boat ? boat.name : ""
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }

  function populateVoyageYearFilter() {
    const select = $("voyageYearFilter");
    const prev = select.value || "all";
    const years = Array.from(
      new Set(
        getFilteredVoyages()
          .map((v) => (v.date || "").slice(0, 4))
          .filter((y) => /^\d{4}$/.test(y))
      )
    ).sort((a, b) => b.localeCompare(a));

    select.innerHTML =
      `<option value="all">전체 연도</option>` +
      years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}년</option>`).join("");
    select.value = years.includes(prev) ? prev : "all";
  }

  function renderVoyages() {
    populateVoyageYearFilter();
    const filtered = getSearchFilteredVoyages();

    const totalDist = filtered.reduce((acc, v) => acc + (Number(v.distanceKm) || 0), 0);
    const totalDur = filtered.reduce((acc, v) => acc + (Number(v.durationHours) || 0), 0);
    const totalFuelL = filtered.reduce((acc, v) => acc + (Number(v.fuelLiters) || 0), 0);
    const totalFuelCost = filtered.reduce((acc, v) => acc + (Number(v.fuelCost) || 0), 0);

    let effPairDist = 0;
    let effPairFuel = 0;
    filtered.forEach((v) => {
      if (Number(v.distanceKm) > 0 && Number(v.fuelLiters) > 0) {
        effPairDist += Number(v.distanceKm);
        effPairFuel += Number(v.fuelLiters);
      }
    });
    const avgEff = effPairFuel > 0 ? (effPairDist / effPairFuel).toFixed(2) : "-";

    $("voyagesSummaryBar").innerHTML = `
      <span>조회된 출항: <strong>${filtered.length}회</strong></span>
      <span>총 운항거리: <strong>${totalDist.toFixed(1).replace(/\.0$/, "")} km</strong></span>
      <span>총 운항시간: <strong>${totalDur.toFixed(1).replace(/\.0$/, "")} hr</strong></span>
      <span>총 주유량: <strong>${totalFuelL.toFixed(1).replace(/\.0$/, "")} L</strong></span>
      <span>주유 비용: <strong>${escapeHtml(formatKRW(totalFuelCost))}</strong></span>
      <span>평균 연비: <strong>${avgEff === "-" ? "-" : avgEff + " km/L"}</strong></span>
    `;

    const container = $("voyagesList");
    if (filtered.length === 0) {
      container.innerHTML = `<div class="empty-state"><strong>조건에 맞는 출항 일지가 없습니다</strong>검색어나 연도 필터를 변경하거나 '+ 새 출항 일지'를 등록하세요.</div>`;
      return;
    }

    container.innerHTML = filtered
      .map((v) => {
        const boat = getBoatById(v.boatId);
        const hasFuelCost = v.fuelCost !== null && v.fuelCost !== undefined && v.fuelCost !== "";
        const hasFuelL = v.fuelLiters !== null && v.fuelLiters !== undefined && v.fuelLiters !== "";
        const hasDist = v.distanceKm !== null && v.distanceKm !== undefined && v.distanceKm !== "";
        const hasDur = v.durationHours !== null && v.durationHours !== undefined && v.durationHours !== "";
        const hasHours = v.engineHours !== null && v.engineHours !== undefined && v.engineHours !== "";
        const eff =
          hasDist && hasFuelL && Number(v.fuelLiters) > 0
            ? (Number(v.distanceKm) / Number(v.fuelLiters)).toFixed(2) + " km/L"
            : "";

        return `
          <article class="log-card">
            <div class="log-card-header">
              <div class="log-title-wrap">
                <h3 class="log-title">
                  ${v.code ? `<span class="badge badge-info">${escapeHtml(v.code)}</span> ` : ""}
                  ${escapeHtml(v.route || "출항 기록")}
                </h3>
                <div class="log-meta-row">
                  <span>📅 ${escapeHtml(v.date)}</span>
                  ${v.timeRange ? `<span>🕒 ${escapeHtml(v.timeRange)}</span>` : ""}
                  <span>🛥️ ${escapeHtml(boat ? boat.name : "미상")}</span>
                  ${hasHours ? `<span>⏱️ ${escapeHtml(formatHours(v.engineHours))}</span>` : ""}
                  ${v.crew ? `<span>👥 ${escapeHtml(v.crew)}</span>` : ""}
                </div>
                ${v.tide ? `<div class="log-meta-row"><span>🌊 ${escapeHtml(v.tide)}</span></div>` : ""}
              </div>
              <div class="log-cost-block">
                <div class="log-total-cost">
                  ${hasDist ? `${v.distanceKm} km` : "-"} ${hasDur ? `· ${v.durationHours}h` : ""}
                </div>
                <div class="log-cost-sub">
                  ${hasFuelL ? `주유 ${v.fuelLiters}L` : "주유 미기록"}${hasFuelCost ? ` (${escapeHtml(formatKRW(v.fuelCost))})` : ""}${eff ? ` · ${eff}` : ""}
                </div>
              </div>
            </div>

            ${
              v.catchSummary || v.notes || v.rawDetail
                ? `<div class="log-details">
                    ${v.catchSummary ? `<div><strong>🎣 주요 조과:</strong> ${escapeHtml(v.catchSummary)}</div>` : ""}
                    ${v.notes ? `<div class="log-notes-pre"><strong>📝 운항 · 정비 메모:</strong> ${escapeHtml(v.notes)}</div>` : ""}
                    ${
                      v.rawDetail
                        ? `<details class="raw-detail-toggle">
                            <summary>📄 세부기록 (원본 텍스트 보기)</summary>
                            <pre class="raw-detail-pre">${escapeHtml(v.rawDetail)}</pre>
                          </details>`
                        : ""
                    }
                  </div>`
                : ""
            }

            <div class="log-card-footer">
              <button class="btn btn-ghost btn-sm" data-log-from-voyage="${escapeHtml(v.id)}" type="button">🔧 이 출항에서 정비 기록</button>
              <button class="btn btn-outline btn-sm" data-edit-voyage="${escapeHtml(v.id)}" type="button">수정 / 상세</button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function formatMetricValue(metricKey, val, compact = false) {
    const num = Number(val) || 0;
    if (metricKey === "count") return compact ? `${num}회` : `${num}회`;
    if (metricKey === "distanceKm") {
      const s = num.toFixed(1).replace(/\.0$/, "");
      return compact ? `${s}km` : `${Number(s).toLocaleString()} km`;
    }
    if (metricKey === "durationHours") {
      const s = num.toFixed(1).replace(/\.0$/, "");
      return compact ? `${s}h` : `${Number(s).toLocaleString()} hr`;
    }
    if (metricKey === "fuelLiters") {
      const s = num.toFixed(1).replace(/\.0$/, "");
      return compact ? `${s}L` : `${Number(s).toLocaleString()} L`;
    }
    if (metricKey === "fuelCost") {
      if (compact) return num >= 10000 ? `${Math.round(num / 10000)}만` : num.toLocaleString();
      return formatKRW(num);
    }
    return String(num);
  }

  function populateAnalyticsYearFilter() {
    const select = $("analyticsYearFilter");
    const prev = select.value || "all";
    const years = Array.from(
      new Set(
        getFilteredVoyages()
          .map((v) => (v.date || "").slice(0, 4))
          .filter((y) => /^\d{4}$/.test(y))
      )
    ).sort((a, b) => b.localeCompare(a));

    select.innerHTML =
      `<option value="all">전체 연도 (${years.length ? years[years.length - 1] + "~" + years[0] : "전체"})</option>` +
      years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}년</option>`).join("");
    select.value = years.includes(prev) ? prev : "all";
  }

  function renderAnalyticsTable(container, buckets, firstColLabel, drillType, totalBaseCount, showSpeciesCol = true) {
    if (!buckets || buckets.length === 0) {
      container.innerHTML = `<div class="empty-state">표시할 통계 데이터가 없습니다.</div>`;
      return;
    }

    const sumCount = buckets.reduce((acc, b) => acc + b.count, 0);
    const sumDist = buckets.reduce((acc, b) => acc + b.distanceKm, 0);
    const sumDur = buckets.reduce((acc, b) => acc + b.durationHours, 0);
    const sumFuelL = buckets.reduce((acc, b) => acc + b.fuelLiters, 0);
    const sumFuelCost = buckets.reduce((acc, b) => acc + b.fuelCost, 0);
    const sumEffDist = buckets.reduce((acc, b) => acc + b.effDist, 0);
    const sumEffFuel = buckets.reduce((acc, b) => acc + b.effFuel, 0);
    const totalEff = sumEffFuel > 0 ? (sumEffDist / sumEffFuel).toFixed(2) + " km/L" : "-";

    const rowsHtml = buckets
      .map((b) => {
        const share = totalBaseCount > 0 ? Math.round((b.count / totalBaseCount) * 100) : 0;
        const clickable = b.count > 0 ? "is-clickable" : "";
        const rowAttr = b.count > 0 ? `data-drill-type="${escapeHtml(drillType)}" data-drill-key="${escapeHtml(b.key)}"` : "";
        return `
          <tr class="${clickable}" ${rowAttr}>
            <td><strong>${escapeHtml(b.label)}</strong></td>
            <td>${b.count}회 <span style="color:var(--text-muted);font-size:0.76rem">(${share}%)</span></td>
            <td>${b.distanceKm > 0 ? b.distanceKm.toFixed(1).replace(/\.0$/, "") + " km" : "-"}</td>
            <td>${b.durationHours > 0 ? b.durationHours.toFixed(1).replace(/\.0$/, "") + " hr" : "-"}</td>
            <td>${b.fuelLiters > 0 ? b.fuelLiters.toFixed(1).replace(/\.0$/, "") + " L" : "-"}</td>
            <td>${b.fuelCost > 0 ? escapeHtml(formatKRW(b.fuelCost)) : "-"}</td>
            <td>${b.avgEfficiency ? b.avgEfficiency + " km/L" : "-"}</td>
            ${showSpeciesCol ? `<td class="col-left" style="color:var(--text-muted);font-size:0.79rem">${escapeHtml(b.topSpeciesText || "-")}</td>` : ""}
          </tr>
        `;
      })
      .join("");

    const footerHtml =
      drillType === "species"
        ? `<tfoot><tr>
            <td>기준 전체 출항</td>
            <td>${totalBaseCount}회 (누적 언급 ${sumCount}건)</td>
            <td colspan="${showSpeciesCol ? 6 : 5}" style="text-align:right;color:var(--text-muted);font-weight:500">행을 클릭하면 해당 어종이 언급된 출항 일지를 볼 수 있습니다.</td>
          </tr></tfoot>`
        : `<tfoot><tr>
            <td>합계</td>
            <td>${sumCount}회</td>
            <td>${sumDist.toFixed(1).replace(/\.0$/, "")} km</td>
            <td>${sumDur.toFixed(1).replace(/\.0$/, "")} hr</td>
            <td>${sumFuelL.toFixed(1).replace(/\.0$/, "")} L</td>
            <td>${escapeHtml(formatKRW(sumFuelCost))}</td>
            <td>${totalEff}</td>
            ${showSpeciesCol ? `<td class="col-left"></td>` : ""}
          </tr></tfoot>`;

    container.innerHTML = `
      <table class="analytics-table">
        <thead>
          <tr>
            <th>${escapeHtml(firstColLabel)}</th>
            <th>출항 횟수</th>
            <th>운항거리</th>
            <th>운항시간</th>
            <th>주유량</th>
            <th>주유비용</th>
            <th>평균 연비</th>
            ${showSpeciesCol ? `<th class="col-left">주요 언급 어종</th>` : ""}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        ${footerHtml}
      </table>
    `;
  }

  function renderVoyageAnalytics() {
    populateAnalyticsYearFilter();
    const yearVal = $("analyticsYearFilter").value;
    const metricKey = $("analyticsMetricSelect").value;

    const voyages = getFilteredVoyages().filter(
      (v) => yearVal === "all" || (v.date || "").startsWith(yearVal)
    );

    const totalDist = voyages.reduce((acc, v) => acc + (Number(v.distanceKm) || 0), 0);
    const totalDur = voyages.reduce((acc, v) => acc + (Number(v.durationHours) || 0), 0);
    const totalFuelL = voyages.reduce((acc, v) => acc + (Number(v.fuelLiters) || 0), 0);
    const totalFuelCost = voyages.reduce((acc, v) => acc + (Number(v.fuelCost) || 0), 0);

    let effDist = 0;
    let effFuel = 0;
    voyages.forEach((v) => {
      if (Number(v.distanceKm) > 0 && Number(v.fuelLiters) > 0) {
        effDist += Number(v.distanceKm);
        effFuel += Number(v.fuelLiters);
      }
    });
    const avgEff = effFuel > 0 ? (effDist / effFuel).toFixed(2) + " km/L" : "-";

    const monthBuckets =
      analyticsCalMode === "lunar"
        ? aggregateVoyagesByLunarMonth(voyages)
        : aggregateVoyagesBySolarMonth(voyages);
    const speciesBuckets = aggregateVoyagesBySpecies(voyages);
    const matrix = aggregateMonthlySpeciesMatrix(voyages, analyticsCalMode);

    lastAnalyticsBuckets = {
      month: monthBuckets,
      species: speciesBuckets,
      matrix
    };

    // Populate species selector for monthly trend chart
    const spSelect = $("analyticsSpeciesSelect");
    const prevSp = spSelect.value;
    if (matrix.rows.length === 0) {
      spSelect.innerHTML = `<option value="">어종 데이터 없음</option>`;
    } else {
      spSelect.innerHTML = matrix.rows
        .map((r) => `<option value="${escapeHtml(r.species)}">${escapeHtml(r.species)} (${r.totalCount}회)</option>`)
        .join("");
      const exists = matrix.rows.some((r) => r.species === prevSp);
      spSelect.value = exists ? prevSp : matrix.rows[0].species;
    }

    const topMonth = [...monthBuckets].sort((a, b) => b.count - a.count)[0];
    const topSpecies = speciesBuckets.find((s) => s.key !== "기타/미언급");
    const speciesTotalCount = matrix.rows.length;

    $("analyticsKpis").innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">분석 대상 출항 횟수</span>
        <strong class="kpi-value">${voyages.length}회</strong>
        <span class="kpi-sub">최다 출조 월: ${topMonth && topMonth.count > 0 ? `${escapeHtml(topMonth.label)} (${topMonth.count}회)` : "-"}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">누적 운항거리 · 시간</span>
        <strong class="kpi-value">${totalDist.toFixed(1).replace(/\.0$/, "")} km · ${totalDur.toFixed(1).replace(/\.0$/, "")} hr</strong>
        <span class="kpi-sub">회당 평균 ${voyages.length > 0 ? (totalDist / voyages.length).toFixed(1) : 0} km</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">누적 주유량 · 비용</span>
        <strong class="kpi-value">${totalFuelL.toFixed(1).replace(/\.0$/, "")} L · ${escapeHtml(formatKRW(totalFuelCost))}</strong>
        <span class="kpi-sub">평균 연비 ${avgEff}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">대표 어종 · 기록 어종 수</span>
        <strong class="kpi-value">${topSpecies ? escapeHtml(topSpecies.label) : "-"} · ${speciesTotalCount}종</strong>
        <span class="kpi-sub">${topSpecies ? `${topSpecies.label} ${topSpecies.count}회 출항 언급` : "어종 언급 없음"}</span>
      </div>
    `;

    const fmt = (v, compact) => formatMetricValue(metricKey, v, compact);
    renderMetricBarChart($("analyticsMonthChart"), monthBuckets, metricKey, fmt, "#0284c7");
    renderAnalyticsTable(
      $("analyticsMonthTable"),
      monthBuckets,
      analyticsCalMode === "lunar" ? "음력 월" : "양력 월",
      "month",
      voyages.length,
      true
    );

    // Selected Species Monthly Chart
    const activeSpeciesName = spSelect.value;
    const activeRow = matrix.rows.find((r) => r.species === activeSpeciesName);
    if (!activeRow) {
      $("analyticsSpeciesMonthChart").innerHTML = `<div class="empty-state" style="width:100%">표시할 월별 어종 데이터가 없습니다.</div>`;
    } else {
      const spMonthBuckets = activeRow.cells.map((c) => ({
        key: String(c.month),
        label: c.label,
        count: c.count,
        distanceKm: c.distanceKm,
        durationHours: c.durationHours,
        fuelLiters: c.fuelLiters,
        fuelCost: c.fuelCost
      }));
      renderMetricBarChart($("analyticsSpeciesMonthChart"), spMonthBuckets, metricKey, fmt, "#0d9488");
    }

    // Monthly Species Heatmap Matrix Table
    renderMonthlySpeciesMatrix($("analyticsMonthSpeciesMatrix"), matrix);

    renderHorizontalBarChart($("analyticsSpeciesChart"), speciesBuckets, metricKey, fmt, "#6366f1");
    renderAnalyticsTable(
      $("analyticsSpeciesTable"),
      speciesBuckets,
      "어종",
      "species",
      voyages.length,
      false
    );
  }

  function renderMonthlySpeciesMatrix(container, matrix) {
    if (!matrix || !matrix.rows || matrix.rows.length === 0) {
      container.innerHTML = `<div class="empty-state">표시할 월별 어종 데이터가 없습니다.</div>`;
      return;
    }

    const maxCnt = Math.max(1, matrix.maxCellCount || 1);
    const headerCols = matrix.months
      .map((m) => `<th>${escapeHtml(m.label)}</th>`)
      .join("");

    const bodyRows = matrix.rows
      .map((row) => {
        const cellsHtml = row.cells
          .map((cell) => {
            if (cell.count === 0) {
              return `<td class="matrix-cell-empty">-</td>`;
            }
            const intensity = Math.min(1, cell.count / maxCnt);
            const alpha = (0.12 + intensity * 0.52).toFixed(2);
            const textColor = intensity > 0.65 ? "#ffffff" : "var(--text)";
            return `
              <td class="matrix-cell-btn"
                data-matrix-species="${escapeHtml(row.species)}"
                data-matrix-month="${cell.month}"
                style="background:rgba(2, 132, 199, ${alpha});color:${textColor}"
                title="${escapeHtml(row.species)} · ${escapeHtml(cell.label)}: ${cell.count}회 출항 (클릭 시 상세)">
                ${cell.count}
              </td>
            `;
          })
          .join("");

        return `
          <tr>
            <td class="is-clickable" data-species-drill="${escapeHtml(row.species)}" title="클릭해 ${escapeHtml(row.species)} 전체 일지 보기">${escapeHtml(row.species)}</td>
            ${cellsHtml}
            <td><strong>${row.totalCount}회</strong></td>
          </tr>
        `;
      })
      .join("");

    container.innerHTML = `
      <table class="matrix-table">
        <thead>
          <tr>
            <th>어종 \\ 월</th>
            ${headerCols}
            <th>합계</th>
          </tr>
        </thead>
        <tbody>${bodyRows}</tbody>
      </table>
    `;
  }

  function openMatrixDrilldown(speciesName, monthNum) {
    const row = (lastAnalyticsBuckets.matrix.rows || []).find((r) => r.species === speciesName);
    if (!row) return;
    const cell = row.cells.find((c) => c.month === Number(monthNum));
    if (!cell || !cell.voyageIds.length) return;

    const voyageMap = Object.fromEntries((state.voyages || []).map((v) => [v.id, v]));
    const items = cell.voyageIds
      .map((id) => voyageMap[id])
      .filter(Boolean)
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    const prefix = analyticsCalMode === "lunar" ? "음력" : "양력";
    $("analyticsDrillTitle").textContent = `[${prefix} ${cell.label} · ${speciesName}] — ${items.length}회 출항`;
    $("analyticsDrillList").innerHTML = items
      .map((v) => {
        const dist = v.distanceKm !== null && v.distanceKm !== undefined ? `${v.distanceKm}km` : "";
        const dur = v.durationHours !== null && v.durationHours !== undefined ? `${v.durationHours}h` : "";
        const fuel = v.fuelLiters !== null && v.fuelLiters !== undefined ? `${v.fuelLiters}L` : "";
        const meta = [v.date, v.tide, dist, dur, fuel].filter(Boolean).join(" · ");
        return `
          <div class="alert-row">
            <div class="alert-row-main">
              <div class="alert-row-title">
                ${v.code ? `<span class="badge badge-info">${escapeHtml(v.code)}</span>` : ""}
                <span>${escapeHtml(v.route || "출항")}</span>
                ${v.catchSummary ? `<span class="badge badge-neutral">${escapeHtml(v.catchSummary)}</span>` : ""}
              </div>
              <div class="alert-row-meta">${escapeHtml(meta)}</div>
            </div>
            <button class="btn btn-outline btn-sm" data-edit-voyage="${escapeHtml(v.id)}" type="button">일지 열기</button>
          </div>
        `;
      })
      .join("");

    openModal("analyticsDrillModal");
  }

  function openAnalyticsDrilldown(drillType, drillKey) {
    const list = lastAnalyticsBuckets[drillType] || [];
    const bucket = list.find((b) => b.key === drillKey);
    if (!bucket || !bucket.voyageIds || bucket.voyageIds.length === 0) return;

    const voyageMap = Object.fromEntries((state.voyages || []).map((v) => [v.id, v]));
    const items = bucket.voyageIds
      .map((id) => voyageMap[id])
      .filter(Boolean)
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    const prefix =
      drillType === "month"
        ? analyticsCalMode === "lunar"
          ? "음력 월별"
          : "양력 월별"
        : "어종별";

    $("analyticsDrillTitle").textContent = `[${prefix}] ${bucket.label} — ${items.length}회 출항`;
    $("analyticsDrillList").innerHTML = items
      .map((v) => {
        const dist = v.distanceKm !== null && v.distanceKm !== undefined ? `${v.distanceKm}km` : "";
        const dur = v.durationHours !== null && v.durationHours !== undefined ? `${v.durationHours}h` : "";
        const fuel = v.fuelLiters !== null && v.fuelLiters !== undefined ? `${v.fuelLiters}L` : "";
        const meta = [v.date, v.tide, dist, dur, fuel].filter(Boolean).join(" · ");
        return `
          <div class="alert-row">
            <div class="alert-row-main">
              <div class="alert-row-title">
                ${v.code ? `<span class="badge badge-info">${escapeHtml(v.code)}</span>` : ""}
                <span>${escapeHtml(v.route || "출항")}</span>
                ${v.catchSummary ? `<span class="badge badge-neutral">${escapeHtml(v.catchSummary)}</span>` : ""}
              </div>
              <div class="alert-row-meta">${escapeHtml(meta)}</div>
            </div>
            <button class="btn btn-outline btn-sm" data-edit-voyage="${escapeHtml(v.id)}" type="button">일지 열기</button>
          </div>
        `;
      })
      .join("");

    openModal("analyticsDrillModal");
  }

  function formatMaintMetricValue(metricKey, val, compact = false) {
    const num = Number(val) || 0;
    if (metricKey === "count") return `${num}건`;
    if (compact) return num >= 10000 ? `${Math.round(num / 10000)}만` : num > 0 ? num.toLocaleString() : "";
    return formatKRW(num);
  }

  function populateMaintYearFilter() {
    const select = $("maintYearFilter");
    const prev = select.value || "all";
    const years = Array.from(
      new Set(
        getFilteredLogs()
          .map((l) => (l.date || "").slice(0, 4))
          .filter((y) => /^\d{4}$/.test(y))
      )
    ).sort((a, b) => b.localeCompare(a));

    select.innerHTML =
      `<option value="all">전체 연도 (${years.length ? years[years.length - 1] + "~" + years[0] : "전체"})</option>` +
      years.map((y) => `<option value="${escapeHtml(y)}">${escapeHtml(y)}년</option>`).join("");
    select.value = years.includes(prev) ? prev : "all";
  }

  function renderMaintPeriodTable(container, buckets, firstColLabel, totalBaseCount) {
    if (!buckets || buckets.length === 0) {
      container.innerHTML = `<div class="empty-state">표시할 정비 데이터가 없습니다.</div>`;
      return;
    }

    const sumCount = buckets.reduce((a, b) => a + b.count, 0);
    const sumDiy = buckets.reduce((a, b) => a + b.diyCount, 0);
    const sumShop = buckets.reduce((a, b) => a + b.shopCount, 0);
    const sumParts = buckets.reduce((a, b) => a + b.partsCost, 0);
    const sumLabor = buckets.reduce((a, b) => a + b.laborCost, 0);
    const sumTotal = buckets.reduce((a, b) => a + b.totalCost, 0);
    const avgAll = sumCount > 0 ? Math.round(sumTotal / sumCount) : 0;

    const rowsHtml = buckets
      .map((b) => {
        const share = totalBaseCount > 0 ? Math.round((b.count / totalBaseCount) * 100) : 0;
        const clickable = b.count > 0 ? "is-clickable" : "";
        const attr = b.count > 0 ? `data-maint-drill-type="period" data-maint-drill-key="${escapeHtml(b.key)}"` : "";
        return `
          <tr class="${clickable}" ${attr}>
            <td><strong>${escapeHtml(b.label)}</strong></td>
            <td>${b.count}건 <span style="color:var(--text-muted);font-size:0.76rem">(${share}%)</span></td>
            <td>${b.diyCount} / ${b.shopCount}</td>
            <td>${b.partsCost > 0 ? escapeHtml(formatKRW(b.partsCost)) : "-"}</td>
            <td>${b.laborCost > 0 ? escapeHtml(formatKRW(b.laborCost)) : "-"}</td>
            <td><strong>${b.totalCost > 0 ? escapeHtml(formatKRW(b.totalCost)) : "-"}</strong></td>
            <td>${b.avgCost > 0 ? escapeHtml(formatKRW(b.avgCost)) : "-"}</td>
            <td class="col-left" style="color:var(--text-muted);font-size:0.79rem">${escapeHtml(b.topCategoriesText || "-")}</td>
          </tr>
        `;
      })
      .join("");

    container.innerHTML = `
      <table class="analytics-table">
        <thead>
          <tr>
            <th>${escapeHtml(firstColLabel)}</th>
            <th>정비 건수</th>
            <th>자가 / 업체</th>
            <th>부품비</th>
            <th>공임비</th>
            <th>총 비용</th>
            <th>건당 평균</th>
            <th class="col-left">주요 정비 분야</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td>합계</td>
            <td>${sumCount}건</td>
            <td>${sumDiy} / ${sumShop}</td>
            <td>${escapeHtml(formatKRW(sumParts))}</td>
            <td>${escapeHtml(formatKRW(sumLabor))}</td>
            <td>${escapeHtml(formatKRW(sumTotal))}</td>
            <td>${escapeHtml(formatKRW(avgAll))}</td>
            <td class="col-left"></td>
          </tr>
        </tfoot>
      </table>
    `;
  }

  function renderMaintCategoryTable(container, buckets, totalBaseCount, totalBaseCost) {
    if (!buckets || buckets.length === 0) {
      container.innerHTML = `<div class="empty-state">표시할 분야별 정비 데이터가 없습니다.</div>`;
      return;
    }

    const sumCount = buckets.reduce((a, b) => a + b.count, 0);
    const sumDiy = buckets.reduce((a, b) => a + b.diyCount, 0);
    const sumShop = buckets.reduce((a, b) => a + b.shopCount, 0);
    const sumParts = buckets.reduce((a, b) => a + b.partsCost, 0);
    const sumLabor = buckets.reduce((a, b) => a + b.laborCost, 0);
    const sumTotal = buckets.reduce((a, b) => a + b.totalCost, 0);
    const avgAll = sumCount > 0 ? Math.round(sumTotal / sumCount) : 0;

    const rowsHtml = buckets
      .map((b) => {
        const cntPct = totalBaseCount > 0 ? Math.round((b.count / totalBaseCount) * 100) : 0;
        const costPct = totalBaseCost > 0 ? Math.round((b.totalCost / totalBaseCost) * 100) : 0;
        return `
          <tr class="is-clickable" data-maint-drill-type="category" data-maint-drill-key="${escapeHtml(b.key)}">
            <td>
              <span class="legend-dot" style="display:inline-block;background:${b.color};margin-right:6px;vertical-align:middle"></span>
              <strong>${escapeHtml(b.label)}</strong>
            </td>
            <td>${b.count}건 <span style="color:var(--text-muted);font-size:0.76rem">(${cntPct}%)</span></td>
            <td>${b.diyCount} / ${b.shopCount}</td>
            <td>${b.partsCost > 0 ? escapeHtml(formatKRW(b.partsCost)) : "-"}</td>
            <td>${b.laborCost > 0 ? escapeHtml(formatKRW(b.laborCost)) : "-"}</td>
            <td><strong>${escapeHtml(formatKRW(b.totalCost))}</strong> <span style="color:var(--text-muted);font-size:0.76rem">(${costPct}%)</span></td>
            <td>${b.avgCost > 0 ? escapeHtml(formatKRW(b.avgCost)) : "-"}</td>
          </tr>
        `;
      })
      .join("");

    container.innerHTML = `
      <table class="analytics-table">
        <thead>
          <tr>
            <th>정비 분야</th>
            <th>건수</th>
            <th>자가 / 업체</th>
            <th>부품비</th>
            <th>공임비</th>
            <th>총 비용</th>
            <th>건당 평균</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr>
            <td>합계</td>
            <td>${sumCount}건</td>
            <td>${sumDiy} / ${sumShop}</td>
            <td>${escapeHtml(formatKRW(sumParts))}</td>
            <td>${escapeHtml(formatKRW(sumLabor))}</td>
            <td>${escapeHtml(formatKRW(sumTotal))}</td>
            <td>${escapeHtml(formatKRW(avgAll))}</td>
          </tr>
        </tfoot>
      </table>
    `;
  }

  function renderMaintMatrix(container, matrix, metricKey) {
    if (!matrix || !matrix.rows || matrix.rows.length === 0) {
      container.innerHTML = `<div class="empty-state">표시할 정비 매트릭스 데이터가 없습니다.</div>`;
      return;
    }

    const isCount = metricKey === "count";
    const maxVal = isCount ? Math.max(1, matrix.maxCellCount) : Math.max(1, matrix.maxCellCost);
    const headerCols = matrix.periods.map((p) => `<th>${escapeHtml(p.label)}</th>`).join("");

    const bodyRows = matrix.rows
      .map((row) => {
        const cellsHtml = row.cells
          .map((cell) => {
            const val = Number(cell[metricKey]) || 0;
            if (cell.count === 0) {
              return `<td class="matrix-cell-empty">-</td>`;
            }
            const intensityVal = isCount ? cell.count : cell.totalCost;
            const intensity = Math.min(1, intensityVal / maxVal);
            const alpha = (0.12 + intensity * 0.52).toFixed(2);
            const textColor = intensity > 0.65 ? "#ffffff" : "var(--text)";
            const displayVal = isCount
              ? `${cell.count}`
              : val >= 10000
              ? `${Math.round(val / 10000)}만`
              : val > 0
              ? val.toLocaleString()
              : `${cell.count}건`;
            return `
              <td class="matrix-cell-btn"
                data-maint-matrix-cat="${escapeHtml(row.categoryId)}"
                data-maint-matrix-period="${escapeHtml(cell.periodKey)}"
                style="background:rgba(2, 132, 199, ${alpha});color:${textColor}"
                title="${escapeHtml(row.label)} · ${escapeHtml(cell.label)}: ${cell.count}건 / ${escapeHtml(formatKRW(cell.totalCost))} (클릭 시 상세)">
                ${escapeHtml(displayVal)}
              </td>
            `;
          })
          .join("");

        return `
          <tr>
            <td class="is-clickable" data-maint-cat-drill="${escapeHtml(row.categoryId)}">
              <span class="legend-dot" style="display:inline-block;background:${row.color};margin-right:6px;vertical-align:middle"></span>
              ${escapeHtml(row.label)}
            </td>
            ${cellsHtml}
            <td><strong>${row.totalCount}건 · ${escapeHtml(row.totalCost >= 10000 ? Math.round(row.totalCost / 10000) + "만" : formatKRW(row.totalCost))}</strong></td>
          </tr>
        `;
      })
      .join("");

    container.innerHTML = `
      <table class="matrix-table">
        <thead>
          <tr>
            <th>정비 분야 \\ 기간</th>
            ${headerCols}
            <th>합계</th>
          </tr>
        </thead>
        <tbody>${bodyRows}</tbody>
      </table>
    `;
  }

  function renderMaintenanceAnalytics() {
    populateMaintYearFilter();
    const yearVal = $("maintYearFilter").value;
    const typeVal = $("maintTypeFilter").value;
    const metricKey = $("maintMetricSelect").value;

    const logs = getFilteredLogs().filter((l) => {
      if (yearVal !== "all" && !(l.date || "").startsWith(yearVal)) return false;
      if (typeVal !== "all" && l.serviceType !== typeVal) return false;
      return true;
    });

    const totalParts = logs.reduce((a, l) => a + (Number(l.partsCost) || 0), 0);
    const totalLabor = logs.reduce((a, l) => a + (Number(l.laborCost) || 0), 0);
    const totalAll = totalParts + totalLabor;
    const diyCount = logs.filter((l) => l.serviceType === "diy").length;
    const shopCount = logs.length - diyCount;

    const maxLog = [...logs].sort(
      (a, b) =>
        (Number(b.partsCost) || 0) + (Number(b.laborCost) || 0) -
        ((Number(a.partsCost) || 0) + (Number(a.laborCost) || 0))
    )[0];
    const maxLogCost = maxLog ? (Number(maxLog.partsCost) || 0) + (Number(maxLog.laborCost) || 0) : 0;

    const periodBuckets =
      maintTimeMode === "year"
        ? aggregateMaintenanceByYear(logs)
        : aggregateMaintenanceByMonth(logs);
    const categoryBuckets = aggregateMaintenanceByCategory(logs);
    const matrix = aggregateMaintenanceMatrix(logs, maintTimeMode);

    lastMaintAnalytics = {
      period: periodBuckets,
      category: categoryBuckets,
      matrix
    };

    const catSelect = $("maintCategorySelect");
    const prevCat = catSelect.value;
    if (matrix.rows.length === 0) {
      catSelect.innerHTML = `<option value="">정비 분야 없음</option>`;
    } else {
      catSelect.innerHTML = matrix.rows
        .map((r) => `<option value="${escapeHtml(r.categoryId)}">${escapeHtml(r.label)} (${r.totalCount}건)</option>`)
        .join("");
      const exists = matrix.rows.some((r) => r.categoryId === prevCat);
      catSelect.value = exists ? prevCat : matrix.rows[0].categoryId;
    }

    const topCountCat = [...categoryBuckets].sort((a, b) => b.count - a.count)[0];
    const topCostCat = categoryBuckets[0];

    $("maintAnalyticsKpis").innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">분석 대상 정비 건수</span>
        <strong class="kpi-value">${logs.length}건</strong>
        <span class="kpi-sub">자가정비 ${diyCount}건 · 업체정비 ${shopCount}건</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">누적 정비 비용</span>
        <strong class="kpi-value">${escapeHtml(formatKRW(totalAll))}</strong>
        <span class="kpi-sub">부품 ${escapeHtml(formatKRW(totalParts))} · 공임 ${escapeHtml(formatKRW(totalLabor))}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">건당 평균 비용</span>
        <strong class="kpi-value">${escapeHtml(formatKRW(logs.length > 0 ? Math.round(totalAll / logs.length) : 0))}</strong>
        <span class="kpi-sub">${maxLog ? `최고 단건: ${escapeHtml(formatKRW(maxLogCost))}` : "데이터 없음"}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">최다 건수 · 최대 지출 분야</span>
        <strong class="kpi-value">${topCostCat ? escapeHtml(topCostCat.label) : "-"}</strong>
        <span class="kpi-sub">${topCountCat ? `최다 빈도: ${escapeHtml(topCountCat.label)} (${topCountCat.count}건)` : "데이터 없음"}</span>
      </div>
    `;

    const fmt = (v, compact) => formatMaintMetricValue(metricKey, v, compact);
    renderMetricBarChart($("maintPeriodChart"), periodBuckets, metricKey, fmt, "#0284c7");
    renderMaintPeriodTable(
      $("maintPeriodTable"),
      periodBuckets,
      maintTimeMode === "year" ? "연도" : "월",
      logs.length
    );

    renderHorizontalBarChart(
      $("maintCategoryChart"),
      categoryBuckets,
      metricKey,
      fmt,
      "#0284c7",
      "data-maint-cat-drill"
    );
    renderMaintCategoryTable($("maintCategoryTable"), categoryBuckets, logs.length, totalAll);

    const activeCatId = catSelect.value;
    const activeRow = matrix.rows.find((r) => r.categoryId === activeCatId);
    if (!activeRow) {
      $("maintCategoryPeriodChart").innerHTML = `<div class="empty-state" style="width:100%">표시할 분야별 정비 데이터가 없습니다.</div>`;
    } else {
      const catPeriodBuckets = activeRow.cells.map((c) => ({
        key: c.periodKey,
        label: c.label,
        count: c.count,
        partsCost: c.partsCost,
        laborCost: c.laborCost,
        totalCost: c.totalCost
      }));
      renderMetricBarChart($("maintCategoryPeriodChart"), catPeriodBuckets, metricKey, fmt, activeRow.color || "#0d9488");
    }

    renderMaintMatrix($("maintPeriodCategoryMatrix"), matrix, metricKey);
  }

  function openMaintDrilldown(logIds, titleText) {
    if (!logIds || logIds.length === 0) return;
    const logMap = Object.fromEntries(state.logs.map((l) => [l.id, l]));
    const items = logIds
      .map((id) => logMap[id])
      .filter(Boolean)
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    $("analyticsDrillTitle").textContent = `${titleText} — ${items.length}건`;
    $("analyticsDrillList").innerHTML = items
      .map((l) => {
        const cat = getCategoryInfo(l.category);
        const total = (Number(l.partsCost) || 0) + (Number(l.laborCost) || 0);
        const hrsText =
          l.engineHours !== null && l.engineHours !== undefined && l.engineHours !== ""
            ? formatHours(l.engineHours)
            : "";
        const meta = [l.date, hrsText, l.serviceType === "diy" ? "자가정비" : l.provider || "업체정비", formatKRW(total)]
          .filter(Boolean)
          .join(" · ");
        return `
          <div class="alert-row">
            <div class="alert-row-main">
              <div class="alert-row-title">
                <span class="badge badge-neutral">${escapeHtml(cat.label)}</span>
                <span>${escapeHtml(l.title)}</span>
              </div>
              <div class="alert-row-meta">${escapeHtml(meta)}</div>
            </div>
            <button class="btn btn-outline btn-sm" data-edit-log="${escapeHtml(l.id)}" type="button">상세 열기</button>
          </div>
        `;
      })
      .join("");

    openModal("analyticsDrillModal");
  }

  function getSelectedRawDoc() {
    const docs = state.rawDocs || [];
    if (docs.length === 0) return null;
    let doc = docs.find((d) => d.id === selectedRawDocId);
    if (!doc) {
      doc = docs[0];
      selectedRawDocId = doc.id;
    }
    return doc;
  }

  function renderRawDocSearchHits() {
    const doc = getSelectedRawDoc();
    const hitsBox = $("rawDocSearchHits");
    const q = ($("rawDocSearchInput").value || "").trim().toLowerCase();
    if (!doc || !q) {
      hitsBox.hidden = true;
      hitsBox.innerHTML = "";
      return;
    }
    const lines = String(doc.content || "").split(/\r?\n/);
    const hits = [];
    lines.forEach((line, i) => {
      if (line.toLowerCase().includes(q)) {
        hits.push(`<div><strong>${i + 1}행:</strong> ${escapeHtml(line.trim())}</div>`);
      }
    });
    hitsBox.hidden = false;
    hitsBox.innerHTML = hits.length
      ? `<div><strong>검색 결과 ${hits.length}건</strong> (최대 40건 표시)</div>` + hits.slice(0, 40).join("")
      : `<div>일치하는 내용이 없습니다.</div>`;
  }

  function renderRawRecordsView() {
    const boatSelect = $("rawImportBoat");
    const prevBoat = boatSelect.value;
    boatSelect.innerHTML = state.boats.length
      ? state.boats.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join("")
      : `<option value="">등록된 보트 없음</option>`;
    if (prevBoat && state.boats.some((b) => b.id === prevBoat)) {
      boatSelect.value = prevBoat;
    } else if (selectedBoatId !== "all" && state.boats.some((b) => b.id === selectedBoatId)) {
      boatSelect.value = selectedBoatId;
    }

    const docs = state.rawDocs || [];
    const tabs = $("rawDocTabs");
    if (docs.length === 0) {
      tabs.innerHTML = `<span style="color:var(--text-muted);font-size:0.84rem">보관된 원본 문서가 없습니다.</span>`;
      $("rawDocMeta").innerHTML = "";
      $("rawDocEditor").value = "";
      $("rawDocSearchHits").hidden = true;
      return;
    }

    const activeDoc = getSelectedRawDoc();
    tabs.innerHTML = docs
      .map(
        (d) => `<button class="pill ${d.id === activeDoc.id ? "active" : ""}" data-raw-doc="${escapeHtml(d.id)}" type="button">${escapeHtml(d.title)}</button>`
      )
      .join("");

    const content = activeDoc.content || "";
    const lineCount = content ? content.split(/\r?\n/).length : 0;
    const blockCount = activeDoc.docType === "voyage"
      ? (content.match(/^■\s*/gm) || []).length
      : (content.match(/^\d+[.,]\s+\d{2}\s*\.\s*\d/gm) || []).length;
    const unitLabel = activeDoc.docType === "voyage" ? "출항 블록" : "정비 항목";

    $("rawDocMeta").innerHTML = `
      <span>파일명: <strong>${escapeHtml(activeDoc.fileName || `${activeDoc.title}.txt`)}</strong></span>
      <span>총 ${lineCount.toLocaleString()}줄 · 약 ${blockCount}개 ${unitLabel} · ${(content.length / 1024).toFixed(1)} KB</span>
    `;
    $("rawDocEditor").value = content;
    renderRawDocSearchHits();
  }

  function renderRawPreviewArea(preview) {
    const area = $("rawPreviewArea");
    if (!preview) {
      area.innerHTML = "";
      return;
    }
    const { voyages, logs } = preview;
    const total = voyages.length + logs.length;
    if (total === 0) {
      area.innerHTML = `<div class="raw-preview-summary"><span>인식된 출항일지 또는 정비내역 블록이 없습니다. <code>■ 번호. 날짜...</code> 또는 <code>번호. 날짜...</code> 양식으로 입력해 주세요.</span></div>`;
      return;
    }

    const newVoy = voyages.filter((x) => !x.isDuplicate).length;
    const newLog = logs.filter((x) => !x.isDuplicate).length;

    const voyCards = voyages
      .map((entry, idx) => {
        const v = entry.item;
        const checked = !entry.isDuplicate ? "checked" : "";
        return `
          <div class="raw-preview-item ${entry.isDuplicate ? "is-duplicate" : ""}">
            <div class="raw-preview-head">
              <label class="raw-preview-check">
                <input type="checkbox" data-preview-voy="${idx}" ${checked}>
                <span>⚓ [출항 일지] ${escapeHtml(v.code || "")} ${escapeHtml(v.date || "날짜 미인식")} · ${escapeHtml(v.route || "코스 미기록")}</span>
              </label>
              <div>
                ${entry.isDuplicate ? `<span class="badge badge-warn">중복 가능 (건너뜀)</span>` : `<span class="badge badge-ok">신규 등록</span>`}
              </div>
            </div>
            <div class="alert-row-meta">
              ${v.distanceKm !== null ? `${v.distanceKm}km` : "-"} · ${v.durationHours !== null ? `${v.durationHours}h` : "-"} · ${v.engineHours !== null ? `${v.engineHours}h` : "-"} · ${v.fuelLiters !== null ? `주유 ${v.fuelLiters}L (${formatKRW(v.fuelCost || 0)})` : "주유 미기록"}
              ${v.catchSummary ? ` · 조과: ${escapeHtml(v.catchSummary)}` : ""}
            </div>
          </div>
        `;
      })
      .join("");

    const logCards = logs
      .map((entry, idx) => {
        const l = entry.item;
        const cat = getCategoryInfo(l.category);
        const totalCost = (Number(l.partsCost) || 0) + (Number(l.laborCost) || 0);
        const checked = !entry.isDuplicate ? "checked" : "";
        return `
          <div class="raw-preview-item ${entry.isDuplicate ? "is-duplicate" : ""}">
            <div class="raw-preview-head">
              <label class="raw-preview-check">
                <input type="checkbox" data-preview-log="${idx}" ${checked}>
                <span>🔧 [${entry.docTarget === "voyage" ? "출항 연계 정비" : "정비 내역"}] ${escapeHtml(l.date || "날짜 미인식")} · ${escapeHtml(l.title)}</span>
              </label>
              <div>
                <span class="badge badge-neutral">${escapeHtml(cat.label)}</span>
                ${entry.isDuplicate ? `<span class="badge badge-warn">중복 가능 (건너뜀)</span>` : `<span class="badge badge-ok">신규 등록</span>`}
              </div>
            </div>
            <div class="alert-row-meta">
              ${l.serviceType === "shop" ? "전문업체" : "자가정비"}${l.provider ? ` (${escapeHtml(l.provider)})` : ""} · ${l.engineHours !== null ? `${l.engineHours}h · ` : ""}비용 ${escapeHtml(formatKRW(totalCost))}
              ${l.notes ? ` · ${escapeHtml(l.notes.slice(0, 90))}` : ""}
            </div>
          </div>
        `;
      })
      .join("");

    area.innerHTML = `
      <div class="raw-preview-summary">
        <span><strong>변환 미리보기:</strong> 출항 일지 ${voyages.length}건(신규 ${newVoy}건) · 정비 내역 ${logs.length}건(신규 ${newLog}건)</span>
        <span style="color:var(--text-muted);font-size:0.8rem">체크된 항목만 추가되며, 중복 항목도 체크하면 추가할 수 있습니다.</span>
      </div>
      <div class="raw-preview-list">
        ${voyCards}
        ${logCards}
      </div>
    `;
  }

  function appendRawSnippetToArchive(docTarget, yearStr, snippet) {
    const cleanSnippet = String(snippet || "").trim();
    if (!cleanSnippet) return false;
    state.rawDocs = state.rawDocs || [];
    let targetDoc = null;

    if (docTarget === "maintenance") {
      targetDoc = state.rawDocs.find((d) => d.docType === "maintenance");
      if (!targetDoc) {
        targetDoc = {
          id: "raw_maint_24plus",
          title: "정비내역 원본",
          docType: "maintenance",
          year: "all",
          fileName: "나우테스호_정비내역.txt",
          updatedAt: new Date().toISOString().slice(0, 10),
          content: ""
        };
        state.rawDocs.unshift(targetDoc);
      }
    } else {
      const yr = String(yearStr || new Date().getFullYear());
      targetDoc = state.rawDocs.find((d) => d.docType === "voyage" && String(d.year) === yr);
      if (!targetDoc) {
        const shortYr = yr.slice(-2);
        targetDoc = {
          id: `raw_voy_${shortYr}`,
          title: `${shortYr}년 운항일지 원본`,
          docType: "voyage",
          year: yr,
          fileName: `${shortYr}년_나우테스호_운항일지.txt`,
          updatedAt: new Date().toISOString().slice(0, 10),
          content: `보트 운항 일지 (${yr}년)`
        };
        const maintIdx = state.rawDocs.findIndex((d) => d.docType === "maintenance");
        if (maintIdx !== -1) state.rawDocs.splice(maintIdx + 1, 0, targetDoc);
        else state.rawDocs.unshift(targetDoc);
      }
    }

    const firstLine = cleanSnippet.split(/\r?\n/)[0].trim();
    if (targetDoc.content && targetDoc.content.includes(cleanSnippet)) {
      return false;
    }
    if (firstLine && firstLine.length > 10 && targetDoc.content && targetDoc.content.includes(firstLine)) {
      return false;
    }
    targetDoc.content = targetDoc.content
      ? `${targetDoc.content.replace(/\s+$/, "")}\n\n${cleanSnippet}`
      : cleanSnippet;
    targetDoc.updatedAt = new Date().toISOString().slice(0, 10);
    selectedRawDocId = targetDoc.id;
    return true;
  }

  function runPreviewForQuickRaw() {
    if (!parseRawTextBatch) return null;
    const text = $("quickRawInput").value;
    if (!text.trim()) {
      showToast("추가할 세부기록 원문을 먼저 입력해 주세요.");
      return null;
    }
    const boatId = $("rawImportBoat").value || (state.boats[0] ? state.boats[0].id : "");
    const fallbackYear = Number($("rawImportYear").value) || new Date().getFullYear();
    const mode = $("rawImportMode").value || "auto";
    lastRawPreview = parseRawTextBatch(text, {
      mode,
      fallbackYear,
      boatId,
      existingVoyages: state.voyages || [],
      existingLogs: state.logs || []
    });
    renderRawPreviewArea(lastRawPreview);
    return lastRawPreview;
  }

  function executeQuickRawImport() {
    const preview = runPreviewForQuickRaw();
    if (!preview) return;
    if (preview.voyages.length === 0 && preview.logs.length === 0) {
      showToast("변환할 수 있는 출항/정비 기록을 찾지 못했습니다.");
      return;
    }

    const voyChecks = document.querySelectorAll("[data-preview-voy]");
    const logChecks = document.querySelectorAll("[data-preview-log]");
    const appendDoc = $("rawAppendToDoc").checked;
    const boatId = $("rawImportBoat").value || (state.boats[0] ? state.boats[0].id : "");
    const boat = getBoatById(boatId);

    state.voyages = state.voyages || [];
    state.logs = state.logs || [];

    let addedVoy = 0;
    let addedLog = 0;
    let appendedDocsCount = 0;

    voyChecks.forEach((cb) => {
      if (!cb.checked) return;
      const entry = preview.voyages[Number(cb.dataset.previewVoy)];
      if (!entry) return;
      const vObj = { ...entry.item, id: generateId("voy"), boatId };
      state.voyages.push(vObj);
      addedVoy += 1;
      if (boat && vObj.engineHours !== null && vObj.engineHours > (Number(boat.engineHours) || 0)) {
        boat.engineHours = vObj.engineHours;
      }
      if (appendDoc && appendRawSnippetToArchive("voyage", entry.year, entry.rawText)) {
        appendedDocsCount += 1;
      }
    });

    logChecks.forEach((cb) => {
      if (!cb.checked) return;
      const entry = preview.logs[Number(cb.dataset.previewLog)];
      if (!entry) return;
      const lObj = { ...entry.item, id: generateId("log"), boatId, photos: [] };
      state.logs.push(lObj);
      addedLog += 1;
      if (boat && lObj.engineHours !== null && lObj.engineHours > (Number(boat.engineHours) || 0)) {
        boat.engineHours = lObj.engineHours;
      }
      if (appendDoc && entry.docTarget === "maintenance") {
        if (appendRawSnippetToArchive("maintenance", entry.year, entry.rawText)) {
          appendedDocsCount += 1;
        }
      }
    });

    if (addedVoy === 0 && addedLog === 0) {
      showToast("선택된 신규 항목이 없습니다. (중복 항목은 기본 해제되어 있습니다)");
      return;
    }

    lastRawPreview = null;
    $("quickRawInput").value = "";
    $("rawPreviewArea").innerHTML = "";
    persistAndRender();
    showToast(`출항 ${addedVoy}건, 정비 ${addedLog}건을 자동 등록했습니다.${appendedDocsCount ? ` (원본 문서 ${appendedDocsCount}건 덧붙임)` : ""}`);
  }

  function renderAll() {
    applyTheme();
    renderBoatFilterSelects();
    renderNavBadge();
    renderDashboard();
    renderSchedules();
    renderVoyages();
    renderVoyageAnalytics();
    renderLogs();
    renderMaintenanceAnalytics();
    renderBoatsAndChecklist();
    renderSpecsAndNotes();
    renderRawRecordsView();
  }

  // ---- Modal Openers ----
  function openBoatModal(boatId = null) {
    const boat = boatId ? getBoatById(boatId) : null;
    $("boatModalTitle").textContent = boat ? "보트 정보 수정" : "새 보트 등록";
    $("boatId").value = boat ? boat.id : "";
    $("boatName").value = boat ? boat.name : "";
    $("boatType").value = boat ? boat.type : BOAT_TYPES[0];
    $("boatModel").value = boat ? boat.model || "" : "";
    $("boatLength").value = boat && boat.length ? boat.length : "";
    $("boatYear").value = boat && boat.year ? boat.year : "";
    $("boatEngineType").value = boat ? boat.engineType : ENGINE_TYPES[0];
    $("boatEngineModel").value = boat ? boat.engineModel || "" : "";
    $("boatHours").value = boat ? boat.engineHours : 0;
    $("boatMarina").value = boat ? boat.marina || "" : "";
    $("boatRegNo").value = boat ? boat.regNo || "" : "";
    $("boatInspectionDue").value = boat ? boat.inspectionDue || "" : "";
    $("boatNotes").value = boat ? boat.notes || "" : "";
    $("boatPresetCheckboxWrap").hidden = Boolean(boat);
    $("boatAutoPresets").checked = true;
    $("btnDeleteBoat").hidden = !boat;
    openModal("boatModal");
  }

  function openHoursModal(boatId = null) {
    if (state.boats.length === 0) {
      showToast("먼저 보트를 등록해 주세요.");
      openBoatModal();
      return;
    }
    const targetBoatId =
      boatId || (selectedBoatId !== "all" ? selectedBoatId : state.boats[0].id);

    $("hoursBoatSelect").innerHTML = state.boats
      .map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
      .join("");
    $("hoursBoatSelect").value = targetBoatId;
    syncHoursModalPreview();
    openModal("hoursModal");
  }

  function syncHoursModalPreview() {
    const boat = getBoatById($("hoursBoatSelect").value);
    if (!boat) return;
    $("hoursCurrentDisplay").textContent = formatHours(boat.engineHours);
    $("hoursNewValue").value = boat.engineHours;
  }

  function populateLogBoatAndSchedules(boatId, selectedScheduleId = "") {
    $("logBoatId").innerHTML = state.boats
      .map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
      .join("");
    if (boatId) $("logBoatId").value = boatId;

    const currentBoatId = $("logBoatId").value;
    const boatSchedules = state.schedules.filter((s) => s.boatId === currentBoatId);
    $("logLinkedSchedule").innerHTML =
      `<option value="">연결 안 함 (일반/수시 정비)</option>` +
      boatSchedules
        .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.title)}</option>`)
        .join("");
    $("logLinkedSchedule").value = selectedScheduleId || "";
  }

  function renderLogPhotoPreviews() {
    $("logPhotoPreview").innerHTML = draftLogPhotos
      .map(
        (src, idx) => `
        <div class="photo-preview-item">
          <img src="${src}" alt="첨부 미리보기">
          <button type="button" class="photo-remove-btn" data-remove-photo="${idx}" title="삭제">✕</button>
        </div>
      `
      )
      .join("");
  }

  function openLogModal({ logId = null, boatId = null, scheduleId = null } = {}) {
    if (state.boats.length === 0) {
      showToast("먼저 보트를 등록해 주세요.");
      openBoatModal();
      return;
    }

    const log = logId ? state.logs.find((l) => l.id === logId) : null;
    const schedule = scheduleId ? state.schedules.find((s) => s.id === scheduleId) : null;
    const targetBoatId =
      (log && log.boatId) ||
      (schedule && schedule.boatId) ||
      boatId ||
      (selectedBoatId !== "all" ? selectedBoatId : state.boats[0].id);
    const boat = getBoatById(targetBoatId);

    $("logModalTitle").textContent = log ? "정비 내역 수정" : "새 정비 기록";
    $("logId").value = log ? log.id : "";
    populateLogBoatAndSchedules(targetBoatId, log ? log.scheduleId : scheduleId || "");

    $("logDate").value = log ? log.date : new Date().toISOString().slice(0, 10);
    $("logEngineHours").value = log
      ? log.engineHours ?? ""
      : boat
      ? boat.engineHours
      : "";
    $("logCategory").value = log
      ? log.category
      : schedule
      ? schedule.category
      : "engine";
    $("logTitle").value = log
      ? log.title
      : schedule
      ? `${schedule.title} 완료`
      : "";
    $("logServiceType").value = log ? log.serviceType : "diy";
    $("logProvider").value = log ? log.provider || "" : "";
    $("logPartsCost").value = log ? log.partsCost || 0 : 0;
    $("logLaborCost").value = log ? log.laborCost || 0 : 0;
    $("logPartsUsed").value = log ? log.partsUsed || "" : "";
    $("logNotes").value = log ? log.notes || "" : "";
    $("logRawDetail").value = log ? log.rawDetail || "" : "";

    draftLogPhotos = log && Array.isArray(log.photos) ? [...log.photos] : [];
    $("logPhotoInput").value = "";
    renderLogPhotoPreviews();
    $("btnDeleteLog").hidden = !log;

    openModal("logModal");
  }

  function openScheduleModal(scheduleId = null) {
    if (state.boats.length === 0) {
      showToast("먼저 보트를 등록해 주세요.");
      openBoatModal();
      return;
    }
    const sch = scheduleId ? state.schedules.find((s) => s.id === scheduleId) : null;
    const defaultBoatId =
      (sch && sch.boatId) ||
      (selectedBoatId !== "all" ? selectedBoatId : state.boats[0].id);
    const boat = getBoatById(defaultBoatId);

    $("scheduleBoatId").innerHTML = state.boats
      .map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
      .join("");

    $("scheduleModalTitle").textContent = sch ? "정기 점검 항목 수정" : "정기 점검 항목 추가";
    $("scheduleId").value = sch ? sch.id : "";
    $("scheduleBoatId").value = defaultBoatId;
    $("scheduleCategory").value = sch ? sch.category : "engine";
    $("scheduleTitle").value = sch ? sch.title : "";
    $("scheduleIntervalHours").value = sch && sch.intervalHours ? sch.intervalHours : "";
    $("scheduleIntervalMonths").value = sch && sch.intervalMonths ? sch.intervalMonths : "";
    $("scheduleLastHours").value = sch
      ? sch.lastHours ?? ""
      : boat
      ? boat.engineHours
      : 0;
    $("scheduleLastDate").value = sch
      ? sch.lastDate || ""
      : new Date().toISOString().slice(0, 10);
    $("scheduleNotes").value = sch ? sch.notes || "" : "";
    $("btnDeleteSchedule").hidden = !sch;

    openModal("scheduleModal");
  }

  function openExpiryModal(expiryId = null) {
    const ex = expiryId ? (state.expiries || []).find((x) => x.id === expiryId) : null;
    $("expiryModalTitle").textContent = ex ? "만기일 항목 수정" : "만기일 항목 추가";
    $("expiryId").value = ex ? ex.id : "";
    $("expiryTitle").value = ex ? ex.title : "";
    $("expiryDate").value = ex ? ex.date || "" : "";
    $("expiryNotes").value = ex ? ex.notes || "" : "";
    $("btnDeleteExpiry").hidden = !ex;
    openModal("expiryModal");
  }

  function openNoteModal(noteId = null) {
    const note = noteId ? (state.notes || []).find((n) => n.id === noteId) : null;
    $("noteBoatId").innerHTML =
      `<option value="">공통 (전체)</option>` +
      state.boats
        .map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
        .join("");

    $("noteModalTitle").textContent = note ? "장비 · 기술노트 수정" : "장비 · 연락처 · 기술메모 추가";
    $("noteId").value = note ? note.id : "";
    $("noteGroup").value = note ? note.group : noteGroupFilter !== "all" ? noteGroupFilter : "equipment";
    $("noteBoatId").value = note
      ? note.boatId || ""
      : selectedBoatId !== "all"
      ? selectedBoatId
      : state.boats[0]
      ? state.boats[0].id
      : "";
    $("noteTitle").value = note ? note.title : "";
    $("noteSubtitle").value = note ? note.subtitle || "" : "";
    $("noteBody").value = note ? note.body || "" : "";
    $("btnDeleteNote").hidden = !note;
    openModal("noteModal");
  }

  function openVoyageModal(voyageId = null) {
    if (state.boats.length === 0) {
      showToast("먼저 보트를 등록해 주세요.");
      openBoatModal();
      return;
    }
    const v = voyageId ? (state.voyages || []).find((item) => item.id === voyageId) : null;
    const targetBoatId =
      (v && v.boatId) ||
      (selectedBoatId !== "all" ? selectedBoatId : state.boats[0].id);
    const boat = getBoatById(targetBoatId);

    $("voyageBoatId").innerHTML = state.boats
      .map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
      .join("");

    $("voyageModalTitle").textContent = v ? "출항 일지 수정" : "새 출항 일지";
    $("voyageId").value = v ? v.id : "";
    $("voyageBoatId").value = targetBoatId;
    $("voyageDate").value = v ? v.date : new Date().toISOString().slice(0, 10);
    $("voyageCode").value = v ? v.code || "" : "";
    $("voyageRoute").value = v ? v.route || "" : "";
    $("voyageCrew").value = v ? v.crew || "" : "";
    $("voyageTide").value = v ? v.tide || "" : "";
    $("voyageTimeRange").value = v ? v.timeRange || "" : "";
    $("voyageDistance").value = v && v.distanceKm !== null && v.distanceKm !== undefined ? v.distanceKm : "";
    $("voyageDuration").value = v && v.durationHours !== null && v.durationHours !== undefined ? v.durationHours : "";
    $("voyageEngineHours").value = v
      ? v.engineHours ?? ""
      : boat
      ? boat.engineHours
      : "";
    $("voyageFuelLiters").value = v && v.fuelLiters !== null && v.fuelLiters !== undefined ? v.fuelLiters : "";
    $("voyageFuelCost").value = v && v.fuelCost !== null && v.fuelCost !== undefined ? v.fuelCost : "";
    $("voyageCatchSummary").value = v ? v.catchSummary || "" : "";
    $("voyageNotes").value = v ? v.notes || "" : "";
    $("voyageRawDetail").value = v ? v.rawDetail || "" : "";
    $("btnDeleteVoyage").hidden = !v;
    openModal("voyageModal");
  }

  function addDefaultSchedulesForBoat(boat) {
    const today = new Date().toISOString().slice(0, 10);
    let added = 0;
    DEFAULT_SCHEDULE_TEMPLATES.forEach((tpl) => {
      const exists = state.schedules.some(
        (s) => s.boatId === boat.id && s.title === tpl.title
      );
      if (!exists) {
        state.schedules.push({
          id: generateId("sch"),
          boatId: boat.id,
          title: tpl.title,
          category: tpl.category,
          intervalHours: tpl.intervalHours,
          intervalMonths: tpl.intervalMonths,
          lastHours: Number(boat.engineHours) || 0,
          lastDate: today,
          notes: tpl.notes
        });
        added += 1;
      }
    });
    return added;
  }

  function buildPrintReport() {
    const filteredLogs = getSearchFilteredLogs();
    const targetBoat = selectedBoatId !== "all" ? getBoatById(selectedBoatId) : null;
    const totalCost = filteredLogs.reduce(
      (acc, l) => acc + (Number(l.partsCost) || 0) + (Number(l.laborCost) || 0),
      0
    );

    const rows = filteredLogs
      .map((l) => {
        const boat = getBoatById(l.boatId);
        const cat = getCategoryInfo(l.category);
        const total = (Number(l.partsCost) || 0) + (Number(l.laborCost) || 0);
        return `
          <tr>
            <td>${escapeHtml(l.date)}</td>
            <td>${escapeHtml(boat ? boat.name : "-")}</td>
            <td>${l.engineHours !== null && l.engineHours !== undefined && l.engineHours !== "" ? escapeHtml(formatHours(l.engineHours)) : "-"}</td>
            <td>${escapeHtml(cat.label)}</td>
            <td>
              <strong>${escapeHtml(l.title)}</strong>
              ${l.partsUsed ? `<br><small>부품: ${escapeHtml(l.partsUsed)}</small>` : ""}
              ${l.notes ? `<br><small>메모: ${escapeHtml(l.notes)}</small>` : ""}
            </td>
            <td>${l.serviceType === "diy" ? "자가정비" : escapeHtml(l.provider || "업체정비")}</td>
            <td>${escapeHtml(formatKRW(total))}</td>
          </tr>
        `;
      })
      .join("");

    $("printReportArea").innerHTML = `
      <div class="print-header">
        <h1 style="margin:0 0 6px">레저보트 정비 이력 보고서 (Nautes)</h1>
        <p style="margin:0;font-size:13px">
          대상 보트: ${escapeHtml(targetBoat ? `${targetBoat.name} (${targetBoat.engineModel || targetBoat.type}, ${formatHours(targetBoat.engineHours)})` : `전체 ${state.boats.length}척`)}
          · 출력일: ${new Date().toISOString().slice(0, 10)}
          · 총 ${filteredLogs.length}건 · 누적 비용 ${escapeHtml(formatKRW(totalCost))}
        </p>
      </div>
      <table class="print-table">
        <thead>
          <tr>
            <th>일자</th>
            <th>보트</th>
            <th>엔진아워</th>
            <th>구분</th>
            <th>정비 내용 및 사용 부품</th>
            <th>정비 방식</th>
            <th>비용</th>
          </tr>
        </thead>
        <tbody>${rows || `<tr><td colspan="7">기록된 정비 내역이 없습니다.</td></tr>`}</tbody>
      </table>
    `;
    window.print();
  }

  function buildVoyagePrintReport() {
    const filtered = getSearchFilteredVoyages();
    const totalDist = filtered.reduce((acc, v) => acc + (Number(v.distanceKm) || 0), 0);
    const totalFuel = filtered.reduce((acc, v) => acc + (Number(v.fuelLiters) || 0), 0);
    const totalCost = filtered.reduce((acc, v) => acc + (Number(v.fuelCost) || 0), 0);

    const rows = filtered
      .map((v) => {
        return `
          <tr>
            <td>${escapeHtml(v.date)}${v.code ? `<br><small>${escapeHtml(v.code)}</small>` : ""}</td>
            <td>${escapeHtml(v.route || "-")}</td>
            <td>${escapeHtml(v.crew || "-")}</td>
            <td>${v.distanceKm !== null && v.distanceKm !== undefined ? escapeHtml(v.distanceKm + "km") : "-"}${v.durationHours !== null && v.durationHours !== undefined ? " / " + escapeHtml(v.durationHours + "h") : ""}</td>
            <td>${v.engineHours !== null && v.engineHours !== undefined ? escapeHtml(formatHours(v.engineHours)) : "-"}</td>
            <td>${v.fuelLiters !== null && v.fuelLiters !== undefined ? escapeHtml(v.fuelLiters + "L") : "-"}${v.fuelCost ? "<br><small>" + escapeHtml(formatKRW(v.fuelCost)) + "</small>" : ""}</td>
            <td>
              ${v.catchSummary ? `<strong>${escapeHtml(v.catchSummary)}</strong>` : ""}
              ${v.notes ? `<br><small>${escapeHtml(v.notes)}</small>` : ""}
            </td>
          </tr>
        `;
      })
      .join("");

    $("printReportArea").innerHTML = `
      <div class="print-header">
        <h1 style="margin:0 0 6px">레저보트 출항 일지 보고서 (Nautes)</h1>
        <p style="margin:0;font-size:13px">
          출력일: ${new Date().toISOString().slice(0, 10)} · 총 ${filtered.length}회 출항 · 운항거리 ${totalDist.toFixed(1).replace(/\.0$/, "")}km · 주유 ${totalFuel.toFixed(1).replace(/\.0$/, "")}L (${escapeHtml(formatKRW(totalCost))})
        </p>
      </div>
      <table class="print-table">
        <thead>
          <tr>
            <th>일자 / 회차</th>
            <th>출항지 · 코스</th>
            <th>동승자</th>
            <th>거리 / 시간</th>
            <th>누적아워</th>
            <th>주유</th>
            <th>조과 및 메모</th>
          </tr>
        </thead>
        <tbody>${rows || `<tr><td colspan="7">기록된 출항 일지가 없습니다.</td></tr>`}</tbody>
      </table>
    `;
    window.print();
  }

  // ---- Event Wiring ----
  function bindEvents() {
    // View navigation
    document.addEventListener("click", (e) => {
      const navBtn = e.target.closest("[data-view]");
      if (navBtn) {
        switchView(navBtn.dataset.view);
        return;
      }

      const gotoBtn = e.target.closest("[data-goto]");
      if (gotoBtn) {
        switchView(gotoBtn.dataset.goto);
        return;
      }

      const closeBtn = e.target.closest("[data-close-modal]");
      if (closeBtn) {
        closeModal(closeBtn.dataset.closeModal);
        return;
      }

      const updHoursBtn = e.target.closest("[data-update-hours]");
      if (updHoursBtn) {
        openHoursModal(updHoursBtn.dataset.updateHours);
        return;
      }

      const editBoatBtn = e.target.closest("[data-edit-boat]");
      if (editBoatBtn) {
        openBoatModal(editBoatBtn.dataset.editBoat);
        return;
      }

      const newLogBoatBtn = e.target.closest("[data-new-log-boat]");
      if (newLogBoatBtn) {
        openLogModal({ boatId: newLogBoatBtn.dataset.newLogBoat });
        return;
      }

      const completeSchBtn = e.target.closest("[data-complete-schedule]");
      if (completeSchBtn) {
        openLogModal({ scheduleId: completeSchBtn.dataset.completeSchedule });
        return;
      }

      const editSchBtn = e.target.closest("[data-edit-schedule]");
      if (editSchBtn) {
        openScheduleModal(editSchBtn.dataset.editSchedule);
        return;
      }

      const editExpBtn = e.target.closest("[data-edit-expiry]");
      if (editExpBtn) {
        openExpiryModal(editExpBtn.dataset.editExpiry);
        return;
      }

      const editNoteBtn = e.target.closest("[data-edit-note]");
      if (editNoteBtn) {
        openNoteModal(editNoteBtn.dataset.editNote);
        return;
      }

      const editLogBtn = e.target.closest("[data-edit-log]");
      if (editLogBtn) {
        closeModal("analyticsDrillModal");
        openLogModal({ logId: editLogBtn.dataset.editLog });
        return;
      }

      const editVoyBtn = e.target.closest("[data-edit-voyage]");
      if (editVoyBtn) {
        closeModal("analyticsDrillModal");
        openVoyageModal(editVoyBtn.dataset.editVoyage);
        return;
      }

      const drillRow = e.target.closest("[data-drill-type]");
      if (drillRow) {
        openAnalyticsDrilldown(drillRow.dataset.drillType, drillRow.dataset.drillKey);
        return;
      }

      const speciesRow = e.target.closest("[data-species-drill]");
      if (speciesRow) {
        openAnalyticsDrilldown("species", speciesRow.dataset.speciesDrill);
        return;
      }

      const matrixCell = e.target.closest("[data-matrix-species]");
      if (matrixCell) {
        openMatrixDrilldown(matrixCell.dataset.matrixSpecies, matrixCell.dataset.matrixMonth);
        return;
      }

      const chartBar = e.target.closest("[data-chart-key]");
      if (chartBar) {
        const parentBox = chartBar.closest(
          "#analyticsMonthChart, #analyticsSpeciesMonthChart, #maintPeriodChart, #maintCategoryPeriodChart"
        );
        if (parentBox) {
          if (parentBox.id === "analyticsMonthChart") {
            openAnalyticsDrilldown("month", chartBar.dataset.chartKey);
          } else if (parentBox.id === "analyticsSpeciesMonthChart") {
            const spName = $("analyticsSpeciesSelect").value;
            if (spName) openMatrixDrilldown(spName, chartBar.dataset.chartKey);
          } else if (parentBox.id === "maintPeriodChart") {
            const b = lastMaintAnalytics.period.find((x) => x.key === chartBar.dataset.chartKey);
            if (b) openMaintDrilldown(b.logIds, `[기간별 정비] ${b.label}`);
          } else if (parentBox.id === "maintCategoryPeriodChart") {
            const catId = $("maintCategorySelect").value;
            const row = lastMaintAnalytics.matrix.rows.find((r) => r.categoryId === catId);
            const cell = row && row.cells.find((c) => c.periodKey === chartBar.dataset.chartKey);
            if (cell) openMaintDrilldown(cell.logIds, `[${row.label} · ${cell.label}]`);
          }
          return;
        }
      }

      const maintDrillRow = e.target.closest("[data-maint-drill-type]");
      if (maintDrillRow) {
        const type = maintDrillRow.dataset.maintDrillType;
        const key = maintDrillRow.dataset.maintDrillKey;
        const b = (lastMaintAnalytics[type] || []).find((x) => x.key === key);
        if (b) openMaintDrilldown(b.logIds, `[${type === "period" ? "기간별" : "분야별"}] ${b.label}`);
        return;
      }

      const maintCatDrill = e.target.closest("[data-maint-cat-drill]");
      if (maintCatDrill) {
        const key = maintCatDrill.dataset.maintCatDrill;
        const b = lastMaintAnalytics.category.find((x) => x.key === key);
        if (b) openMaintDrilldown(b.logIds, `[분야별] ${b.label}`);
        return;
      }

      const maintMatrixCell = e.target.closest("[data-maint-matrix-cat]");
      if (maintMatrixCell) {
        const catId = maintMatrixCell.dataset.maintMatrixCat;
        const pKey = maintMatrixCell.dataset.maintMatrixPeriod;
        const row = lastMaintAnalytics.matrix.rows.find((r) => r.categoryId === catId);
        const cell = row && row.cells.find((c) => c.periodKey === pKey);
        if (cell) openMaintDrilldown(cell.logIds, `[${row.label} · ${cell.label}]`);
        return;
      }

      const logFromVoyBtn = e.target.closest("[data-log-from-voyage]");
      if (logFromVoyBtn) {
        const v = (state.voyages || []).find((item) => item.id === logFromVoyBtn.dataset.logFromVoyage);
        if (v) {
          openLogModal({ boatId: v.boatId });
          $("logDate").value = v.date || new Date().toISOString().slice(0, 10);
          if (v.engineHours !== null && v.engineHours !== undefined) {
            $("logEngineHours").value = v.engineHours;
          }
          $("logNotes").value = `[출항 ${v.code || v.date} · ${v.route || ""}] `;
        }
        return;
      }

      const addHrsChip = e.target.closest("[data-add-hours]");
      if (addHrsChip) {
        const delta = Number(addHrsChip.dataset.addHours) || 0;
        const curr = Number($("hoursNewValue").value) || 0;
        $("hoursNewValue").value = (curr + delta).toFixed(1).replace(/\.0$/, "");
        return;
      }

      const removePhotoBtn = e.target.closest("[data-remove-photo]");
      if (removePhotoBtn) {
        const idx = Number(removePhotoBtn.dataset.removePhoto);
        draftLogPhotos.splice(idx, 1);
        renderLogPhotoPreviews();
        return;
      }

      const viewPhotoImg = e.target.closest("[data-view-photo]");
      if (viewPhotoImg) {
        const [lId, idxStr] = viewPhotoImg.dataset.viewPhoto.split(":");
        const log = state.logs.find((l) => l.id === lId);
        if (log && log.photos && log.photos[Number(idxStr)]) {
          $("photoViewerImg").src = log.photos[Number(idxStr)];
          openModal("photoModal");
        }
        return;
      }
    });

    // Global boat filter sync
    const onBoatFilterChange = (val) => {
      selectedBoatId = val;
      renderAll();
    };
    $("globalBoatFilter").addEventListener("change", (e) => onBoatFilterChange(e.target.value));
    $("mobileBoatFilter").addEventListener("change", (e) => onBoatFilterChange(e.target.value));

    // Theme toggle
    $("btnThemeToggle").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      persistAndRender();
    });

    // Top & Toolbar buttons
    $("btnAddLogTop").addEventListener("click", () => openLogModal());
    $("btnAddVoyageTop").addEventListener("click", () => openVoyageModal());
    $("btnAddVoyage").addEventListener("click", () => openVoyageModal());
    $("btnAddLog").addEventListener("click", () => openLogModal());
    $("btnAddBoat").addEventListener("click", () => openBoatModal());
    $("btnAddExpiry").addEventListener("click", () => openExpiryModal());
    $("btnAddNote").addEventListener("click", () => openNoteModal());
    $("btnAddSchedule").addEventListener("click", () => openScheduleModal());
    $("btnQuickEngineHours").addEventListener("click", () => openHoursModal());
    $("btnOpenSettings").addEventListener("click", () => openModal("settingsModal"));
    $("btnPrintReport").addEventListener("click", buildPrintReport);
    $("btnPrintVoyageReport").addEventListener("click", buildVoyagePrintReport);
    $("chartRangeSelect").addEventListener("change", renderDashboard);

    $("voyageSearchInput").addEventListener("input", renderVoyages);
    $("voyageYearFilter").addEventListener("change", renderVoyages);

    $("analyticsYearFilter").addEventListener("change", renderVoyageAnalytics);
    $("analyticsMetricSelect").addEventListener("change", renderVoyageAnalytics);
    $("analyticsSpeciesSelect").addEventListener("change", renderVoyageAnalytics);
    $("analyticsCalendarToggle").addEventListener("click", (e) => {
      const pill = e.target.closest("[data-cal-mode]");
      if (!pill) return;
      analyticsCalMode = pill.dataset.calMode;
      document.querySelectorAll("#analyticsCalendarToggle .pill").forEach((p) => {
        p.classList.toggle("active", p === pill);
      });
      renderVoyageAnalytics();
    });

    $("maintYearFilter").addEventListener("change", renderMaintenanceAnalytics);
    $("maintTypeFilter").addEventListener("change", renderMaintenanceAnalytics);
    $("maintMetricSelect").addEventListener("change", renderMaintenanceAnalytics);
    $("maintCategorySelect").addEventListener("change", renderMaintenanceAnalytics);
    $("maintTimeToggle").addEventListener("click", (e) => {
      const pill = e.target.closest("[data-maint-time]");
      if (!pill) return;
      maintTimeMode = pill.dataset.maintTime;
      document.querySelectorAll("#maintTimeToggle .pill").forEach((p) => {
        p.classList.toggle("active", p === pill);
      });
      renderMaintenanceAnalytics();
    });

    $("noteSearchInput").addEventListener("input", renderSpecsAndNotes);
    $("noteGroupFilter").addEventListener("click", (e) => {
      const pill = e.target.closest("[data-note-group]");
      if (!pill) return;
      noteGroupFilter = pill.dataset.noteGroup;
      document.querySelectorAll("#noteGroupFilter .pill").forEach((p) => {
        p.classList.toggle("active", p === pill);
      });
      renderSpecsAndNotes();
    });

    // Raw Records & Auto-Converter
    $("btnPreviewRawImport").addEventListener("click", runPreviewForQuickRaw);
    $("btnExecuteRawImport").addEventListener("click", executeQuickRawImport);
    $("btnClearQuickRaw").addEventListener("click", () => {
      $("quickRawInput").value = "";
      lastRawPreview = null;
      $("rawPreviewArea").innerHTML = "";
    });
    $("rawDocTabs").addEventListener("click", (e) => {
      const pill = e.target.closest("[data-raw-doc]");
      if (!pill) return;
      selectedRawDocId = pill.dataset.rawDoc;
      renderRawRecordsView();
    });
    $("rawDocSearchInput").addEventListener("input", renderRawDocSearchHits);
    $("btnSaveRawDoc").addEventListener("click", () => {
      const doc = getSelectedRawDoc();
      if (!doc) return;
      doc.content = $("rawDocEditor").value;
      doc.updatedAt = new Date().toISOString().slice(0, 10);
      persistAndRender();
      showToast(`${doc.title} 내용을 저장했습니다.`);
    });
    $("btnSyncRawDocMissing").addEventListener("click", () => {
      const doc = getSelectedRawDoc();
      if (!doc || !parseRawTextBatch) return;
      doc.content = $("rawDocEditor").value;
      doc.updatedAt = new Date().toISOString().slice(0, 10);
      const boatId = $("rawImportBoat").value || (state.boats[0] ? state.boats[0].id : "");
      const boat = getBoatById(boatId);
      const fallbackYear = doc.year && doc.year !== "all" ? Number(doc.year) : new Date().getFullYear();
      const parsed = parseRawTextBatch(doc.content, {
        mode: doc.docType === "maintenance" ? "maintenance" : "voyage",
        fallbackYear,
        boatId,
        existingVoyages: state.voyages || [],
        existingLogs: state.logs || []
      });
      let addedVoy = 0;
      let addedLog = 0;
      state.voyages = state.voyages || [];
      state.logs = state.logs || [];

      parsed.voyages.forEach((entry) => {
        if (entry.isDuplicate) return;
        const vObj = { ...entry.item, id: generateId("voy"), boatId };
        state.voyages.push(vObj);
        addedVoy += 1;
        if (boat && vObj.engineHours !== null && vObj.engineHours > (Number(boat.engineHours) || 0)) {
          boat.engineHours = vObj.engineHours;
        }
      });
      parsed.logs.forEach((entry) => {
        if (entry.isDuplicate) return;
        const lObj = { ...entry.item, id: generateId("log"), boatId, photos: [] };
        state.logs.push(lObj);
        addedLog += 1;
        if (boat && lObj.engineHours !== null && lObj.engineHours > (Number(boat.engineHours) || 0)) {
          boat.engineHours = lObj.engineHours;
        }
      });

      persistAndRender();
      if (addedVoy === 0 && addedLog === 0) {
        showToast("이 원본 문서의 모든 항목이 이미 DB에 등록되어 있습니다.");
      } else {
        showToast(`${doc.title}에서 신규 출항 ${addedVoy}건, 정비 ${addedLog}건을 추가했습니다.`);
      }
    });
    $("btnDownloadRawDoc").addEventListener("click", () => {
      const doc = getSelectedRawDoc();
      if (!doc) return;
      const blob = new Blob([$("rawDocEditor").value || doc.content || ""], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.fileName || `${doc.title}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`${a.download} 파일을 다운로드했습니다.`);
    });
    $("btnParseLogRawDetail").addEventListener("click", () => {
      const rawText = $("logRawDetail").value.trim();
      if (!rawText) {
        showToast("먼저 세부기록 칸에 원본 텍스트를 입력해 주세요.");
        return;
      }
      if (!parseMaintenanceSection || !parseVoyageBlock) return;
      let parsed = null;
      if (/^\s*■\s*/.test(rawText)) {
        const res = parseVoyageBlock(rawText, {});
        parsed = res.linkedLog || {
          date: res.voyage.date,
          engineHours: res.voyage.engineHours,
          category: "other",
          title: `${res.voyage.route || "출항"} 정비`,
          serviceType: "diy",
          provider: "",
          partsCost: 0,
          laborCost: 0,
          partsUsed: "-",
          notes: res.voyage.notes
        };
      } else {
        parsed = parseMaintenanceSection(rawText, {});
      }
      if (parsed.date) $("logDate").value = parsed.date;
      if (parsed.engineHours !== null && parsed.engineHours !== undefined) $("logEngineHours").value = parsed.engineHours;
      if (parsed.category) $("logCategory").value = parsed.category;
      if (parsed.title) $("logTitle").value = parsed.title;
      if (parsed.serviceType) $("logServiceType").value = parsed.serviceType;
      if (parsed.provider !== undefined) $("logProvider").value = parsed.provider || "";
      $("logPartsCost").value = parsed.partsCost || 0;
      $("logLaborCost").value = parsed.laborCost || 0;
      if (parsed.partsUsed) $("logPartsUsed").value = parsed.partsUsed;
      if (parsed.notes) $("logNotes").value = parsed.notes;
      showToast("세부기록 원문에서 정비 항목을 자동으로 채웠습니다.");
    });
    $("btnParseVoyageRawDetail").addEventListener("click", () => {
      const rawText = $("voyageRawDetail").value.trim();
      if (!rawText) {
        showToast("먼저 세부기록 칸에 원본 텍스트를 입력해 주세요.");
        return;
      }
      if (!parseVoyageBlock) return;
      const { voyage } = parseVoyageBlock(rawText, {});
      if (voyage.date) $("voyageDate").value = voyage.date;
      if (voyage.code) $("voyageCode").value = voyage.code;
      if (voyage.route) $("voyageRoute").value = voyage.route;
      if (voyage.crew) $("voyageCrew").value = voyage.crew;
      if (voyage.tide) $("voyageTide").value = voyage.tide;
      if (voyage.timeRange) $("voyageTimeRange").value = voyage.timeRange;
      $("voyageDistance").value = voyage.distanceKm !== null && voyage.distanceKm !== undefined ? voyage.distanceKm : "";
      $("voyageDuration").value = voyage.durationHours !== null && voyage.durationHours !== undefined ? voyage.durationHours : "";
      $("voyageEngineHours").value = voyage.engineHours !== null && voyage.engineHours !== undefined ? voyage.engineHours : "";
      $("voyageFuelLiters").value = voyage.fuelLiters !== null && voyage.fuelLiters !== undefined ? voyage.fuelLiters : "";
      $("voyageFuelCost").value = voyage.fuelCost !== null && voyage.fuelCost !== undefined ? voyage.fuelCost : "";
      if (voyage.catchSummary) $("voyageCatchSummary").value = voyage.catchSummary;
      if (voyage.notes) $("voyageNotes").value = voyage.notes;
      showToast("세부기록 원문에서 출항 일지 항목을 자동으로 채웠습니다.");
    });

    // Apply default presets
    $("btnApplyPresets").addEventListener("click", () => {
      if (state.boats.length === 0) {
        showToast("먼저 보트를 등록해 주세요.");
        openBoatModal();
        return;
      }
      const targetBoat =
        selectedBoatId !== "all" ? getBoatById(selectedBoatId) : state.boats[0];
      const added = addDefaultSchedulesForBoat(targetBoat);
      if (added > 0) {
        persistAndRender();
        showToast(`${targetBoat.name}에 기본 점검 항목 ${added}건을 추가했습니다.`);
      } else {
        showToast(`${targetBoat.name}에는 이미 모든 기본 점검 항목이 등록되어 있습니다.`);
      }
    });

    // Schedule status pills
    $("scheduleStatusFilter").addEventListener("click", (e) => {
      const pill = e.target.closest("[data-status]");
      if (!pill) return;
      scheduleStatusFilter = pill.dataset.status;
      document.querySelectorAll("#scheduleStatusFilter .pill").forEach((p) => {
        p.classList.toggle("active", p === pill);
      });
      renderSchedules();
    });

    // Log search/filters
    $("logSearchInput").addEventListener("input", renderLogs);
    $("logCategoryFilter").addEventListener("change", renderLogs);
    $("logTypeFilter").addEventListener("change", renderLogs);

    // Checklist toggle & reset
    $("preDepartureChecklist").addEventListener("change", (e) => {
      const cb = e.target.closest("[data-check-item]");
      if (!cb) return;
      state.checklist = state.checklist || {};
      state.checklist[cb.dataset.checkItem] = cb.checked;
      persistAndRender();
    });

    $("btnResetChecklist").addEventListener("click", () => {
      state.checklist = {};
      persistAndRender();
      showToast("출항 전 체크리스트를 초기화했습니다.");
    });

    // Boat Form Submit
    $("boatForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const id = $("boatId").value;
      const boatData = {
        id: id || generateId("boat"),
        name: $("boatName").value.trim(),
        type: $("boatType").value,
        model: $("boatModel").value.trim(),
        length: $("boatLength").value ? Number($("boatLength").value) : null,
        year: $("boatYear").value ? Number($("boatYear").value) : null,
        engineType: $("boatEngineType").value,
        engineModel: $("boatEngineModel").value.trim(),
        engineHours: Number($("boatHours").value) || 0,
        marina: $("boatMarina").value.trim(),
        regNo: $("boatRegNo").value.trim(),
        inspectionDue: $("boatInspectionDue").value,
        notes: $("boatNotes").value.trim()
      };

      if (id) {
        const idx = state.boats.findIndex((b) => b.id === id);
        if (idx !== -1) state.boats[idx] = boatData;
        showToast("보트 정보를 수정했습니다.");
      } else {
        state.boats.push(boatData);
        if ($("boatAutoPresets").checked) {
          addDefaultSchedulesForBoat(boatData);
        }
        selectedBoatId = boatData.id;
        showToast("새 보트를 등록했습니다.");
      }

      closeModal("boatModal");
      persistAndRender();
    });

    $("btnDeleteBoat").addEventListener("click", () => {
      const id = $("boatId").value;
      const boat = getBoatById(id);
      if (!boat) return;
      if (!confirm(`'${boat.name}' 보트와 연결된 정기점검·정비내역도 함께 삭제됩니다. 계속할까요?`)) {
        return;
      }
      state.boats = state.boats.filter((b) => b.id !== id);
      state.schedules = state.schedules.filter((s) => s.boatId !== id);
      state.logs = state.logs.filter((l) => l.boatId !== id);
      state.voyages = (state.voyages || []).filter((v) => v.boatId !== id);
      if (selectedBoatId === id) selectedBoatId = "all";
      closeModal("boatModal");
      persistAndRender();
      showToast("보트를 삭제했습니다.");
    });

    // Hours Form
    $("hoursBoatSelect").addEventListener("change", syncHoursModalPreview);
    $("hoursForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const boat = getBoatById($("hoursBoatSelect").value);
      if (!boat) return;
      boat.engineHours = Number($("hoursNewValue").value) || 0;
      closeModal("hoursModal");
      persistAndRender();
      showToast(`${boat.name} 엔진 아워를 ${formatHours(boat.engineHours)}로 갱신했습니다.`);
    });

    // Log Modal dynamic boat/schedule change & photo compression
    $("logBoatId").addEventListener("change", (e) => {
      const boat = getBoatById(e.target.value);
      populateLogBoatAndSchedules(e.target.value, "");
      if (boat && !$("logId").value) {
        $("logEngineHours").value = boat.engineHours;
      }
    });

    $("logLinkedSchedule").addEventListener("change", (e) => {
      const sch = state.schedules.find((s) => s.id === e.target.value);
      if (sch) {
        $("logCategory").value = sch.category;
        if (!$("logTitle").value.trim()) {
          $("logTitle").value = `${sch.title} 완료`;
        }
      }
    });

    $("logPhotoInput").addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      for (const file of files) {
        if (draftLogPhotos.length >= 4) {
          showToast("사진은 정비 1건당 최대 4장까지 첨부할 수 있습니다.");
          break;
        }
        try {
          const dataUrl = await compressImage(file);
          draftLogPhotos.push(dataUrl);
        } catch (err) {
          showToast(err.message);
        }
      }
      renderLogPhotoPreviews();
      e.target.value = "";
    });

    $("logForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const id = $("logId").value;
      const boatId = $("logBoatId").value;
      const engineHoursVal = $("logEngineHours").value;
      const engineHours = engineHoursVal !== "" ? Number(engineHoursVal) : null;
      const date = $("logDate").value;
      const scheduleId = $("logLinkedSchedule").value;

      const existingLog = id ? state.logs.find((l) => l.id === id) : null;
      const logData = {
        id: id || generateId("log"),
        boatId,
        source: existingLog ? existingLog.source : undefined,
        date,
        engineHours,
        category: $("logCategory").value,
        scheduleId,
        title: $("logTitle").value.trim(),
        serviceType: $("logServiceType").value,
        provider: $("logProvider").value.trim(),
        partsCost: Number($("logPartsCost").value) || 0,
        laborCost: Number($("logLaborCost").value) || 0,
        partsUsed: $("logPartsUsed").value.trim(),
        notes: $("logNotes").value.trim(),
        rawDetail: $("logRawDetail").value.trim(),
        photos: [...draftLogPhotos]
      };

      if (id) {
        const idx = state.logs.findIndex((l) => l.id === id);
        if (idx !== -1) state.logs[idx] = logData;
        showToast("정비 내역을 수정했습니다.");
      } else {
        state.logs.push(logData);

        // Update boat engine hours if log hours is higher
        const boat = getBoatById(boatId);
        if (boat && engineHours !== null && engineHours > (Number(boat.engineHours) || 0)) {
          boat.engineHours = engineHours;
        }

        // Reset linked schedule cycle
        if (scheduleId) {
          const sch = state.schedules.find((s) => s.id === scheduleId);
          if (sch) {
            if (engineHours !== null) sch.lastHours = engineHours;
            sch.lastDate = date;
          }
        }
        showToast("정비 내역을 저장했습니다.");
      }

      closeModal("logModal");
      persistAndRender();
    });

    $("btnDeleteLog").addEventListener("click", () => {
      const id = $("logId").value;
      if (!confirm("이 정비 내역을 삭제할까요?")) return;
      state.logs = state.logs.filter((l) => l.id !== id);
      closeModal("logModal");
      persistAndRender();
      showToast("정비 내역을 삭제했습니다.");
    });

    // Schedule Form
    $("scheduleForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const id = $("scheduleId").value;
      const intH = $("scheduleIntervalHours").value ? Number($("scheduleIntervalHours").value) : null;
      const intM = $("scheduleIntervalMonths").value ? Number($("scheduleIntervalMonths").value) : null;

      if (!intH && !intM) {
        showToast("가동시간(hr) 또는 기간(개월) 주기 중 최소 하나를 입력하세요.");
        return;
      }

      const schData = {
        id: id || generateId("sch"),
        boatId: $("scheduleBoatId").value,
        category: $("scheduleCategory").value,
        title: $("scheduleTitle").value.trim(),
        intervalHours: intH,
        intervalMonths: intM,
        lastHours: $("scheduleLastHours").value !== "" ? Number($("scheduleLastHours").value) : 0,
        lastDate: $("scheduleLastDate").value,
        notes: $("scheduleNotes").value.trim()
      };

      if (id) {
        const idx = state.schedules.findIndex((s) => s.id === id);
        if (idx !== -1) state.schedules[idx] = schData;
        showToast("정기 점검 항목을 수정했습니다.");
      } else {
        state.schedules.push(schData);
        showToast("정기 점검 항목을 추가했습니다.");
      }

      closeModal("scheduleModal");
      persistAndRender();
    });

    $("btnDeleteSchedule").addEventListener("click", () => {
      const id = $("scheduleId").value;
      if (!confirm("이 정기 점검 항목을 삭제할까요?")) return;
      state.schedules = state.schedules.filter((s) => s.id !== id);
      closeModal("scheduleModal");
      persistAndRender();
      showToast("정기 점검 항목을 삭제했습니다.");
    });

    // Expiry Form
    $("expiryForm").addEventListener("submit", (e) => {
      e.preventDefault();
      state.expiries = state.expiries || [];
      const id = $("expiryId").value;
      const exData = {
        id: id || generateId("exp"),
        title: $("expiryTitle").value.trim(),
        date: $("expiryDate").value,
        notes: $("expiryNotes").value.trim()
      };
      if (id) {
        const idx = state.expiries.findIndex((x) => x.id === id);
        if (idx !== -1) state.expiries[idx] = exData;
        showToast("만기일 항목을 수정했습니다.");
      } else {
        state.expiries.push(exData);
        showToast("만기일 항목을 추가했습니다.");
      }
      closeModal("expiryModal");
      persistAndRender();
    });

    $("btnDeleteExpiry").addEventListener("click", () => {
      const id = $("expiryId").value;
      if (!confirm("이 만기일 항목을 삭제할까요?")) return;
      state.expiries = (state.expiries || []).filter((x) => x.id !== id);
      closeModal("expiryModal");
      persistAndRender();
      showToast("만기일 항목을 삭제했습니다.");
    });

    // Note / Equipment Form
    $("noteForm").addEventListener("submit", (e) => {
      e.preventDefault();
      state.notes = state.notes || [];
      const id = $("noteId").value;
      const noteData = {
        id: id || generateId("note"),
        group: $("noteGroup").value,
        boatId: $("noteBoatId").value,
        title: $("noteTitle").value.trim(),
        subtitle: $("noteSubtitle").value.trim(),
        body: $("noteBody").value.trim()
      };
      if (id) {
        const idx = state.notes.findIndex((n) => n.id === id);
        if (idx !== -1) state.notes[idx] = noteData;
        showToast("항목을 수정했습니다.");
      } else {
        state.notes.push(noteData);
        showToast("새 항목을 추가했습니다.");
      }
      closeModal("noteModal");
      persistAndRender();
    });

    $("btnDeleteNote").addEventListener("click", () => {
      const id = $("noteId").value;
      if (!confirm("이 항목을 삭제할까요?")) return;
      state.notes = (state.notes || []).filter((n) => n.id !== id);
      closeModal("noteModal");
      persistAndRender();
      showToast("항목을 삭제했습니다.");
    });

    // Voyage Form
    $("voyageForm").addEventListener("submit", (e) => {
      e.preventDefault();
      state.voyages = state.voyages || [];
      const id = $("voyageId").value;
      const boatId = $("voyageBoatId").value;
      const engineHoursVal = $("voyageEngineHours").value;
      const engineHours = engineHoursVal !== "" ? Number(engineHoursVal) : null;

      const voyageData = {
        id: id || generateId("voy"),
        boatId,
        code: $("voyageCode").value.trim(),
        date: $("voyageDate").value,
        tide: $("voyageTide").value.trim(),
        route: $("voyageRoute").value.trim(),
        crew: $("voyageCrew").value.trim(),
        timeRange: $("voyageTimeRange").value.trim(),
        distanceKm: $("voyageDistance").value !== "" ? Number($("voyageDistance").value) : null,
        durationHours: $("voyageDuration").value !== "" ? Number($("voyageDuration").value) : null,
        engineHours,
        fuelLiters: $("voyageFuelLiters").value !== "" ? Number($("voyageFuelLiters").value) : null,
        fuelCost: $("voyageFuelCost").value !== "" ? Number($("voyageFuelCost").value) : null,
        catchSummary: $("voyageCatchSummary").value.trim(),
        notes: $("voyageNotes").value.trim(),
        rawDetail: $("voyageRawDetail").value.trim()
      };

      if (id) {
        const idx = state.voyages.findIndex((v) => v.id === id);
        if (idx !== -1) state.voyages[idx] = voyageData;
        showToast("출항 일지를 수정했습니다.");
      } else {
        state.voyages.push(voyageData);
        const boat = getBoatById(boatId);
        if (boat && engineHours !== null && engineHours > (Number(boat.engineHours) || 0)) {
          boat.engineHours = engineHours;
        }
        showToast("새 출항 일지를 저장했습니다.");
      }

      closeModal("voyageModal");
      persistAndRender();
    });

    $("btnDeleteVoyage").addEventListener("click", () => {
      const id = $("voyageId").value;
      if (!confirm("이 출항 일지를 삭제할까요?")) return;
      state.voyages = (state.voyages || []).filter((v) => v.id !== id);
      closeModal("voyageModal");
      persistAndRender();
      showToast("출항 일지를 삭제했습니다.");
    });

    // Settings / Backup
    $("btnExportJson").addEventListener("click", () => {
      exportJson(state);
      showToast("JSON 백업 파일을 다운로드했습니다.");
    });

    $("importJsonInput").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          state = parseImportedJson(reader.result);
          selectedBoatId = "all";
          closeModal("settingsModal");
          persistAndRender();
          showToast("백업 데이터를 성공적으로 복원했습니다.");
        } catch (err) {
          showToast(err.message || "파일을 불러오지 못했습니다.");
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    $("btnRestoreSample").addEventListener("click", () => {
      if (!confirm("현재 데이터를 나우테스2호 기본 데이터로 덮어쓸까요?")) return;
      state = createSampleData();
      selectedBoatId = "all";
      closeModal("settingsModal");
      persistAndRender();
      showToast("나우테스2호 기본 데이터로 복원했습니다.");
    });

    $("btnClearAllData").addEventListener("click", () => {
      if (!confirm("모든 보트, 출항일지, 정비 내역, 점검 일정을 완전히 비울까요? (복구 불가)")) return;
      state = {
        boats: [],
        expiries: [],
        schedules: [],
        logs: [],
        voyages: [],
        notes: [],
        rawDocs: [],
        checklist: {},
        theme: state.theme
      };
      selectedBoatId = "all";
      closeModal("settingsModal");
      persistAndRender();
      showToast("모든 데이터를 초기화했습니다.");
    });
  }

  function init() {
    populateStaticSelects();
    bindEvents();
    renderAll();
  }

  init();
})();
