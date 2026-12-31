const test = require("node:test");
const assert = require("node:assert/strict");
const { rank } = require("../../assets/js/powder_ranking.js");

test("ranking rewards cold dry snow, penalizes wind and excludes incomplete or dry days", () => {
  const resort = (wind, snow = 12, rain = 0, high = -4) => ({
    daily: [{ date: "2026-12-31", snowfall_cm: snow, rain_mm: rain, temperature_max_c: high }],
    max_wind_kmh_by_date: { "2026-12-31": wind },
  });
  const list = [resort(60), resort(20), resort(0, 0), resort(null), resort(10, 12, 5, 5), resort(20, 12, 0, 5)];
  assert.deepEqual(rank(list, "2026-12-31").map(item => item.score), [12, 6, 4, 4]);
  assert.deepEqual(rank(list, "2027-01-01"), []);
});

test("a mixed-date catalog cannot extend the seven-day ranking", () => {
  const { rankingDates } = require("../../assets/js/powder_ranking.js");
  const resort = offset => {
    const daily = Array.from({ length: 9 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 11, 31 + offset + i)).toISOString().slice(0, 10),
      snowfall_cm: 10, temperature_max_c: -5, rain_mm: 0,
    }));
    return { daily, max_wind_kmh_by_date: Object.fromEntries(daily.map(d => [d.date, 5])) };
  };
  const resorts = [resort(-1), resort(0), resort(1)];
  const dates = rankingDates(resorts, "2026-12-31");
  assert.equal(dates.length, 7);
  assert.equal(dates[6], "2027-01-06");
  assert.equal(rank(resorts, dates[6]).length, 2);
});

test("an open powder-ranking follows each table unit change without reopening", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const output = {};
  const select = { replaceChildren(...options) { this.value = options[0]?.value; } };
  const nodes = { div: output, select, summary: {}, "#weekend-units": {} };
  const panel = { open: true, querySelector: name => nodes[name] };
  const root = { querySelector: () => null, querySelectorAll: () => [], removeAttribute() {} };
  const document = {
    getElementById: id => ({ "page-content-root": root, "powder-ranking": panel })[id],
    querySelectorAll: () => [], addEventListener() {},
    body: { classList: { toggle() {}, remove() {} } },
  };
  const report = { resort_id: "a", query: "Alpha", default_resort: true, max_wind_kmh_by_date: { "2027-01-02": 10 }, daily: [{ date: "2027-01-02", snowfall_cm: 25.4, rain_mm: 0, temperature_max_c: -4 }] };
  const window = {
    document, CLOSESNOW_INITIAL_PAYLOAD: { reports: [report] },
    CLOSESNOW_PAGE_BOOTSTRAP: { previewDate: "2027-01-02" },
    innerWidth: 1280, location: { search: "" }, addEventListener() {}, requestAnimationFrame() {},
  };
  const ctx = vm.createContext({ window, document, URLSearchParams, localStorage: { getItem() {}, setItem() {} },
    Option: class { constructor(label, value) { this.value = value; } } });
  for (const name of ["weather_colors", "weather_page_formatters", "weather_filter_state", "weather_report_model",
    "unit_switch", "powder_ranking", "weather_sections", "weather_table_layout", "weather_page"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../../assets/js/" + name + ".js"), "utf8"), ctx);
  }
  assert.match(output.innerHTML, />25\.4<\/td>/);
  vm.runInContext('setUnitMode("snow", "imperial")', ctx);
  assert.match(output.innerHTML, />10<\/td>/);
  assert.match(output.innerHTML, /\(in\)/);
  vm.runInContext('setUnitMode("snow", "metric")', ctx);
  assert.match(output.innerHTML, />25\.4<\/td>/);
  assert.equal(panel.open, true);
});
