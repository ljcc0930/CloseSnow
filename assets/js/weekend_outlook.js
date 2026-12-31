(function () {
  "use strict";
  const weekend = today => {
    const sat = new Date(today + "T00:00:00Z");
    const dow = sat.getUTCDay();
    sat.setUTCDate(sat.getUTCDate() + (dow === 0 ? -1 : 6 - dow));
    return [sat, new Date(sat.getTime() + 86400000)].map(day => day.toISOString().slice(0, 10));
  };
  const compare = (reports, dates) => reports.map(report => {
    const byDate = new Map([...(report.past_14d_daily || []), ...report.daily].map(day => [day.date, day]));
    const days = dates.map(date => byDate.get(date) || {});
    const total = days.every(day => Number.isFinite(day.snowfall_cm))
      ? days[0].snowfall_cm + days[1].snowfall_cm : null;
    return { report, days, total };
  }).sort((a, b) => (b.total ?? -1) - (a.total ?? -1));

  const render = (reports, previewDate, modes) => {
    const panel = document.getElementById("weekend-outlook");
    if (!panel) return;
    const { escapeHtml, formatMeasure } = window.CloseSnowWeatherPageFormatters;
    const now = new Date();
    const today = previewDate || new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10);
    const dates = weekend(today);
    const heading = dates.map(date => new Date(date).toLocaleDateString("en-US", {
      weekday: "short", month: "short", day: "numeric", timeZone: "UTC",
    }));
    panel.querySelector("summary").textContent = "Weekend outlook · " + heading.join(" – ");
    panel.hidden = !reports.length;
    const populate = () => {
      if (!panel.open) {
        panel.querySelector("div").replaceChildren();
        return;
      }
      const unit = (key, metric, imperial) => modes[key] === "imperial" ? imperial : metric;
      panel.querySelector("#weekend-units").textContent = `Snow ${unit("snow", "cm", "in")} · Rain ${unit("rain", "mm", "in")} · High ${unit("temp", "°C", "°F")}`;
      const value = (n, kind) => `<td>${Number.isFinite(n) ? escapeHtml(formatMeasure(n, kind, modes[kind], { compact: true })) : "—"}</td>`;
      const rows = compare(reports, dates).map(({ report, days, total }) => {
        const cells = days.map(day => value(day.snowfall_cm, "snow") + value(day.rain_mm, "rain")
          + value(day.temperature_max_c, "temp")).join("");
        const label = escapeHtml(report.display_name || report.query);
        return `<tr><th scope="row"><a href="${escapeHtml(window.CloseSnowWeatherReportModel.resortHref(report))}">${label}</a></th>${value(total, "snow")}${cells}</tr>`;
      });
      panel.querySelector("div").innerHTML = `<table><thead><tr><th rowspan="2">Resort</th><th rowspan="2">Total snow</th>
        ${heading.map(h => `<th colspan="3">${h}</th>`).join("")}</tr>
        <tr>${"<th>Snow</th><th>Rain</th><th>High</th>".repeat(2)}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
    };
    panel.ontoggle = populate;
    populate();
  };
  const api = { weekend, compare, render };
  // Legacy table switches can change units without a full page render.
  if (typeof document !== "undefined") document.addEventListener("click", event => {
    if (!event.target.closest(".unit-toggle")) return;
    queueMicrotask(() => document.getElementById("weekend-outlook")?.ontoggle?.());
  });
  if (typeof module === "object") module.exports = api;
  if (typeof window !== "undefined") window.CloseSnowWeekend = api;
}());
