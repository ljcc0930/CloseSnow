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

const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function comparison(request) {
  const inputs = [];
  const list = {
    replaceChildren() { inputs.length = 0; },
    querySelectorAll() { return inputs; },
    append() {},
  };
  const nodes = { fieldset: list, div: { replaceChildren() {} }, p: {}, select: { value: "snowfall" }, "[data-compare]": {} };
  const dialog = { querySelector: key => nodes[key], showModal() {} };
  const document = {
    getElementById: () => dialog,
    createElement(tag) {
      const node = { append() {} };
      if (tag === "input") inputs.push(node);
      return node;
    },
  };
  const deadline = new AbortController();
  const context = vm.createContext({
    window: {}, document, fetch: request, URL, URLSearchParams, AbortController,
    AbortSignal: { any: signals => AbortSignal.any(signals), timeout(ms) {
      assert.equal(ms, 15000);
      return deadline.signal;
    } },
  });
  for (const file of ["weather_colors", "weather_page_formatters", "compare_favorites"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../../assets/js", file + ".js"), "utf8"), context);
  }
  const ids = ["alpha", "beta"];
  context.window.CloseSnowFavoriteComparison.open(ids.map(id => ({ resort_id: id, query: id })),
    new Set(ids), "https://test.test/data.json", { snow: "metric" });
  return { button: nodes["[data-compare]"], notice: nodes.p, output: nodes.div, deadline, dialog };
}

const response = (id, fields = {}) => ({
  ok: true, json: async () => ({
    resort_id: id, model: "synthetic-theme-qa", timezone: "UTC", hours: 1,
    hourly: { time: ["2027-01-01T01:00"], snowfall: [id === "alpha" ? 13 : 17], rain: [null],
      wind_speed_10m: [1], visibility: [200], precipitation_probability: [0], ...fields },
  }),
});

test("a stalled request cannot hide a successful resort or permanently disable retries", async () => {
  let retry = false;
  const view = comparison(async (url, { signal }) => {
    if (url.includes("alpha")) return response("alpha");
    if (retry) return response("beta");
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  });
  const pending = view.button.onclick();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(view.output.innerHTML, />13<\/td>/);
  view.deadline.abort();
  await pending;
  assert.equal(view.button.disabled, false);
  assert.match(view.notice.textContent, /retry/);
  retry = true;
  await view.button.onclick();
  assert.match(view.output.innerHTML, />17<\/td>/);
});

test("only successful valid series are reused across retries", async () => {
  for (const bad of [{time:"oops"}, {time:["2027-02-30T00:00"]}, {snowfall:"3"}, {rain:[]}, {visibility:[false]}]) {
    const calls = [];
    const view = comparison(async url => {
      const id = url.includes("alpha") ? "alpha" : "beta";
      calls.push(id);
      return response(id, id === "beta" && calls.length === 2 ? bad : {});
    });
    await view.button.onclick();
    assert.match(view.notice.textContent, /retry/);
    await view.button.onclick();
    assert.deepEqual(calls, ["alpha", "beta", "beta"]);
    assert.match(view.output.innerHTML, />17<\/td>/);
  }
});
