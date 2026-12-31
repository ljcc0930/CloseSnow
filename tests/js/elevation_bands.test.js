const test = require("node:test");
const assert = require("node:assert/strict");
const { bands, rows, query, presets } = require("../../assets/js/elevation_bands.js");

test("base and summit in feet produce ordered heights in meters at the same location", () => {
  assert.throws(() => bands(8000, 7000));
  assert.throws(() => bands(NaN, 9000));
  const heights = bands(7000, 10000);
  const params = new URL(query({ input_latitude: 40, input_longitude: -110 }, heights)).searchParams;
  assert.equal(params.get("elevation"), "2134,2591,3048");
  assert.equal(params.get("longitude"), "-110,-110,-110");
  assert.deepEqual(bands(...presets["snowbird-ut"]), [7760, 9380, 11000]);
  assert.throws(() => rows([], heights));
  const readings = rows(heights.map(() => ({ daily: { time: ["a", "b"], snowfall_sum: [null, 0] } })), heights);
  assert.equal(readings[2][1], "Summit · 10000 ft");
  assert.equal(readings[2][4], null);
  assert.equal(readings[3][4], 0);
});
