const test = require("node:test");
const assert = require("node:assert/strict");
const { bands, rows, query, loadBands } = require("../../assets/js/elevation_bands.js");

test("base and summit in feet produce ordered heights in meters at the same location", () => {
  assert.throws(() => bands(8000, 7000));
  assert.throws(() => bands(NaN, 9000));
  const heights = bands(7000, 10000);
  const params = new URL(query({ input_latitude: 40, input_longitude: -110 }, heights)).searchParams;
  assert.equal(params.get("elevation"), "2134,2591,3048");
  assert.equal(params.get("longitude"), "-110,-110,-110");
  assert.deepEqual(bands(7760, 11000), [7760, 9380, 11000]);
  assert.throws(() => rows([], heights));
  const readings = rows(heights.map((_, i) => ({ location_id: i, daily: { time: ["2026-12-30", "2026-12-31"], snowfall_sum: [null, 0] } })), heights);
  assert.equal(readings[2][1], "Summit · 10000 ft");
  assert.equal(readings[2][4], null);
  assert.equal(readings[3][4], 0);
});

const point = { input_latitude: 40.5807318, input_longitude: -111.6573737 };
const heights = bands(7760, 11000);
const daily = { time: ["2026-12-30"], snowfall_sum: [0] };

test("empty, invalid and misaligned bands cannot appear as successful forecasts", async () => {
  for (const invalid of [
    { time: daily.time }, { ...daily, snowfall_sum: [null] }, { ...daily, snowfall_sum: [-1] },
    { ...daily, time: ["2026-12-31"] }, { ...daily, temperature_2m_min: [4], temperature_2m_max: [3] },
  ]) {
    assert.throws(() => rows([daily, invalid, daily].map((d, i) => ({ location_id: i, daily: d })), heights));
  }
  for (const time of [["2026-02-30"], ["2026-12-30", "2026-12-30"], ["2026-12-30", "2026-12-29"]]) {
    assert.throws(() => rows(heights.map((_, i) => ({ location_id: i, daily: { ...daily, time } })), heights));
  }
  await assert.rejects(loadBands(point, heights, async () => ({ ok: false })));
});

test("three-location responses group readings by day and preserve measured zero", async () => {
  const request = async url => {
    assert.equal(new URL(url).searchParams.get("latitude"), Array(3).fill(point.input_latitude).join(","));
    return { ok: true, json: async () => heights.map((_, i) => ({
      location_id: i, daily: { ...daily, temperature_2m_min: [-i - 1] },
    })) };
  };
  const readings = await loadBands(point, heights, request);
  assert.deepEqual(readings.map(row => row.slice(2)), [[-1, null, 0], [-2, null, 0], [-3, null, 0]]);
});

if (process.env.CLOSESNOW_LIVE_TESTS === "1") {
  test("Open-Meteo returns three five-day elevation series", async () => {
    const readings = await loadBands(point, heights);
    assert.equal(readings.length, 15);
    assert(readings.every(row => row.slice(2).every(Number.isFinite)));
  });
}

test("three bands must remain distinct after conversion to whole meters", () => {
  assert.throws(() => bands(7000, 7001), /wider elevation/);
  assert.throws(() => bands(7000, 7003), /wider elevation/);
  assert.throws(() => query(point, [7000, 7001, 7002]), /wider elevation/);
});

test("reordered responses follow their height and ambiguous results never get labels", () => {
  const results = heights.map((ft, i) => ({
    location_id: i, elevation: Math.round(ft * 0.3048), daily: { ...daily, snowfall_sum: [i] },
  }));
  const [base, middle, summit] = results;
  const shuffled = [summit, base, middle];
  assert.deepEqual(rows(shuffled, heights).map(row => row[4]), [0, 1, 2]);
  assert.deepEqual(rows(shuffled.map(({ elevation, daily }) => ({ elevation, daily })), heights)
    .map(row => row[4]), [0, 1, 2]);
  for (const invalid of [base, { daily }, { ...middle, elevation: base.elevation },
    { ...middle, location_id: 4 }, { ...middle, elevation: 9999 }]) {
    assert.throws(() => rows([base, invalid, summit], heights), /Ambiguous/);
  }
});
