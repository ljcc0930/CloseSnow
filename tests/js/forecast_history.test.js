const test = require("node:test");
const assert = require("node:assert/strict");
const { revisions } = require("../../assets/js/forecast_history.js");

test("compare successive builds for the same day without inventing missing readings", () => {
  const runs = { d: { sat: 0 }, c: { sat: 2 }, a: { sat: null }, b: { sun: 30 } };
  assert.deepEqual(revisions(runs, "sat").map(r => r.delta), [-2, null]);
});

test("a missing build separates revisions without dropping the earlier reading", () => {
  const runs = { a: { sat: 8 }, b: { sat: null }, c: { sat: 11 } };
  assert.deepEqual(revisions(runs, "sat").map(r => r.delta), [null, null, null]);
});

test("a new date starts with its first measurement, even when that measurement is zero", () => {
  const runs = Object.fromEntries(Array.from({ length: 24 }, (_, i) =>
    [String(i).padStart(2, "0"), { sat: i === 23 ? 0 : null, sun: null }]));
  assert.deepEqual(revisions(runs, "sat"), [{ stamp: "23", snow: 0, delta: null }]);
  assert.deepEqual(revisions(runs, "sun"), []);
});

test("an absent date between observations breaks the difference", () => {
  const runs = { a: { sat: 2 }, b: { sun: 4 }, c: { sat: 5 } };
  assert.deepEqual(revisions(runs, "sat").map(r => [r.snow, r.delta]), [[5, null], [null, null], [2, null]]);
});
