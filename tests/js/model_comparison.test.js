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
  assert.deepEqual(compare({ time: ["a", "b", "c"], snowfall_sum_ecmwf_ifs025: [0, 2, null],
    snowfall_sum_gfs_global: [0, 5] }), [["a", 0, 0, 0], ["b", 2, 5, 3], ["c", null, null, null]]);
  assert.throws(() => compare({}));
});
