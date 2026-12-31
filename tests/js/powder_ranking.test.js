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
