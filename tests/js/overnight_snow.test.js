const test = require("node:test");
const assert = require("node:assert/strict");
const { compare } = require("../../assets/js/overnight_snow.js");

test("morning headers use the union of local dates and preserve dry nights", () => {
  const { rows } = compare([{ overnight_snowfall_cm: { "2027-01-01": 0 } },
    { overnight_snowfall_cm: { "2026-12-31": 4.5 } }]);
  assert.deepEqual(rows.map(row => row.values), [[null, 0], [4.5, null]]);
});

test("an open overnight-panel follows each table unit change without reopening", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const vm = require("node:vm");
  const output = {};
  const select = { replaceChildren(...options) { this.value = options[0]?.value; } };
  const nodes = { div: output, select, summary: {}, "#weekend-units": {} };
  const panel = { open: true, querySelector: name => nodes[name] };
  const root = { querySelector: () => null, querySelectorAll: () => [], removeAttribute() {} };
  const document = {
    getElementById: id => ({ "page-content-root": root, "overnight-panel": panel })[id],
    querySelectorAll: () => [], addEventListener() {},
    body: { classList: { toggle() {}, remove() {} } },
  };
  const report = { resort_id: "a", query: "Alpha", default_resort: true, overnight_snowfall_cm: { "2027-01-02": 25.4 }, daily: [] };
  const window = {
    document, CLOSESNOW_INITIAL_PAYLOAD: { reports: [report] },
    CLOSESNOW_PAGE_BOOTSTRAP: { previewDate: "2027-01-02" },
    innerWidth: 1280, location: { search: "" }, addEventListener() {}, requestAnimationFrame() {},
  };
  const ctx = vm.createContext({ window, document, URLSearchParams, localStorage: { getItem() {}, setItem() {} },
    Option: class { constructor(label, value) { this.value = value; } } });
  for (const name of ["weather_colors", "weather_page_formatters", "weather_filter_state", "weather_report_model",
    "unit_switch", "overnight_snow", "weather_sections", "weather_table_layout", "weather_page"]) {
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
