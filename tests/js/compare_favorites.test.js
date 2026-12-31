const test = require("node:test");
const assert = require("node:assert/strict");
const { align, endpoint } = require("../../assets/js/compare_favorites.js");

test("favorite hours align by local timestamp, retain zero, and tolerate one unavailable resort", () => {
  const series = (time, snowfall) => ({ hourly: { time, snowfall } });
  assert.deepEqual(align([series(["b", "c"], [0, 4]), series(["a", "b"], [2, null]), null], "snowfall"),
    [["a", null, 2, null], ["b", 0, null, null], ["c", 4, null, null]]);
});

test("favorite data URLs honor Pages prefixes and split backends", () => {
  assert.equal(endpoint("https://test.test/site/data.json", "abc"), "https://test.test/site/resort/abc/hourly.json");
  assert.equal(endpoint("https://api.test/p/api/data?search=old", "a b"), "https://api.test/p/api/resort-hourly?resort_id=a+b&hours=72");
});
