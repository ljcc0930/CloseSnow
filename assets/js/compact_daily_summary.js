(function () {
  const _asFiniteNumber = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  };

  const _escapeHtml = (value) => String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");

  const _formatDayLabel = (raw) => {
    const text = String(raw || "").trim();
    if (!text) return "";
    const [datePart] = text.split("T");
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
    if (!match) return text;
    const [, , month, day] = match;
    const weekday = new Date(`${datePart}T12:00:00Z`).toLocaleDateString("en-US", {
      weekday: "short",
      timeZone: "UTC",
    });
    return `${month}-${day}\n${weekday}`;
  };

  const _weatherEmoji = (rawCode) => {
    const helper = window.CloseSnowWeatherCode?.emojiForWeatherCode;
    return helper ? helper(rawCode) : "❓";
  };

  const { snowColor: _snowColor, tempColor: _tempColor } = window.CloseSnowWeatherColors;

  const _formatCompactValue = (value, digits = 1) => {
    const num = _asFiniteNumber(value);
    return num === null ? "--" : num.toFixed(digits);
  };

  const _normalizeUnitMode = (value) => (value === "imperial" ? "imperial" : "metric");

  const _formatCompactSnowValue = (value, unitMode) => {
    const num = _asFiniteNumber(value);
    if (num === null) return "--";
    if (_normalizeUnitMode(unitMode) === "imperial") return (num / 2.54).toFixed(1);
    return _formatCompactValue(num);
  };

  const _formatCompactRainValue = (value, unitMode) => {
    const num = _asFiniteNumber(value);
    if (num === null) return "--";
    if (_normalizeUnitMode(unitMode) === "imperial") return (num / 25.4).toFixed(2);
    return _formatCompactValue(num);
  };

  const _formatCompactTempValue = (value, unitMode) => {
    const num = _asFiniteNumber(value);
    if (num === null) return "--";
    if (_normalizeUnitMode(unitMode) === "imperial") return String(Math.round((num * 9 / 5) + 32));
    return String(Math.round(num));
  };

  const _compactValueSpan = (kind, value, displayValue) => {
    const num = _asFiniteNumber(value);
    if (num === null) return `<span class="compact-pair-value">${_escapeHtml(displayValue)}</span>`;
    return `<span class="compact-pair-value" data-compact-unit-kind="${_escapeHtml(kind)}" data-compact-metric-value="${num.toFixed(6)}">${_escapeHtml(displayValue)}</span>`;
  };

  const _normalizeLabelMode = (value) => (value === "calendar" ? "calendar" : "forecast");

  const dayLabelFor = (day, index = 0, options = {}) => {
    const explicitLabel = String(day?.summary_label || "").trim();
    if (explicitLabel) return explicitLabel;
    const labelMode = _normalizeLabelMode(options.labelMode);
    if (labelMode === "forecast" && index === 0) return "Today";
    const label = _formatDayLabel(day?.date);
    if (label) return label;
    return labelMode === "forecast" ? `day ${index + 1}` : "unknown";
  };

  const dayStyle = (day) => {
    const snowfall = _asFiniteNumber(day?.snowfall_cm);
    if (snowfall !== null && snowfall > 0) return _snowColor(snowfall);
    return _tempColor(day?.temperature_max_c);
  };

  const dayCellHtml = (day, options = {}) => {
    const unitMode = _normalizeUnitMode(options.unitMode);
    const weatherCode = day?.weather_code;
    const weatherEmoji = _weatherEmoji(weatherCode);
    const highTemp = _formatCompactTempValue(day?.temperature_max_c, unitMode);
    const lowTemp = _formatCompactTempValue(day?.temperature_min_c, unitMode);
    const snowValue = _formatCompactSnowValue(day?.snowfall_cm, unitMode);
    const rainValue = _formatCompactRainValue(day?.rain_mm, unitMode);
    return `
      <div class="compact-day-card">
        <div class="compact-row compact-row-primary">
          <div class="compact-weather" title="${_escapeHtml(window.CloseSnowWeatherCode?.descriptionForWeatherCode?.(weatherCode) || "Weather unavailable")}">${weatherEmoji}</div>
          <div class="compact-temp-stack">
            <div class="compact-temp-high"><span class="sr-only">High </span>${_compactValueSpan("temp", day?.temperature_max_c, highTemp)}</div>
            <div class="compact-temp-low"><span class="sr-only">Low </span>${_compactValueSpan("temp", day?.temperature_min_c, lowTemp)}</div>
          </div>
        </div>
        <div class="compact-row compact-row-secondary">
          <div class="compact-pair compact-snow"><span class="sr-only">Snow </span><span class="compact-pair-icon" aria-hidden="true">❄</span>${_compactValueSpan("snow", day?.snowfall_cm, snowValue)}</div>
          <div class="compact-pair compact-rain"><span class="sr-only">Rain </span><span class="compact-pair-icon" aria-hidden="true">☔</span>${_compactValueSpan("rain", day?.rain_mm, rainValue)}</div>
        </div>
      </div>`;
  };

  const mobileDayHtml = (day, unitMode) => {
    const high = _asFiniteNumber(day.temperature_max_c);
    const low = _asFiniteNumber(day.temperature_min_c);
    const code = _asFiniteNumber(day.weather_code);
    const parts = [];
    if (code !== null) {
      const description = window.CloseSnowWeatherCode.descriptionForWeatherCode(code);
      parts.push(`<span class="summary-condition" role="img" aria-label="${_escapeHtml(description)}">${_weatherEmoji(code)}</span>`);
    }
    if (high !== null || low !== null) {
      const temperature = (label, value) => {
        const reading = value === null ? "—" : _compactValueSpan("temp", value, _formatCompactTempValue(value, unitMode)) + "°";
        return `<span><span class="sr-only">${label} </span>${reading}</span>`;
      };
      parts.push(`<span class="summary-temperatures">${temperature("High", high)}<span aria-hidden="true">/</span>${temperature("Low", low)}</span>`);
    }
    const amounts = [["snow", "Snow", "❄", day.snowfall_cm], ["rain", "Rain", "☂", day.rain_mm]];
    const hasWeather = parts.length > 0;
    for (const [kind, label, icon, raw] of amounts) {
      const value = _asFiniteNumber(raw);
      if (value === null || value < 0 || (hasWeather && value === 0)) continue;
      const amount = window.CloseSnowWeatherPageFormatters.formatMeasure(value, kind, unitMode, { compact: true });
      const unit = unitMode === "imperial" ? "in" : kind === "snow" ? "cm" : "mm";
      parts.push(`<span class="summary-amount"><span aria-hidden="true">${icon}</span><span class="sr-only">${label} </span>${_compactValueSpan(kind, value, amount)}<small data-compact-unit-label="${kind}">${unit}</small></span>`);
    }
    return parts.length ? parts.join("") : '<span aria-label="No data">—</span>';
  };

  const renderSingleResortHtml = (daily, options = {}) => {
    const days = Array.isArray(daily) ? daily : [];
    const labelMode = _normalizeLabelMode(options.labelMode);
    const emptyText = String(
      options.emptyText
      || (labelMode === "calendar" ? "No recent history" : "No forecast data"),
    );
    if (!days.length) return `<p class='daily-summary-empty'>${_escapeHtml(emptyText)}</p>`;
    return `
      <div class="resort-daily-summary-wrap" tabindex="0" role="region" aria-label="Daily weather timeline">
        <table class="resort-daily-summary-table">
          <colgroup>${days.map(() => "<col class='col-compact-day'>").join("")}</colgroup>
          <thead><tr>${days.map((day, index) => {
            const phase = String(day?.summary_phase || "").trim();
            const isToday = day?.summary_is_today === true;
            const headClasses = ["compact-day-head"];
            if (phase) headClasses.push(`compact-day-head-${phase}`);
            if (isToday) headClasses.push("compact-day-head-today-anchor");
            const todayAttr = isToday ? " data-compact-today-anchor='1'" : "";
            return `<th class='${headClasses.join(" ")}'${todayAttr}>${dayLabelFor(day, index, options).split("\n").map((part, partIndex) => `<span class="day-label-${partIndex === 0 ? "date" : "weekday"}">${_escapeHtml(part)}</span>`).join("")}</th>`;
          }).join("")}</tr></thead>
          <tbody><tr>${days.map((day, index) => {
            const style = dayStyle(day);
            const styleAttr = style ? ` style='${style}'` : "";
            const phase = String(day?.summary_phase || "").trim();
            const isToday = day?.summary_is_today === true;
            const cellClasses = ["compact-day-cell"];
            if (phase) cellClasses.push(`compact-day-cell-${phase}`);
            if (isToday) cellClasses.push("compact-day-cell-today-anchor");
            const todayAttr = isToday ? " data-compact-today-anchor='1'" : "";
            return `<td class='${cellClasses.join(" ")}'${styleAttr}${todayAttr}>${dayCellHtml(day, options)}</td>`;
          }).join("")}</tr></tbody>
        </table>
      </div>`;
  };

  window.CloseSnowCompactDailySummary = {
    dayCellHtml,
    dayLabelFor,
    mobileDayHtml,
    dayStyle,
    renderSingleResortHtml,
  };
}());
