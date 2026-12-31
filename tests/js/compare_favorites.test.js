const test = require("node:test");
const assert = require("node:assert/strict");
const { align, endpoint } = require("../../assets/js/compare_favorites.js");

test("only future hours are paired when local dates differ, retaining gaps and zero", () => {
  const series = (timezone, time, snowfall) => ({ timezone, hourly: { time, snowfall } });
  const rows = align([
    series("America/Denver", ["2026-12-30T16:00", "2026-12-30T17:00", "2026-12-30T19:00"], [99, 0, 5]),
    series("Asia/Tokyo", ["2026-12-31T09:00", "2026-12-31T10:00"], [2, 3]), null,
  ], "snowfall", Date.parse("2026-12-30T23:34:15Z"));
  assert.equal(rows.length, 72);
  assert.deepEqual(rows[0], [{ time: "2026-12-30T17:00", value: 0 }, { time: "2026-12-31T09:00", value: 2 }, null]);
  assert.equal(rows[1][0].value, null);
  assert.equal(rows[2][0].value, 5);
  assert.equal(rows[71][0].time, "2027-01-02T16:00");
});

test("fixed-offset samples display in local time through spring forward", () => {
  const payload = { timezone: "America/Denver", utc_offset_seconds: -25200,
    hourly: { time: ["2026-03-08T01:00", "2026-03-08T02:00"], rain: [1, 2] } };
  const rows = align([payload], "rain", Date.parse("2026-03-08T07:00:00Z"));
  assert.deepEqual(rows[1][0], { time: "2026-03-08T03:00", value: 2 });
});

test("favorite data URLs honor Pages prefixes and split backends", () => {
  assert.equal(endpoint("https://test.test/site/data.json", "abc"), "https://test.test/site/resort/abc/hourly.json");
  assert.equal(endpoint("https://api.test/p/api/data?search=old", "a b"), "https://api.test/p/api/resort-hourly?resort_id=a+b&hours=120");
});
