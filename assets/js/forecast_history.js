(function () {
  "use strict";
  const revisions = (builds, date) => {
    let previous = null;
    const items = [];
    for (const stamp of Object.keys(builds).sort()) {
      const raw = builds[stamp]?.[date];
      const snow = Number.isFinite(raw) ? raw : null;
      // Ignore builds before this date entered the forecast. Preserve later
      // gaps so changes never compare nonconsecutive measurements.
      if (!items.length && snow === null) continue;
      const delta = previous == null || snow == null ? null : snow - previous;
      previous = snow;
      items.push({ stamp, snow, delta });
    }
    return items.reverse();
  };
  const connect = payload => {
    const panel = document.getElementById("snow-history");
    const select = panel?.querySelector("select");
    const builds = payload.snow_history;
    if (!select || !builds) return;
    const latest = Object.keys(builds).sort().at(-1);
    if (!latest) return;
    const previous = select.value;
    const dates = Object.keys(builds[latest]).sort();
    select.replaceChildren(...dates.map(date => new Option(date, date)));
    if (dates.includes(previous)) select.value = previous;
    panel.hidden = !dates.length;
    select.onchange = () => {
      const table = panel.querySelector("tbody");
      table.replaceChildren();
      const items = revisions(builds, select.value);
      for (const { stamp, snow, delta } of items) {
        const row = table.insertRow();
        row.insertCell().textContent = stamp.slice(0, 16).replace("T", " ");
        row.insertCell().textContent = snow === null ? "—" : snow.toFixed(1);
        row.insertCell().textContent = delta === null ? "—" : (delta > 0 ? "+" : "") + delta.toFixed(1);
      }
      if (!items.length) {
        panel.querySelector("p").textContent = "No snowfall forecast available for this date yet.";
        return;
      }
      panel.querySelector("p").textContent = items.length > 1
        ? "Changes from the preceding build. These are predictions for one local date."
        : "First forecast for this date. Changes will appear after later builds.";
    };
    select.onchange();
  };
  if (typeof module === "object") module.exports = { revisions };
  if (typeof window !== "undefined") window.CloseSnowHistory = { connect };
}());
