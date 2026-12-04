window.MarineCharts = (function () {
  function renderMonthlyBarChart(container, buckets) {
    const { formatKRW, escapeHtml } = window.MarineLogic;
    if (!buckets || buckets.every((b) => b.total === 0)) {
      container.innerHTML = `<div class="empty-state" style="width:100%">해당 기간 정비 비용 데이터가 없습니다.</div>`;
      return;
    }

    const maxVal = Math.max(...buckets.map((b) => b.total), 10000);
    const width = 480;
    const height = 215;
    const padLeft = 14;
    const padRight = 14;
    const padTop = 26;
    const padBottom = 32;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const colW = plotW / buckets.length;
    const barW = Math.min(38, colW * 0.58);
    const valueFontSize = buckets.length > 8 ? 9.5 : 11;

    const bars = buckets
      .map((b, idx) => {
        const barH = b.total > 0 ? Math.max(4, (b.total / maxVal) * plotH) : 2;
        const x = padLeft + idx * colW + (colW - barW) / 2;
        const y = padTop + plotH - barH;
        const labelX = padLeft + idx * colW + colW / 2;
        const shortAmount = b.total >= 10000 ? `${Math.round(b.total / 10000)}만` : b.total > 0 ? b.total.toLocaleString() : "";

        return `
          <g>
            <title>${escapeHtml(b.key)}: ${escapeHtml(formatKRW(b.total))}</title>
            <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="6"
              fill="${b.total > 0 ? "#0284c7" : "var(--border)"}" opacity="${b.total > 0 ? "0.92" : "0.5"}"></rect>
            ${
              shortAmount
                ? `<text x="${labelX}" y="${y - 6}" text-anchor="middle" font-size="${valueFontSize}" font-weight="600" fill="var(--text-muted)">${escapeHtml(shortAmount)}</text>`
                : ""
            }
            <text x="${labelX}" y="${height - 10}" text-anchor="middle" font-size="11.5" fill="var(--text-muted)">${escapeHtml(b.label)}</text>
          </g>
        `;
      })
      .join("");

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="215" role="img" aria-label="정비 지출 추이 차트">
        <line x1="${padLeft}" y1="${padTop + plotH}" x2="${width - padRight}" y2="${padTop + plotH}" stroke="var(--border)" stroke-width="1"/>
        ${bars}
      </svg>
    `;
  }

  function renderCategoryChart(container, items) {
    const { formatKRW, escapeHtml } = window.MarineLogic;
    if (!items || items.length === 0) {
      container.innerHTML = `<div class="empty-state" style="width:100%">카테고리별 지출 내역이 없습니다.</div>`;
      return;
    }

    const totalSum = items.reduce((acc, item) => acc + item.total, 0);
    const radius = 58;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    const segments = items
      .map((item) => {
        const fraction = item.total / totalSum;
        const dash = fraction * circumference;
        const seg = `
          <circle cx="80" cy="80" r="${radius}" fill="transparent"
            stroke="${item.color}" stroke-width="22"
            stroke-dasharray="${dash} ${circumference - dash}"
            stroke-dashoffset="${-offset}">
            <title>${escapeHtml(item.label)}: ${escapeHtml(formatKRW(item.total))}</title>
          </circle>
        `;
        offset += dash;
        return seg;
      })
      .join("");

    const legendRows = items
      .map((item) => {
        const pct = Math.round((item.total / totalSum) * 100);
        return `
          <div class="legend-row">
            <div class="legend-left">
              <span class="legend-dot" style="background:${item.color}"></span>
              <span>${escapeHtml(item.label)}</span>
            </div>
            <strong>${escapeHtml(formatKRW(item.total))} <span style="color:var(--text-muted);font-weight:500">(${pct}%)</span></strong>
          </div>
        `;
      })
      .join("");

    container.innerHTML = `
      <div class="category-chart-wrap">
        <svg viewBox="0 0 160 160" width="160" height="160" style="flex-shrink:0" role="img" aria-label="카테고리별 지출 비율">
          <g transform="rotate(-90 80 80)">
            ${segments}
          </g>
          <text x="80" y="75" text-anchor="middle" font-size="11" fill="var(--text-muted)">총 지출</text>
          <text x="80" y="94" text-anchor="middle" font-size="13" font-weight="700" fill="var(--text)">${escapeHtml(Math.round(totalSum / 10000).toLocaleString())}만원</text>
        </svg>
        <div class="chart-legend" style="flex:1;min-width:190px">
          ${legendRows}
        </div>
      </div>
    `;
  }

  function renderMetricBarChart(container, buckets, metricKey, formatValue, barColor = "#0284c7") {
    const { escapeHtml } = window.MarineLogic;
    if (!buckets || buckets.every((b) => (Number(b[metricKey]) || 0) === 0)) {
      container.innerHTML = `<div class="empty-state" style="width:100%">표시할 데이터가 없습니다.</div>`;
      return;
    }

    const maxVal = Math.max(...buckets.map((b) => Number(b[metricKey]) || 0), 1);
    const width = Math.max(520, buckets.length * 42);
    const height = 225;
    const padLeft = 14;
    const padRight = 14;
    const padTop = 28;
    const padBottom = 34;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const colW = plotW / buckets.length;
    const barW = Math.min(34, colW * 0.6);
    const valFont = buckets.length > 13 ? 9.5 : 11;
    const lblFont = buckets.length > 13 ? 10 : 11.5;

    const bars = buckets
      .map((b, idx) => {
        const val = Number(b[metricKey]) || 0;
        const barH = val > 0 ? Math.max(4, (val / maxVal) * plotH) : 2;
        const x = padLeft + idx * colW + (colW - barW) / 2;
        const y = padTop + plotH - barH;
        const labelX = padLeft + idx * colW + colW / 2;
        const shortVal = val > 0 ? formatValue(val, true) : "";

        return `
          <g class="chart-bar-group" data-chart-key="${escapeHtml(b.key)}" style="cursor:pointer">
            <title>${escapeHtml(b.label)}: ${escapeHtml(formatValue(val, false))} (${b.count}회 출항)</title>
            <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="5"
              fill="${val > 0 ? barColor : "var(--border)"}" opacity="${val > 0 ? "0.9" : "0.45"}"></rect>
            ${
              shortVal
                ? `<text x="${labelX}" y="${y - 6}" text-anchor="middle" font-size="${valFont}" font-weight="600" fill="var(--text-muted)">${escapeHtml(shortVal)}</text>`
                : ""
            }
            <text x="${labelX}" y="${height - 10}" text-anchor="middle" font-size="${lblFont}" fill="var(--text-muted)">${escapeHtml(b.label)}</text>
          </g>
        `;
      })
      .join("");

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="225" role="img" aria-label="통계 막대 차트">
        <line x1="${padLeft}" y1="${padTop + plotH}" x2="${width - padRight}" y2="${padTop + plotH}" stroke="var(--border)" stroke-width="1"/>
        ${bars}
      </svg>
    `;
  }

  function renderHorizontalBarChart(
    container,
    items,
    metricKey,
    formatValue,
    barColor = "#0ea5e9",
    drillAttr = "data-species-drill"
  ) {
    const { escapeHtml } = window.MarineLogic;
    if (!items || items.length === 0) {
      container.innerHTML = `<div class="empty-state" style="width:100%">표시할 데이터가 없습니다.</div>`;
      return;
    }

    const topItems = items.slice(0, 12);
    const maxVal = Math.max(...topItems.map((b) => Number(b[metricKey]) || 0), 1);

    container.innerHTML = `
      <div class="hbar-list">
        ${topItems
          .map((item) => {
            const val = Number(item[metricKey]) || 0;
            const pct = val > 0 ? Math.max(2, Math.round((val / maxVal) * 100)) : 0;
            const fillColor = item.color || barColor;
            return `
              <div class="hbar-row" ${drillAttr}="${escapeHtml(item.key)}" title="클릭해 해당 내역 보기">
                <span class="hbar-label">${escapeHtml(item.label)}</span>
                <div class="hbar-track">
                  <div class="hbar-fill" style="width:${pct}%;background:${fillColor}"></div>
                </div>
                <strong class="hbar-val">${escapeHtml(formatValue(val, false))}</strong>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  return {
    renderMonthlyBarChart,
    renderCategoryChart,
    renderMetricBarChart,
    renderHorizontalBarChart
  };
})();
