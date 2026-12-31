const test = require("node:test");
const assert = require("node:assert/strict");
const { query, compare } = require("../../assets/js/model_comparison.js");

test("models share the same input point, time zone and horizon", () => {
  const url = new URL(query({ input_latitude: 0, input_longitude: -110 }));
  assert.equal(url.searchParams.get("models"), "ecmwf_ifs025,gfs_global");
  assert.equal(url.searchParams.get("latitude"), "0");
  assert.equal(url.searchParams.get("timezone"), "auto");
  assert.throws(() => query({}));
});

test("model spread distinguishes zero, disagreement and unavailable values", () => {
  assert.deepEqual(compare({ time: ["2027-01-01", "2027-01-02", "2027-01-03"], snowfall_sum_ecmwf_ifs025: [0, 2, null],
    snowfall_sum_gfs_global: [0, 5] }), [["2027-01-01", 0, 0, 0], ["2027-01-02", 2, 5, 3], ["2027-01-03", null, null, null]]);
  assert.throws(() => compare({}));
});

test("provider payloads distinguish outages, partial forecasts and measured zero", async () => {
  const { loadModels, availability } = require("../../assets/js/model_comparison.js");
  const point = {input_latitude:40.58, input_longitude:-111.66};
  const request = daily => async () => ({ ok:true, json:async () => ({daily}) });
  const time = ["2027-01-01"];
  for (const daily of [{time}, {time, snowfall_sum:[5]}, {time, snowfall_sum_gfs_global:[null]},
    {time, snowfall_sum_ecmwf_ifs025:[-1]}, {time:["2027-02-31"], snowfall_sum_gfs_global:[1]}]) {
    await assert.rejects(loadModels(point, request(daily)));
  }
  const partial = await loadModels(point, request({time, snowfall_sum_gfs_global:[0]}));
  assert.deepEqual(partial, [[time[0], null, 0, null]]);
  assert.match(availability(partial), /ECMWF IFS unavailable/);
  assert.match(availability(compare({time, snowfall_sum_ecmwf_ifs025:[4]})), /GFS unavailable/);
  await assert.rejects(loadModels(point, async () => ({ok:false})));
});

if (process.env.CLOSESNOW_LIVE_TESTS === "1") {
  test("Open-Meteo returns a usable seven-day ECMWF and GFS comparison", async () => {
    const { loadModels } = require("../../assets/js/model_comparison.js");
    const rows = await loadModels({input_latitude:40.5807318, input_longitude:-111.6573737});
    assert.equal(rows.length, 7);
    assert(rows.some(row => Number.isFinite(row[3])));
  });
}

test("a gap stays empty even when the provider supplies seven observations", () => {
  const { availability } = require("../../assets/js/model_comparison.js");
  const time = ["2026-12-30", "2026-12-31", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06"];
  const rows = compare({ time, snowfall_sum_ecmwf_ifs025: [1, 2, 3, 4, 5, 6, 7], snowfall_sum_gfs_global: time.map(() => 0) });
  assert.equal(rows.length, 7);
  assert.deepEqual(rows[2], ["2027-01-01", null, null, null]);
  assert.deepEqual(rows[3], ["2027-01-02", 3, 0, 3]);
  assert.equal(rows[6][0], "2027-01-05");
  assert.match(availability(rows), /Partial/);
  assert.throws(() => compare({ time: ["2027-01-01", "2027-01-01"], snowfall_sum_gfs_global: [0, 1] }));
});
