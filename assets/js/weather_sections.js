// Forecast rendering and in-place unit updates share the same display formatters.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CloseSnowWeatherSections = api;
}(typeof window !== "undefined" ? window : null, function () {
  "use strict";
  const FORECAST_TABS = Object.freeze([
    { key: "summary", label: "Summary" },
    { key: "snowfall", label: "Snowfall" },
    { key: "rainfall", label: "Rainfall" },
    { key: "temperature", label: "Temperature" },
    { key: "weather", label: "Weather" },
    { key: "daylight", label: "Daylight" },
  ]);
  const resolveTab = (key) => FORECAST_TABS.some((tab) => tab.key === key) ? key : "snowfall";
  const tabForKey = (activeTab, key) => {
    const index = FORECAST_TABS.findIndex((tab) => tab.key === resolveTab(activeTab));
    if (key === "Home") return FORECAST_TABS[0].key;
    if (key === "End") return FORECAST_TABS[FORECAST_TABS.length - 1].key;
    if (key === "ArrowRight") return FORECAST_TABS[(index + 1) % FORECAST_TABS.length].key;
    if (key === "ArrowLeft") return FORECAST_TABS[(index + FORECAST_TABS.length - 1) % FORECAST_TABS.length].key;
    return null;
  };
  const createRenderer = ({ state, formatters, compactDailySummary, weatherCode = {}, reportModel }) => {
    const MAX_DISPLAY_DAYS = 14;
    const STICKY_SINGLE_TABLE_SECTION_KEYS = Object.freeze({
      dailySummary: "daily-summary",
      snowfall: "snowfall",
      rainfall: "rainfall",
      temperature: "temperature",
      weather: "weather",
      sun: "sunrise-sunset",
    });

    const {
      asFiniteNumber: _asFiniteNumber,
      dayLabelHtml: _dayLabelHtml,
      escapeHtml: _escapeHtml,
      formatDayLabel: _formatDayLabel,
      measureUnit,
      rainColor: _rainColor,
      snowColor: _snowColor,
      tempColor: _tempColor,
    } = formatters;

    const _metricHtml = (value, kind, style, klass, options) => formatters.metricHtml(value, kind, style, klass, {
      mode: state.unitModes?.[kind], showTrace: state.layoutMode === "compact", ...options,
    });

    const _unit = kind => measureUnit(kind, state.unitModes?.[kind]);
    const _summaryOverride = () => {
      const mode = state.unitModes?.compact_summary;
      return mode === "metric" || mode === "imperial" ? mode : null;
    };
    const _summaryModes = () => {
      const mode = _summaryOverride();
      return mode
        ? { temp: mode, snow: mode, rain: mode }
        : state.unitModes || {};
    };
    const _summaryUnits = modes => ["temp", "snow", "rain"].map(kind => measureUnit(kind, modes[kind])).join(" / ");
    const _timeUnit = () => state.unitModes?.sun_time === "imperial" ? "12h" : "24h";
    const _heading = (title, unit) => `<h2>${title} <span class="forecast-unit">${unit}</span></h2>`;

    const _weatherEmoji = (rawCode) => {
      const helper = weatherCode.emojiForWeatherCode;
      return helper ? helper(rawCode) : "❓";
    };

    const _filterAttrs = (report) => {
      const passTypes = Array.isArray(report.pass_types) ? report.pass_types.join(",").toLowerCase() : "";
      const region = String(report.region || "").trim().toLowerCase();
      const country = String(report.country_code || report.country || "").trim().toUpperCase();
      const state = String(report.admin1 || "").trim().toUpperCase();
      const defaultResort = report.default_resort || report.ljcc_favorite ? "1" : "";
      return ` data-pass-types='${_escapeHtml(passTypes)}' data-region='${_escapeHtml(region)}' data-country='${_escapeHtml(country)}' data-state='${_escapeHtml(state)}' data-default-resort='${_escapeHtml(defaultResort)}'`;
    };

    const _isFavoriteResortId = (resortId) => state.favoriteResortIds.has(String(resortId || "").trim());

    const _favoriteButtonHtml = (report) => {
      const resortId = String(report.resort_id || "").trim();
      if (!resortId) return "";
      const active = _isFavoriteResortId(resortId);
      const label = active ? "Remove resort from favorites" : "Add resort to favorites";
      return `<button type='button' class='favorite-btn' data-resort-id='${_escapeHtml(resortId)}' data-favorite-active='${active ? "1" : "0"}' aria-pressed='${active ? "true" : "false"}' aria-label='${label}'><svg class='favorite-btn-icon favorite-btn-outline' aria-hidden='true' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'><path d='M12 21s-6.9-4.35-9.2-8.45C.9 9.18 2.03 5.5 5.58 4.6c2.12-.54 4.4.24 5.82 1.98 1.42-1.74 3.7-2.52 5.82-1.98 3.55.9 4.68 4.58 2.78 7.95C18.9 16.65 12 21 12 21Z'/></svg><svg class='favorite-btn-icon favorite-btn-filled' aria-hidden='true' viewBox='0 0 24 24' fill='currentColor'><path d='M12 21s-6.9-4.35-9.2-8.45C.9 9.18 2.03 5.5 5.58 4.6c2.12-.54 4.4.24 5.82 1.98 1.42-1.74 3.7-2.52 5.82-1.98 3.55.9 4.68 4.58 2.78 7.95C18.9 16.65 12 21 12 21Z'/></svg></button>`;
    };

    const _favoriteAllButtonHtml = (reports) => {
      const visibleIds = Array.from(new Set((reports || []).map((report) => String(report?.resort_id || "").trim()).filter(Boolean)));
      if (!visibleIds.length) return "";
      const allFavorited = visibleIds.every((resortId) => _isFavoriteResortId(resortId));
      const label = allFavorited ? "Remove all visible resorts from favorites" : "Favorite all visible resorts";
      return `<button type='button' class='favorite-btn favorite-all-btn' data-favorite-all='1' data-favorite-active='${allFavorited ? "1" : "0"}' aria-pressed='${allFavorited ? "true" : "false"}' aria-label='${label}'><svg class='favorite-btn-icon favorite-btn-outline' aria-hidden='true' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'><path d='M12 21s-6.9-4.35-9.2-8.45C.9 9.18 2.03 5.5 5.58 4.6c2.12-.54 4.4.24 5.82 1.98 1.42-1.74 3.7-2.52 5.82-1.98 3.55.9 4.68 4.58 2.78 7.95C18.9 16.65 12 21 12 21Z'/></svg><svg class='favorite-btn-icon favorite-btn-filled' aria-hidden='true' viewBox='0 0 24 24' fill='currentColor'><path d='M12 21s-6.9-4.35-9.2-8.45C.9 9.18 2.03 5.5 5.58 4.6c2.12-.54 4.4.24 5.82 1.98 1.42-1.74 3.7-2.52 5.82-1.98 3.55.9 4.68 4.58 2.78 7.95C18.9 16.65 12 21 12 21Z'/></svg></button>`;
    };

    const _displayName = reportModel.displayName;

    const _resortLinkHtml = (report) => {
      const text = _escapeHtml(_displayName(report));
      const resortId = String(report.resort_id || "").trim();
      return resortId
        ? `<a class='resort-link' href='resort/${encodeURIComponent(resortId)}'>${text}</a>`
        : text;
    };

    const _resortCellHtml = (report) => {
      const linkHtml = _resortLinkHtml(report);
      return `<td class='favorite-col'>${_favoriteButtonHtml(report)}</td><td class='query-col'><div class='resort-cell'><div class='resort-link-wrap'>${linkHtml}</div></div></td>`;
    };

    const _displayDays = () => {
      const raw = state.payload && Number(state.payload.forecast_days);
      if (Number.isFinite(raw) && raw > 0) return Math.max(0, Math.min(MAX_DISPLAY_DAYS, raw - 1));
      return MAX_DISPLAY_DAYS;
    };

    const _dailyAt = reportModel.dailyAt;
    const _weeklySnowfall = reportModel.weeklySnowfall;

    const _dayLabelFor = (report, index) => {
      if (index === 0) return "Today";
      const label = _formatDayLabel(_dailyAt(report, index).date);
      if (label) return label;
      return `day ${index + 1}`;
    };

    const _fallbackDayLabels = (count) => Array.from({ length: count }, (_, idx) => (idx === 0 ? "Today" : `day ${idx + 1}`));

    const _emptyStateRow = (colspan, message) => `<tr><td class="empty-state-cell" colspan="${colspan}">${_escapeHtml(message)}</td></tr>`;

    const _overviewLocation = (report) => {
      const parts = [report?.city, report?.admin1 || report?.country_code]
        .map((value) => String(value || "").trim())
        .filter(Boolean);
      return parts.join(", ") || String(report?.region || "Mountain forecast").trim();
    };

    const _overviewValue = (kind, value, modes) => {
      const numeric = _asFiniteNumber(value);
      if (numeric === null) return `<span class="overview-value">--</span>`;
      const display = compactDailySummary.formatValue(kind, numeric, modes[kind]);
      return `<span class="overview-value" data-compact-unit-kind="${kind}" data-compact-metric-value="${numeric.toFixed(6)}">${display}</span>`;
    };

    const _renderForecastOverview = (reports) => {
      const snowSorted = [...reports].sort((a, b) => (_weeklySnowfall(b) || 0) - (_weeklySnowfall(a) || 0));
      const hasSnow = snowSorted.some((report) => (_weeklySnowfall(report) || 0) > 0);
      const candidates = (hasSnow
        ? snowSorted
        : [...reports].sort((a, b) => (Number(b?.week1_total_rain_mm) || 0) - (Number(a?.week1_total_rain_mm) || 0)))
        .slice(0, 3);
      const outlookKind = hasSnow ? "snow" : "rain";
      const outlookLabel = hasSnow ? "7-day snow" : "7-day rain";
      const modes = _summaryModes();
      const outlookUnit = measureUnit(outlookKind, modes[outlookKind]);
      const cards = candidates.map((report, index) => {
        const today = _dailyAt(report, 0);
        const code = today.weather_code;
        const weatherTitle = weatherCode.descriptionForWeatherCode?.(code) || "Weather unavailable";
        return `
          <article class="snow-pick-card">
            <div class="snow-pick-card-topline">
              <span class="snow-pick-rank">#${index + 1}</span>
              <span class="snow-pick-weather" title="${_escapeHtml(weatherTitle)}">${_weatherEmoji(code)}</span>
            </div>
            <h3>${_resortLinkHtml(report)}</h3>
            <p>${_escapeHtml(_overviewLocation(report))}</p>
            <div class="snow-pick-metrics">
              <span><small>${outlookLabel}</small><strong>${_overviewValue(outlookKind, hasSnow ? _weeklySnowfall(report) : report?.week1_total_rain_mm, modes)}<em data-compact-unit-label="${outlookKind}">${outlookUnit}</em></strong></span>
              <span><small>Today high</small><strong>${_overviewValue("temp", today.temperature_max_c, modes)}<em data-compact-unit-label="temp">${measureUnit("temp", modes.temp)}</em></strong></span>
            </div>
          </article>`;
      }).join("");
      const empty = `
        <div class="overview-empty">
          <strong>No resorts found</strong>
          <span>Try another search or adjust your filters.</span>
        </div>`;
      return `
        <section class="forecast-overview" aria-labelledby="forecast-overview-title">
          <div class="overview-heading">
            <h2 id="forecast-overview-title">${hasSnow ? "Most snow this week" : "Precipitation this week"}</h2>
          </div>
          <div class="snow-pick-grid">${cards || empty}</div>
        </section>`;
    };

    const calendarMonthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const calendarWeekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

    const _mobileForecastTable = (reports, emptyMessage, rowDefs, groupTotals = () => "") => {
      if (!reports.length) return `<p class="mobile-table-empty">${_escapeHtml(emptyMessage)}</p>`;
      const count = Math.max(1, _displayDays());
      const now = new Date();
      const today = state.previewDate || new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10);
      const { history, forecast, rows } = reportModel.forecastTableTimeline(reports, count, today);
      const calendar = history.concat(forecast);
      const todayIndex = calendar.indexOf(today);
      const startIndex = todayIndex >= 0 ? todayIndex : Math.min(history.length, calendar.length - 1);
      const headings = calendar.map((date, index) => {
        const anchor = index === startIndex ? " data-table-anchor" : "";
        if (!date) return `<th scope="col"${anchor}>Day ${index - history.length + 1}</th>`;
        const day = new Date(date);
        const weekday = calendarWeekday.format(day);
        const monthDay = calendarMonthDay.format(day);
        const past = index < history.length;
        const current = date === today;
        return `<th scope="col" aria-label="${past ? "History" : "Forecast"}, ${weekday}, ${monthDay}"${past ? ' class="mobile-history-day"' : ''}${anchor}${current ? ' aria-current="date"' : ""}>
          <span class="day-label-weekday">${current ? "Today" : weekday}</span>
          <time datetime="${date}">${day.getUTCDate() === 1 ? monthDay : day.getUTCDate()}</time></th>`;
      }).join("");
      const paired = rowDefs.length > 1;
      const span = calendar.length + (paired ? 1 : 0);
      const groups = rows.map(({ report, days }) => {
        const readings = rowDefs.map(({ label, cell }) => `<tr>${paired ? `<th scope="row" class="mobile-metric-label">${label}</th>` : ""}${days.map((day, index) => cell(day, index === todayIndex ? "mobile-today" : "")).join("")}</tr>`).join("");
        return `<tbody${_filterAttrs(report)}>
          <tr><th scope="rowgroup" colspan="${span}" class="mobile-resort-heading"><div class="mobile-resort-line">
            <div class="mobile-resort-info"><span class="mobile-resort-name">${_resortLinkHtml(report)}</span>${groupTotals(report)}</div>
            ${_favoriteButtonHtml(report)}
          </div></th></tr>${readings}
        </tbody>`;
      }).join("");
      const range = dates => calendarMonthDay.formatRange(new Date(dates[0]), new Date(dates[dates.length - 1]));
      const pastRange = history.length ? `<span>History <b>${range(history)}</b></span>` : "";
      const forecastRange = !forecast.length ? "" : forecast[0]
        ? `<span>${history.length ? "Forecast " : ""}<b>${range(forecast)}</b></span>` : `<span>${count} forecast days</span>`;
      return `<div class="mobile-forecast-tools"><span class="mobile-date-ranges">${pastRange}${forecastRange}</span>${_favoriteAllButtonHtml(reports)}</div>
        <div class="mobile-forecast-wrap" tabindex="0" role="region" aria-label="Daily weather by resort">
          <table class="mobile-forecast-table" style="--days:${calendar.length};--label-width:${paired ? "48px" : "0px"}">
            ${paired ? `<colgroup><col class="mobile-metric-col"><col span="${calendar.length}"></colgroup>` : ""}
            <thead><tr>${paired ? '<th scope="col" class="mobile-metric-label"><span class="sr-only">Metric</span></th>' : ""}${headings}</tr></thead>
            ${groups}
          </table>
        </div>`;
    };

    const _tableSection = (kind, heading, table) => `<section class="forecast-section forecast-section-${kind}">
        <div class="section-header">${heading}</div>
        ${table}
      </section>`;

    const _renderCompactGridTable = (reports, emptyMessage, unitModes) => {
      if (state.layoutMode === "compact") {
        const cell = (day, dateClass) => `<td class="mobile-summary-day ${dateClass}">${compactDailySummary.mobileDayHtml(day, unitModes)}</td>`;
        return _mobileForecastTable(reports, emptyMessage, [{ cell }]);
      }
      const dayCell = day => {
        const style = compactDailySummary.dayStyle(day);
        const styleAttr = style ? ` style='${style}'` : "";
        return `<td class='compact-day-cell'${styleAttr}>${compactDailySummary.dayCellHtml(day, { unitModes })}</td>`;
      };
      const displayDays = _displayDays();
      const labels = reports.length
        ? Array.from({ length: displayDays }, (_, idx) => compactDailySummary.dayLabelFor(_dailyAt(reports[0], idx), idx))
        : _fallbackDayLabels(displayDays);
      const rows = reports.length ? reports.map((report) => {
        const attrs = _filterAttrs(report);
        const cells = Array.from({ length: displayDays }, (_, idx) => dayCell(_dailyAt(report, idx))).join("");
        return `<tr${attrs}>${_resortCellHtml(report)}${cells}</tr>`;
      }).join("") : _emptyStateRow(2 + Math.max(1, displayDays), emptyMessage);
      return `<div
            class="compact-grid-mobile-wrap"
            id="compact-grid-mobile-wrap"
            data-sticky-single-table-section="${STICKY_SINGLE_TABLE_SECTION_KEYS.dailySummary}"
            data-sticky-leading-cols="2"
            data-sticky-header-rows="1"
            data-sticky-max-visible-rows="5"
          >
            <table class="compact-grid-mobile-table" id="compact-grid-mobile-table">
              <colgroup><col class='col-favorite'><col class='col-query'>${Array.from({ length: displayDays }, () => "<col class='col-compact-day'>").join("")}</colgroup>
              <thead><tr><th class='favorite-col favorite-head'>${_favoriteAllButtonHtml(reports)}</th><th class='query-col'>Resort</th>${labels.map((label) => `<th>${_dayLabelHtml(label)}</th>`).join("")}</tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>`;
    };

    const _renderPrecipTable = (kind, reports, options, emptyMessage) => {
      if (state.layoutMode === "compact") {
        const daily = (day, dateClass) => {
          const value = options.daily(day);
          return _metricHtml(value, kind, options.color(value), dateClass, { missing: "—" });
        };
        const totals = report => {
          const amount = value => _metricHtml(value, kind, "", "", { tag: "b", missing: "—" });
          return `<span class="mobile-week-totals"><span>Week 1 ${amount(options.week1(report))}</span><span>Week 2 ${amount(options.week2(report))}</span></span>`;
        };
        return _mobileForecastTable(reports, emptyMessage, [{ cell: daily }], totals);
      }
      const displayDays = _displayDays();
      const dayLabels = reports.length
        ? Array.from({ length: displayDays }, (_, idx) => _dayLabelFor(reports[0], idx))
        : _fallbackDayLabels(displayDays);
      const favoriteAllButton = _favoriteAllButtonHtml(reports);
      const resortHeader = `<th rowspan='2' class='favorite-col favorite-head'>${favoriteAllButton}</th><th rowspan='2' class='query-col'>Resort</th>`;
      const tableCell = (value, klass) => _metricHtml(value, kind, options.color(value), klass);
      const rows = reports.map((report) => {
        const weekly = [options.week1(report), options.week2(report)].map(value => tableCell(value, "week-col-cell"));
        const daily = dayLabels.map((_, index) => tableCell(options.daily(_dailyAt(report, index)), "day-col-cell"));
        return `<tr${_filterAttrs(report)}>${_resortCellHtml(report)}${weekly.join("")}${daily.join("")}</tr>`;
      }).join("");
      return `<div class="${options.prefix}-sticky-wrap desktop-only" id="${options.prefix}-sticky-wrap"
          data-sticky-single-table-section="${options.sectionKey}" data-sticky-leading-cols="4" data-sticky-header-rows="2" data-sticky-max-visible-rows="10">
        <table class="${options.prefix}-sticky-table">
          <colgroup><col class='col-favorite'><col class='col-query'><col class='col-week'><col class='col-week'>${"<col class='col-day'>".repeat(displayDays)}</colgroup>
          <thead><tr>${resortHeader}<th colspan='2' class='week-group'>Weekly</th><th colspan='${displayDays}'>Daily</th></tr>
            <tr><th class='week-col-cell'>week 1</th><th class='week-col-cell'>week 2</th>${dayLabels.map((label) => `<th class='day-col-cell'>${_dayLabelHtml(label)}</th>`).join("")}</tr></thead>
          <tbody>${rows || _emptyStateRow(4 + displayDays, emptyMessage)}</tbody>
        </table>
      </div>`;
    };

    const _chartViewToggle = (kind, title, tableView) => `
      <button type="button" id="${kind}-view-toggle" class="precip-view-toggle" role="switch" aria-label="${title} table view" aria-checked="${tableView}">
        <span aria-hidden="true">Bar chart</span><span aria-hidden="true">Table</span>
      </button>`;
    const _chartCalendarLabel = (date, weekday) =>
      `<span class="precip-weekday">${weekday}</span><span class="precip-date">${Number(date.slice(8))}</span>`;
    const PRECIP_PERIODS = ["00–08", "08–16", "16–24"];
    const chartDateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const _precipValue = (kind, value) => formatters.formatMeasure(value, kind, state.unitModes?.[kind], { compact: true });

    const renderPrecipReading = (date, values) => {
      const kind = resolveTab(state.forecastTab) === "rainfall" ? "rain" : "snow";
      const labels = [`${chartDateFormat.format(new Date(date))} · Total`, ...PRECIP_PERIODS, "Mean / 8h"];
      return labels.map((label, index) => {
        const value = values[index];
        const reading = value === null ? "No data"
          : `<span class="reading-value">${_escapeHtml(_precipValue(kind, value))}</span> <span class="reading-unit">${_unit(kind)}</span>`;
        return `<div><dt>${_escapeHtml(label)}</dt><dd>${reading}</dd></div>`;
      }).join("");
    };
    const _precipLabels = (kind, name, date, values) => {
      const amounts = values.map(value => value === null ? "No data" : `${_precipValue(kind, value)} ${_unit(kind)}`);
      const details = PRECIP_PERIODS.map((period, i) => `${period}: ${amounts[i + 1]}`);
      const label = `${name} · ${date} · Total: ${amounts[0]} · ${details.join(" · ")} · Mean: ${amounts[4]}`;
      return { label, total: values[0] === null ? "—" : _precipValue(kind, values[0]) };
    };
    const _precipLegend = kind => `Daily total (${_unit(kind)})`;
    const _renderPrecipChart = (title, kind, reports, options, emptyMessage) => {
      const today = state.previewDate ? new Date(`${state.previewDate}T12:00:00`) : new Date();
      const { dates, rows, maximumDaily } = reportModel.precipitationTimeline(reports, options, today);
      const range = chartDateFormat.formatRange(new Date(dates[0].date), new Date(dates[dates.length - 1].date));
      const calendar = dates.map(({ date, offset }) => {
        const weekday = _formatDayLabel(date).split(" ")[1];
        return _chartCalendarLabel(date, offset === 0 ? "Today" : weekday);
      });
      const chartBodies = rows.map(({ report, days }) => {
        const name = report.resort_id || _displayName(report);
        const selectedIndex = dates.findIndex(({ date }) => state.precipReading === `${name}/${date}`);
        let reading = "";
        const cells = days.map((day, index) => {
          const { date, offset } = dates[index];
          const key = `${name}/${date}`;
          const selected = index === selectedIndex;
          const focusable = selectedIndex === -1 ? offset === 0 : selected;
          const values = [day.total, ...day.amounts, day.mean];
          const { label, total } = _precipLabels(kind, _displayName(report), date, values);
          if (selected) reading = renderPrecipReading(date, values);
          const fraction = maximumDaily > 0 && day.total !== null ? day.total / maximumDaily : 0;
          return `<td class="precip-bar-cell${offset === 0 ? " precip-today" : ""}">
            <button class="precip-day" type="button"${offset === 0 ? ' aria-current="date"' : ""} data-reading-key="${_escapeHtml(key)}" data-date="${date}" data-chart-values="${JSON.stringify(values)}" aria-pressed="${selected}" tabindex="${focusable ? 0 : -1}" aria-label="${_escapeHtml(label)}">
              <span class="precip-daily-mark" style="--fraction:${fraction}"><span>${_escapeHtml(total)}</span></span>
              <span class="precip-calendar" aria-hidden="true">${calendar[index]}</span>
            </button></td>`;
        }).join("");
        return `<tbody${_filterAttrs(report)} data-chart-name="${_escapeHtml(_displayName(report))}">
          <tr><th scope="rowgroup" colspan="${dates.length}" class="precip-resort-heading">
            <div class="precip-pinned">${_resortLinkHtml(report)}${_favoriteButtonHtml(report)}</div></th></tr>
          <tr>${cells}</tr>
          <tr class="precip-detail-row"${reading ? "" : " hidden"}><td colspan="${dates.length}">
            <dl class="precip-pinned precip-reading" aria-live="polite">${reading}</dl>
          </td></tr></tbody>`;
      });
      if (!chartBodies.length) chartBodies.push(`<tbody>${_emptyStateRow(dates.length, emptyMessage)}</tbody>`);
      return `<div class="precip-legend">
          <strong>${_escapeHtml(range)}</strong><span data-chart-unit>${_precipLegend(kind)}</span>${_favoriteAllButtonHtml(reports)}
        </div>
        <div class="precip-chart-wrap" tabindex="0" role="region" aria-label="${title} chart by resort">
          <div class="precip-chart-track" style="--date-count:${dates.length}">
            ${chartBodies.map(body => `<div class="precip-chart-group">
              <table class="precip-chart precip-chart-${kind}">${body}</table>
            </div>`).join("")}
          </div>
        </div>`;
    };

    const _renderPrecipSection = (title, kind, reports, options, emptyMessage) => {
      const compact = state.layoutMode === "compact";
      const tableView = !compact || state.precipView === "table";
      return `<section class="forecast-section forecast-section-precip${tableView ? "" : " precip-chart-section"}">
        <div class="section-header${compact ? " precip-header" : ""}">
          ${tableView ? _heading(title, _unit(kind)) : `<h2>${title}</h2>`}
          ${compact ? _chartViewToggle(kind, title, tableView) : ""}
        </div>
        ${tableView ? _renderPrecipTable(kind, reports, options, emptyMessage) : _renderPrecipChart(title, kind, reports, options, emptyMessage)}
      </section>`;
    };

    const _tempDisplay = value => String(Number(formatters.formatMeasure(value, "temp", state.unitModes?.temp)));
    const _tempLabel = (name, date, low, high) => {
      const reading = value => value === null ? "No data" : _tempDisplay(value) + _unit("temp");
      return `${name} · ${date} · Low: ${reading(low)} · High: ${reading(high)}`;
    };
    const _tempLegend = () => `Low–high (${_unit("temp")})`;
    const _freezing = () => `${_tempDisplay(0)}° freezing`;
    const _renderTemperatureChart = (reports, emptyMessage) => {
      const today = state.previewDate ? new Date(`${state.previewDate}T12:00:00`) : new Date();
      const { dates, rows, minimum, maximum } = reportModel.temperatureTimeline(reports, today);
      const percent = value => (value - minimum) * 100 / (maximum - minimum);
      const endpoint = (value, side) => value === null ? "" :
        `<span class="temp-end temp-${side}" style="bottom:${percent(value)}%">${_tempDisplay(value)}</span>`;
      const calendar = dates.map(({ date, offset }) => _chartCalendarLabel(date, offset === 0 ? "Today" : _formatDayLabel(date).split(" ")[1]));
      const chartRows = rows.map(({ report, days }) => {
        const cells = days.map(({ low, high }, index) => {
          const { date, offset } = dates[index];
          const label = _tempLabel(_displayName(report), date, low, high);
          let bar = "";
          if (low !== null && high !== null) {
            const cold = high <= 0 ? 100 : low >= 0 ? 0 : -low * 100 / (high - low);
            bar = `<i class="temp-range-bar" style="--low:${percent(low)}%;--high:${percent(high)}%;--cold:${cold}%"></i>`;
          }
          const mark = bar || (low === null && high === null ? '<span class="temp-missing">—</span>' :
            `<i class="temp-point" style="bottom:${percent(low ?? high)}%"></i>`);
          return `<td class="precip-bar-cell${offset === 0 ? " precip-today" : ""}"${offset === 0 ? ' aria-current="date"' : ""} data-date="${date}" data-chart-values="${JSON.stringify([low, high])}">
            <span class="sr-only">${_escapeHtml(label)}</span>
            <div class="temp-range-track" aria-hidden="true">${mark}${endpoint(high, "high")}${endpoint(low, "low")}</div>
            <span class="precip-calendar" aria-hidden="true">${calendar[index]}</span>
          </td>`;
        }).join("");
        return `<tbody${_filterAttrs(report)} data-chart-name="${_escapeHtml(_displayName(report))}">
          <tr><th scope="rowgroup" colspan="${dates.length}" class="precip-resort-heading">
            <div class="precip-pinned">${_resortLinkHtml(report)}${_favoriteButtonHtml(report)}</div></th></tr>
          <tr>${cells}</tr></tbody>`;
      }).join("");
      const range = chartDateFormat.formatRange(new Date(dates[0].date), new Date(dates[dates.length - 1].date));
      return `<div class="precip-legend">
          <strong>${range}</strong><span data-chart-unit>${_tempLegend()}</span><span><i class="temp-freeze-key"></i><span data-freezing>${_freezing()}</span></span>${_favoriteAllButtonHtml(reports)}
        </div>
        <div class="precip-chart-wrap" tabindex="0" role="region" aria-label="Daily temperature ranges by resort">
          <table class="precip-chart temp-range-chart" style="--date-count:${dates.length};--freezing:${percent(0)}%">
            <colgroup>${"<col>".repeat(dates.length)}</colgroup>
            ${chartRows || `<tbody>${_emptyStateRow(dates.length, emptyMessage)}</tbody>`}
          </table>
        </div>`;
    };

    const _renderTemperatureTable = (reports, emptyMessage) => {
      const tempCell = (value, dateClass = "") => _metricHtml(value, "temp", _tempColor(value), dateClass, { missing: state.layoutMode === "compact" ? "—" : "" });
      if (state.layoutMode === "compact") {
        return _mobileForecastTable(reports, emptyMessage, [
          { label: "High", cell: (day, dateClass) => tempCell(day.temperature_max_c, dateClass) },
          { label: "Low", cell: (day, dateClass) => tempCell(day.temperature_min_c, dateClass) },
        ]);
      }
      const cellsForDay = day => tempCell(day.temperature_min_c) + tempCell(day.temperature_max_c);
      const displayDays = _displayDays();
      const labels = reports.length
        ? Array.from({ length: displayDays }, (_, idx) => _dayLabelFor(reports[0], idx))
        : _fallbackDayLabels(displayDays);
      const rows = reports.length ? reports.map((report) => {
        const attrs = _filterAttrs(report);
        const cells = Array.from({ length: displayDays }, (_, idx) => cellsForDay(_dailyAt(report, idx))).join("");
        return `<tr${attrs}>${_resortCellHtml(report)}${cells}</tr>`;
      }).join("") : _emptyStateRow(2 + Math.max(1, displayDays * 2), emptyMessage);
      return `<div
            class="temperature-sticky-wrap"
            id="temperature-sticky-wrap"
            data-sticky-single-table-section="${STICKY_SINGLE_TABLE_SECTION_KEYS.temperature}"
            data-sticky-leading-cols="2"
            data-sticky-header-rows="2"
            data-sticky-max-visible-rows="10"
          >
            <table class="temperature-single-table" id="temperature-single-table">
              <colgroup><col class="col-favorite"><col class="col-query">${Array.from({ length: displayDays * 2 }, () => "<col class='col-temp'>").join("")}</colgroup>
              <thead><tr><th rowspan='2' class='favorite-col favorite-head'>${_favoriteAllButtonHtml(reports)}</th><th rowspan='2' class='query-col'>Resort</th>${labels.map((label) => `<th colspan='2'>${_dayLabelHtml(label)}</th>`).join("")}</tr><tr>${Array.from({ length: displayDays }, () => "<th>min</th><th>max</th>").join("")}</tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>`;
    };

    const _renderTemperatureSection = (reports, emptyMessage = "No resorts match the current filters.") => {
      const compact = state.layoutMode === "compact";
      const tableView = !compact || state.temperatureView === "table";
      const header = `<div class="section-header${compact ? " precip-header" : ""}">
        ${tableView ? _heading("Temperature", _unit("temp")) : "<h2>Temperature</h2>"}
        ${compact ? _chartViewToggle("temp", "Temperature", tableView) : ""}
      </div>`;
      const body = tableView ? _renderTemperatureTable(reports, emptyMessage) : _renderTemperatureChart(reports, emptyMessage);
      return `<section class="forecast-section forecast-section-temperature${tableView ? "" : " precip-chart-section"}">${header}${body}</section>`;
    };

    const _renderWeatherTable = (reports, emptyMessage = "No resorts match the current filters.") => {
      if (state.layoutMode === "compact") {
        const condition = (day, dateClass) => {
          const code = day.weather_code;
          const title = weatherCode.descriptionForWeatherCode?.(code) || "Weather unavailable";
          if (_asFiniteNumber(code) === null) return `<td class="${dateClass}" aria-label="Weather unavailable">—</td>`;
          return `<td class="mobile-condition ${dateClass}"><span aria-hidden="true">${_weatherEmoji(code)}</span>${_escapeHtml(title)}</td>`;
        };
        return _mobileForecastTable(reports, emptyMessage, [{ cell: condition }]);
      }
      const displayDays = _displayDays();
      const labels = reports.length
        ? Array.from({ length: displayDays }, (_, idx) => _dayLabelFor(reports[0], idx))
        : _fallbackDayLabels(displayDays);
      const weatherCells = (report) => Array.from({ length: displayDays }, (_, idx) => {
        const code = _dailyAt(report, idx).weather_code;
        const title = weatherCode.descriptionForWeatherCode?.(code) || "Weather unavailable";
        return `<td class='weather-emoji-cell' title='${_escapeHtml(title)}'>${_weatherEmoji(code)}</td>`;
      }).join("");
      const rows = reports.length ? reports.map((report) => `<tr${_filterAttrs(report)}>${_resortCellHtml(report)}${weatherCells(report)}</tr>`).join("") : _emptyStateRow(2 + Math.max(1, displayDays), emptyMessage);
      return `<div
            class='weather-table-wrap'
            id='weather-table-wrap'
            data-sticky-single-table-section='${STICKY_SINGLE_TABLE_SECTION_KEYS.weather}'
            data-sticky-leading-cols='2'
            data-sticky-header-rows='1'
            data-sticky-max-visible-rows='10'
          >
            <table class='weather-table' id='weather-table'>
              <colgroup><col class='col-favorite'><col class='col-query'>${Array.from({ length: displayDays }, () => "<col class='col-weather'>").join("")}</colgroup>
              <thead><tr><th class='favorite-col favorite-head'>${_favoriteAllButtonHtml(reports)}</th><th class='query-col'>Resort</th>${labels.map((label) => `<th>${_dayLabelHtml(label)}</th>`).join("")}</tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>`;
    };

    const hhmm = (raw, mode = "metric") => {
      const text = String(raw || "").trim();
      if (!text) return "";
      const value = text.includes("T") ? text.split("T", 2)[1].slice(0, 5) : text.slice(0, 5);
      if (mode !== "imperial") return value;
      const match = /^(\d{2}):(\d{2})$/.exec(value);
      if (!match) return value;
      const hour24 = Number(match[1]);
      if (!Number.isFinite(hour24)) return value;
      const minute = match[2];
      const suffix = hour24 >= 12 ? "PM" : "AM";
      const hour12 = hour24 % 12 || 12;
      return `${hour12}:${minute} ${suffix}`;
    };

    const _renderSunTable = (reports, emptyMessage) => {
      const timeCell = (time, dateClass) => {
        const classAttr = dateClass ? ` class="${dateClass}"` : "";
        const raw = hhmm(time);
        if (!raw && state.layoutMode === "compact") return `<td${classAttr}>—</td>`;
        return `<td${classAttr} data-sun-time-raw="${_escapeHtml(raw)}">${_escapeHtml(hhmm(raw, state.unitModes?.sun_time))}</td>`;
      };
      const sunrise = (day, dateClass) => timeCell(day.sunrise_local_hhmm || day.sunrise_iso, dateClass);
      const sunset = (day, dateClass) => timeCell(day.sunset_local_hhmm || day.sunset_iso, dateClass);
      if (state.layoutMode === "compact") {
        return _mobileForecastTable(reports, emptyMessage, [
          { label: "Sunrise", cell: sunrise }, { label: "Sunset", cell: sunset },
        ]);
      }
      const cellsForDay = day => sunrise(day) + sunset(day);
      const displayDays = _displayDays();
      const labels = reports.length
        ? Array.from({ length: displayDays }, (_, idx) => _dayLabelFor(reports[0], idx))
        : _fallbackDayLabels(displayDays);
      const totalColumns = 2 + (displayDays * 2);
      const rows = reports.length ? reports.map((report) => {
        const attrs = _filterAttrs(report);
        const cells = Array.from({ length: displayDays }, (_, idx) => cellsForDay(_dailyAt(report, idx))).join("");
        return `<tr${attrs}>${_resortCellHtml(report)}${cells}</tr>`;
      }).join("") : _emptyStateRow(totalColumns, emptyMessage);
      return `<div
            class="sun-single-wrap"
            id="sun-single-wrap"
            data-sticky-single-table-section="${STICKY_SINGLE_TABLE_SECTION_KEYS.sun}"
            data-sticky-leading-cols="2"
            data-sticky-header-rows="2"
            data-sticky-max-visible-rows="10"
          >
            <table class="sun-single-table" id="sun-single-table">
              <colgroup><col class="col-favorite"><col class="col-query">${Array.from({ length: displayDays * 2 }, () => "<col class='col-sun'>").join("")}</colgroup>
              <thead><tr><th rowspan='2' class='favorite-col favorite-head'>${_favoriteAllButtonHtml(reports)}</th><th rowspan='2' class='query-col'>Resort</th>${labels.map((label) => `<th colspan='2'>${_dayLabelHtml(label)}</th>`).join("")}</tr><tr>${Array.from({ length: displayDays }, () => "<th>sunrise</th><th>sunset</th>").join("")}</tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>`;
    };

    const render = (reports, emptyMessage) => {
      const activeTab = resolveTab(state.forecastTab);
      const renderers = {
        summary: () => {
          const modes = _summaryModes();
          return _tableSection("daily", _heading("Daily Summary", _summaryUnits(modes)), _renderCompactGridTable(reports, emptyMessage, modes));
        },
        snowfall: () => _renderPrecipSection("Snowfall", "snow", reports, {
          prefix: "snowfall", sectionKey: STICKY_SINGLE_TABLE_SECTION_KEYS.snowfall,
          week1: (report) => report.week1_total_snowfall_cm,
          week2: (report) => report.week2_total_snowfall_cm,
          daily: (day) => day.snowfall_cm, blockField: "snowfall_8h_cm", color: _snowColor,
        }, emptyMessage),
        rainfall: () => _renderPrecipSection("Rainfall", "rain", reports, {
          prefix: "rain", sectionKey: STICKY_SINGLE_TABLE_SECTION_KEYS.rainfall,
          week1: (report) => report.week1_total_rain_mm,
          week2: (report) => report.week2_total_rain_mm,
          daily: (day) => day.rain_mm, blockField: "rain_8h_mm", color: _rainColor,
        }, emptyMessage),
        temperature: () => _renderTemperatureSection(reports, emptyMessage),
        weather: () => _tableSection("weather", "<h2>Weather</h2>", _renderWeatherTable(reports, emptyMessage)),
        daylight: () => _tableSection("sun", _heading("Sunrise / Sunset", _timeUnit()),
          _renderSunTable(reports, emptyMessage)),
      };
      const tabs = FORECAST_TABS.map(({ key, label }) => {
        const selected = key === activeTab;
        return `<button type="button" class="forecast-tab${selected ? " is-active" : ""}" id="forecast-tab-${key}" role="tab" data-forecast-tab="${key}" aria-selected="${selected}" aria-controls="forecast-panel-${key}" tabindex="${selected ? "0" : "-1"}">${label}</button>`;
      }).join("");
      // Inactive tables are not created, keeping large resort collections responsive.
      const panels = FORECAST_TABS.map(({ key }) => `<div class="forecast-panel" id="forecast-panel-${key}" role="tabpanel" aria-labelledby="forecast-tab-${key}"${key === activeTab ? ' tabindex="0"' : ' hidden'}>${key === activeTab ? renderers[key]() : ""}</div>`).join("");
      return `${_renderForecastOverview(reports)}<div class="forecast-workspace"><div class="forecast-tabs" role="tablist" aria-label="Forecast view">${tabs}</div>${panels}</div>`;
    };

    // Unit changes leave scroll containers, sticky sizing, focus and the selected day intact.
    // Batch reads separately from writes. Only animate readings inside the
    // viewport and their scroller, even for tables with thousands of cells.
    const applyUnitText = (root, changes) => {
      const view = root.ownerDocument?.defaultView;
      const animate = view?.matchMedia?.("(prefers-reduced-motion: no-preference)").matches;
      if (!animate || !changes.length) {
        for (const { node, text } of changes) node.textContent = text;
        return;
      }

      const range = root.ownerDocument.createRange();
      const scroller = root.querySelector("[data-sticky-single-table-section], .mobile-forecast-wrap, .precip-chart-wrap");
      const bounds = scroller?.getBoundingClientRect();
      for (const change of changes) {
        const { node } = change;
        if (node.classList.contains("sr-only")) continue;
        const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height || rect.bottom <= 0 || rect.right <= 0 ||
            rect.top >= view.innerHeight || rect.left >= view.innerWidth) continue;
        if (bounds && scroller.contains(node) && (rect.bottom <= bounds.top || rect.top >= bounds.bottom ||
            rect.right <= bounds.left || rect.left >= bounds.right)) continue;
        // The old text may be right-aligned or share a line with a unit.
        range.selectNodeContents(node);
        change.left = range.getBoundingClientRect().left;
      }
      const layers = [];
      for (const { node, text, left } of changes) {
        if (left === undefined) {
          node.textContent = text;
          continue;
        }
        // Only the new value belongs to the DOM text. A second press replaces
        // the transient layer, so an earlier animation cannot restore old data.
        const layer = node.ownerDocument.createElement("span");
        layer.className = "unit-swap";
        layer.dataset.previous = node.textContent;
        const current = node.ownerDocument.createElement("span");
        current.textContent = text;
        layer.appendChild(current);
        const finish = () => layer.replaceWith(current.firstChild);
        current.addEventListener("animationend", finish, { once: true });
        current.addEventListener("animationcancel", finish, { once: true });
        node.replaceChildren(layer);
        layers.push({ layer, left });
      }

      // Keep outgoing digits and their units at their original positions when
      // the converted reading has a different width (e.g. 152 cm to 60 in).
      const offsets = layers.map(({ layer, left }) => left - layer.getBoundingClientRect().left);
      layers.forEach(({ layer }, i) => {
        if (Math.abs(offsets[i]) > 0.5) layer.style.setProperty("--unit-offset", `${offsets[i]}px`);
      });
    };

    const updateSummary = (root, kind, setText) => {
      const all = kind === "compact_summary";
      if (!all && _summaryOverride()) return;
      const modes = _summaryModes();
      const match = all ? "" : `="${kind}"`;
      root.querySelectorAll(`[data-compact-unit-kind${match}]`).forEach(node => {
        const key = node.dataset.compactUnitKind;
        const value = Number(node.dataset.compactMetricValue);
        const text = node.closest(".summary-amount")
          ? formatters.formatMeasure(value, key, modes[key], { compact: true })
          : compactDailySummary.formatValue(key, value, modes[key]);
        setText(node, text);
      });
      root.querySelectorAll(`[data-compact-unit-label${match}]`).forEach(node => {
        const key = node.dataset.compactUnitLabel;
        setText(node, measureUnit(key, modes[key]));
      });
      if (state.forecastTab === "summary") setText(root.querySelector(".forecast-unit"), _summaryUnits(modes));
    };

    const updateChart = (root, kind, setText) => {
      const temp = kind === "temp";
      setText(root.querySelector("[data-chart-unit]"), temp ? _tempLegend() : _precipLegend(kind));
      if (temp) setText(root.querySelector("[data-freezing]"), _freezing());
      root.querySelectorAll("[data-chart-name]").forEach(row => {
        const name = row.dataset.chartName;
        row.querySelectorAll("[data-chart-values]").forEach(day => {
          const values = JSON.parse(day.dataset.chartValues);
          const date = day.dataset.date;
          if (temp) {
            const [low, high] = values;
            setText(day.querySelector(".sr-only"), _tempLabel(name, date, low, high));
            if (low !== null) setText(day.querySelector(".temp-low"), _tempDisplay(low));
            if (high !== null) setText(day.querySelector(".temp-high"), _tempDisplay(high));
            return;
          }
          const { label, total } = _precipLabels(kind, name, date, values);
          setText(day.querySelector(".precip-daily-mark span"), total);
          day.setAttribute("aria-label", label);
          if (day.getAttribute("aria-pressed") === "true") {
            row.querySelectorAll(".precip-reading dd").forEach((node, i) => {
              if (values[i] === null) return;
              setText(node.querySelector(".reading-value"), _precipValue(kind, values[i]));
              setText(node.querySelector(".reading-unit"), _unit(kind));
            });
          }
        });
      });
    };

    const updateUnits = (root, kind) => {
      const changes = [];
      const setText = (node, text) => {
        if (node && node.textContent !== text) changes.push({ node, text });
      };
      if (kind !== "sun_time") updateSummary(root, kind, setText);
      const tab = resolveTab(state.forecastTab);
      const active = { snowfall: "snow", rainfall: "rain", temperature: "temp", daylight: "sun_time" }[tab];
      if (active !== kind) return applyUnitText(root, changes);
      const mode = state.unitModes[kind];
      if (kind === "sun_time") {
        setText(root.querySelector(".forecast-unit"), _timeUnit());
        root.querySelectorAll("[data-sun-time-raw]").forEach(node => setText(node, hhmm(node.dataset.sunTimeRaw, mode)));
      } else if (root.querySelector(".precip-chart-wrap")) {
        updateChart(root, kind, setText);
      } else {
        setText(root.querySelector(".forecast-unit"), _unit(kind));
        const showTrace = state.layoutMode === "compact";
        root.querySelectorAll(`[data-kind="${kind}"][data-metric-value]`).forEach(node => {
          setText(node, formatters.formatMeasure(Number(node.dataset.metricValue), kind, mode, { showTrace }));
        });
      }
      applyUnitText(root, changes);
    };

    return { render, renderPrecipReading, updateUnits };
  };
  return { FORECAST_TABS, resolveTab, tabForKey, createRenderer };
}));
