const test = require("node:test");
const assert = require("node:assert/strict");
const { weekend, compare } = require("../../assets/js/weekend_outlook.js");

test("weekends span years and Sundays retain Saturday's history", () => {
  const dates = ["2027-01-02", "2027-01-03"];
  for (const date of ["2026-12-31", ...dates]) assert.deepEqual(weekend(date), dates);
  const day = (i, snow) => ({ date: dates[i], snowfall_cm: snow });
  const rows = compare([
    { daily: [day(1, 30)] },
    { past_14d_daily: [day(0, 0)], daily: [day(1, 0)] },
    { daily: [day(0, 5), day(1, 2)] },
  ], dates);
  assert.deepEqual(rows.map(row => row.total), [7, 0, null]);
});

test("an open weekend-outlook follows each table unit change without reopening", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const output = {};
  const select = { replaceChildren(...options) { this.value = options[0]?.value; } };
  const nodes = { div: output, select, summary: {}, "#weekend-units": {} };
  const panel = { open: true, querySelector: name => nodes[name] };
  const root = { querySelector: () => null, querySelectorAll: () => [], removeAttribute() {} };
  const document = {
    getElementById: id => ({ "page-content-root": root, "weekend-outlook": panel })[id],
    querySelectorAll: () => [], addEventListener() {},
    body: { classList: { toggle() {}, remove() {} } },
  };
  const report = { resort_id: "a", query: "Alpha", default_resort: true, daily: [{ date: "2027-01-02", snowfall_cm: 25.4 }, { date: "2027-01-03", snowfall_cm: 0 }] };
  const window = {
    document, CLOSESNOW_INITIAL_PAYLOAD: { reports: [report] },
    CLOSESNOW_PAGE_BOOTSTRAP: { previewDate: "2027-01-02" },
    innerWidth: 1280, location: { search: "" }, addEventListener() {}, requestAnimationFrame() {},
  };
  const ctx = vm.createContext({ window, document, URLSearchParams, localStorage: { getItem() {}, setItem() {} },
    Option: class { constructor(label, value) { this.value = value; } } });
  for (const name of ["weather_colors", "weather_page_formatters", "weather_filter_state", "weather_report_model",
    "unit_switch", "weekend_outlook", "weather_sections", "weather_table_layout", "weather_page"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../../assets/js/" + name + ".js"), "utf8"), ctx);
  }
  assert.match(output.innerHTML, />25\.4<\/td>/);
  vm.runInContext('setUnitMode("snow", "imperial")', ctx);
  assert.match(output.innerHTML, />10<\/td>/);
  assert.match(nodes["#weekend-units"].textContent, /Snow in/);
  vm.runInContext('setUnitMode("snow", "metric")', ctx);
  assert.match(output.innerHTML, />25\.4<\/td>/);
  assert.equal(panel.open, true);
});
