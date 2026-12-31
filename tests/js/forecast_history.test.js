const test = require("node:test");
const assert = require("node:assert/strict");
const { revisions } = require("../../assets/js/forecast_history.js");

test("compare successive builds for the same day without inventing missing readings", () => {
  const runs = { d: { sat: 0 }, c: { sat: 2 }, a: { sat: null }, b: { sun: 30 } };
  assert.deepEqual(revisions(runs, "sat").map(r => r.delta), [-2, null, null]);
});
