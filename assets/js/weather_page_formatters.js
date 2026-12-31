(function () {
  const normalizeSearch = (value) => String(value || "").trim().toLowerCase();

  const escapeHtml = (value) => String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");

  const isTruthyParam = (value) => {
    const text = normalizeSearch(value);
    return text === "1" || text === "true" || text === "yes" || text === "on";
  };

  const asFiniteNumber = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  };

  const formatMeasure = (metricValue, kind, mode, { compact = false, showTrace = compact } = {}) => {
    const imperial = mode === "imperial";
    if (kind === "temp") return (imperial ? metricValue * 9 / 5 + 32 : metricValue).toFixed(1);
    const unitsPerInch = kind === "snow" ? 2.54 : 25.4;
    const amount = imperial ? metricValue / unitsPerInch : metricValue;
    const digits = imperial && kind === "rain" ? 2 : 1;
    const label = amount.toFixed(digits);
    if (showTrace && amount > 0 && Number(label) === 0) return digits === 2 ? "<0.01" : "<0.1";
    return compact ? String(Number(label)) : label;
  };

  const measureUnit = (kind, mode) => {
    if (kind === "temp") return mode === "imperial" ? "°F" : "°C";
    return mode === "imperial" ? "in" : kind === "snow" ? "cm" : "mm";
  };

  const forecastAgeNotice = (stamp, now = Date.now()) => {
    const age = now - Date.parse(stamp);
    if (!Number.isFinite(age)) return "Update time unavailable";
    if (age < 3 * 3600000) return "";
    return `Forecast update delayed · ${Math.floor(age / 3600000)} h old`;
  };

  const formatDayLabel = (dateText) => {
    const text = String(dateText || "").trim();
    if (!text) return "";
    const parts = text.split("-");
    if (parts.length !== 3) return "";
    const [year, month, day] = parts;
    const dt = new Date(`${year}-${month}-${day}T00:00:00`);
    if (Number.isNaN(dt.getTime())) return "";
    const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    return `${month}-${day} ${weekdays[dt.getDay()]}`;
  };

  const dayLabelHtml = (label) => {
    const text = String(label || "").trim();
    if (!text) return "";
    const parts = text.split(/\s+/, 2);
    if (parts.length === 2 && parts[0].includes("-")) {
      return `<span class='day-label-date'>${escapeHtml(parts[0])}</span><span class='day-label-weekday'>${escapeHtml(parts[1])}</span>`;
    }
    return escapeHtml(text);
  };

  const { snowColor, rainColor, tempColor } = window.CloseSnowWeatherColors;

  const metricHtml = (rawValue, kind, style = "", klass = "", { missing = "", tag = "td", mode = "metric", showTrace = false } = {}) => {
    const klassAttr = klass ? ` class='${klass}'` : "";
    const styleAttr = style ? ` style='${style}'` : "";
    const numeric = asFiniteNumber(rawValue);
    if (numeric === null) {
      return `<${tag}${klassAttr}${styleAttr}>${escapeHtml(missing)}</${tag}>`;
    }
    const value = formatMeasure(numeric, kind, mode, { showTrace });
    return `<${tag}${klassAttr}${styleAttr} data-kind='${kind}' data-metric-value='${numeric.toFixed(6)}'>${escapeHtml(value)}</${tag}>`;
  };

  window.CloseSnowWeatherPageFormatters = {
    asFiniteNumber,
    dayLabelHtml,
    escapeHtml,
    formatDayLabel,
    forecastAgeNotice,
    formatMeasure,
    measureUnit,
    isTruthyParam,
    metricHtml,
    metricCellHtml: metricHtml,
    normalizeSearch,
    rainColor,
    snowColor,
    tempColor,
  };
}());
