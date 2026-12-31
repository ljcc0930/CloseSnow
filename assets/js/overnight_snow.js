(function () {
  "use strict";
  const compare = reports => {
    const dates = [...new Set(reports.flatMap(r => Object.keys(r.overnight_snowfall_cm || {})))].sort();
    const rows = reports.map(report => ({
      report,
      values: dates.map(date => report.overnight_snowfall_cm?.[date] ?? null),
    }));
    return { dates, rows };
  };
  const bind = (panel, reports, mode) => {
    if (!panel) return;
    const unit = mode === "imperial" ? "in" : "cm";
    const { escapeHtml, formatMeasure } = window.CloseSnowWeatherPageFormatters;
    panel.hidden = !reports.some(r => Object.keys(r.overnight_snowfall_cm || {}).length);
    panel.ontoggle = () => {
      if (!panel.open) return;
      const { dates, rows } = compare(reports);
      const header = dates.map(date => `<th scope="col">${escapeHtml(date.slice(5))}</th>`).join("");
      const table = rows.map(({ report, values }) => {
        const cells = values.map(value => `<td>${Number.isFinite(value) ? formatMeasure(value, "snow", mode, { compact: true }) : "—"}</td>`).join("");
        return `<tr><th scope="row">${escapeHtml(report.display_name || report.query)}</th>${cells}</tr>`;
      });
      panel.querySelector("div").innerHTML = `<table class="weather-table"><thead><tr><th>Resort (${unit})</th>${header}</tr></thead><tbody>${table.join("")}</tbody></table>`;
    };
    panel.ontoggle();
  };
  if (typeof module === "object") module.exports = { compare };
  if (typeof window !== "undefined") window.CloseSnowOvernight = { bind };
}());
