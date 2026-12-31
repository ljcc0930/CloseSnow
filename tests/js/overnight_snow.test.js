const test = require("node:test");
const assert = require("node:assert/strict");
const { compare } = require("../../assets/js/overnight_snow.js");

test("morning headers use the union of local dates and preserve dry nights", () => {
  const { rows } = compare([{ overnight_snowfall_cm: { "2027-01-01": 0 } },
    { overnight_snowfall_cm: { "2026-12-31": 4.5 } }]);
  assert.deepEqual(rows.map(row => row.values), [[null, 0], [4.5, null]]);
});
