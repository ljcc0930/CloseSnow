(function () {
  "use strict";
  const rank = (reports, date) => reports.flatMap(report => {
    const day = report.daily.slice(0, 7).find(d => d.date === date);
    if (!day) return [];
    const { snowfall_cm: snow, rain_mm: rain, temperature_max_c: high } = day;
    const wind = report.max_wind_kmh_by_date?.[date];
    if (![snow, rain, high, wind].every(Number.isFinite) || snow <= 0 || rain < 0 || wind < 0) return [];
    const score = snow / (1 + rain / 5 + Math.max(0, high) / 5 + Math.max(0, wind - 20) / 20);
    return [{ report, snow, high, rain, wind, score }];
  }).sort((a, b) => b.score - a.score || b.snow - a.snow);

  const rankingDates = (reports, today) => {
    const available = new Set(reports.flatMap(r => r.daily.slice(0, 7).map(day => day.date)));
    const first = Date.parse(today + "T00:00:00Z");
    return Array.from({ length: 7 }, (_, i) => new Date(first + i * 86400000).toISOString().slice(0, 10))
      .filter(date => available.has(date));
  };
  const update = (reports, modes, previewDate) => {
    const panel = document.getElementById("powder-ranking");
    if (!panel) return;
    const now = new Date();
    const today = previewDate || new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10);
    const dates = rankingDates(reports, today);
    panel.hidden = !dates.length;
    const select = panel.querySelector("select");
    const previous = select.value;
    select.replaceChildren(...dates.map(date => new Option(date, date)));
    if (dates.includes(previous)) select.value = previous;
    const { escapeHtml, formatMeasure } = window.CloseSnowWeatherPageFormatters;
    const amount = (value, key) => formatMeasure(value, key, modes[key], { compact: true });
    const unit = (key, metric, imperial) => modes[key] === "imperial" ? imperial : metric;
    panel.ontoggle = select.onchange = () => {
      if (!panel.open) return;
      const result = rank(reports, select.value);
      const rows = result.map(({ report, score, snow, high, rain, wind }) =>
        `<tr><th scope="row"><a href="${escapeHtml(window.CloseSnowWeatherReportModel.resortHref(report))}">${escapeHtml(report.display_name || report.query)}</a></th>
        <td>${score.toFixed(1)}</td><td>${amount(snow, "snow")}</td><td>${amount(high, "temp")}</td>
        <td>${amount(rain, "rain")}</td><td>${wind.toFixed(1)}</td></tr>`);
      panel.querySelector("div").innerHTML = result.length ? `<table class="weather-table"><thead><tr>
        <th>Resort</th><th>Score</th><th>Snow (${unit("snow", "cm", "in")})</th>
        <th>High (${unit("temp", "°C", "°F")})</th><th>Rain (${unit("rain", "mm", "in")})</th>
        <th>Wind (km/h)</th></tr></thead><tbody>${rows.join("")}</tbody></table>`
        : "<p>No qualifying forecasts for this date.</p>";
    };
    panel.ontoggle();
  };
  // Legacy table switches can change units without a full page render.
  if (typeof document !== "undefined") document.addEventListener("click", event => {
    if (!event.target.closest(".unit-toggle")) return;
    queueMicrotask(() => document.getElementById("powder-ranking")?.ontoggle?.());
  });
  if (typeof module === "object") module.exports = { rank, rankingDates };
  if (typeof window !== "undefined") window.CloseSnowPowder = { update };
}());
