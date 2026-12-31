(function () {
  "use strict";
  const revisions = (builds, date) => {
    let previous = null;
    return Object.keys(builds).sort().flatMap(stamp => {
      if (!Object.prototype.hasOwnProperty.call(builds[stamp], date)) return [];
      const raw = builds[stamp][date];
      const snow = Number.isFinite(raw) ? raw : null;
      const delta = previous == null || snow == null ? null : snow - previous;
      previous = snow;
      return [{ stamp, snow, delta }];
    }).reverse();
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
      panel.querySelector("p").textContent = items.length > 1
        ? "Changes from the preceding build. These are predictions for one local date."
        : "First forecast for this date. Changes will appear after later builds.";
    };
    select.onchange();
  };
  if (typeof module === "object") module.exports = { revisions };
  if (typeof window !== "undefined") window.CloseSnowHistory = { connect };
}());
