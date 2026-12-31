const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const window = { CloseSnowWeatherColors: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../assets/js/weather_page_formatters.js"), "utf8"), { window });
const model = window.CloseSnowWeatherPageFormatters;

test("forecast freshness crosses the three-hour grace period across midnight", () => {
  const stamp = "2026-12-31T23:30:00Z";
  assert.equal(model.forecastAgeNotice(stamp, Date.parse("2027-01-01T02:29Z")), "");
  assert.match(model.forecastAgeNotice(stamp, Date.parse("2027-01-01T02:30Z")), /3 h old/);
  assert.match(model.forecastAgeNotice("invalid"), /unavailable/);
});
