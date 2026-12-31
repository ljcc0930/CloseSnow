const test = require("node:test");
const assert = require("node:assert/strict");
const { weekend, compare } = require("../../assets/js/weekend_outlook.js");

test("weekends span years and Sundays retain Saturday's history", () => {
  const dates = ["2027-01-02", "2027-01-03"];
  for (const date of ["2026-12-31", ...dates]) assert.deepEqual(weekend(date), dates);
  const day = (i, snow) => ({ date: dates[i], snowfall_cm: snow });
  const rows = compare([
    { daily: [day(1, 30)] },
    { past_14d_daily: [day(0, 0)], daily: [day(1, 0)] },
    { daily: [day(0, 5), day(1, 2)] },
  ], dates);
  assert.deepEqual(rows.map(row => row.total), [7, 0, null]);
});
