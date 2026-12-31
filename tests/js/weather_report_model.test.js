const test = require("node:test");
const assert = require("node:assert/strict");
const model = require("../../assets/js/weather_report_model.js");

const reports = [
  { resort_id: "alpine", query: "Alpine", admin1: "CA", subregion: "west-coast", default_resort: true, pass_types: ["IKON"], daily: [{ snowfall_cm: 0 }], week1_total_snowfall_cm: 4, week2_total_snowfall_cm: 2 },
  { resort_id: "bowl", query: "Snow Bowl", admin1: "CO", subregion: "rockies", pass_types: ["epic"], search_terms: ["Hidden Valley"], daily: [{ snowfall_cm: 5 }], week1_total_snowfall_cm: 12, week2_total_snowfall_cm: null },
  { resort_id: "cedar", query: "Cedar", admin1: "UT", subregion: "rockies", ljcc_favorite: true, pass_types: ["ikon"], daily: [], week1_total_snowfall_cm: null, week2_total_snowfall_cm: 8 },
];
const filters = (overrides = {}) => ({
  search: "", searchAll: true, favoritesOnly: false, includeDefault: false,
  passTypes: new Set(), subregions: new Set(), sortBy: "name", ...overrides,
});
const ids = (items) => items.map((report) => report.resort_id);

test("mobile table history uses the published forecast boundary and aligns sparse resorts by date", () => {
  const day = (date, snow) => ({ date, snowfall_cm: snow });
  const data = [
    { past_14d_daily: [day("2026-10-17", 99), day("2026-10-18", 0), day("2026-10-31", 8), day("2026-11-01", 90)],
      daily: [day("2026-11-01", 3), day("2026-11-02", 0), day("2026-11-03", 15)] },
    { daily: [day("2026-11-02", 4)] },
    { past_14d_daily: [day("2026-10-31", 7)], daily: [{ snowfall_cm: 5 }] },
  ];
  const { history, forecast, rows } = model.forecastTableTimeline(data, 2, "2026-12-03");
  assert.deepEqual(history, ["2026-10-18", "2026-10-31"]);
  assert.deepEqual(forecast, ["2026-11-01", "2026-11-02"]);
  assert.deepEqual(rows.map(row => row.days.map(d => d.snowfall_cm)), [
    [0, 8, 3, 0], [undefined, undefined, undefined, 4], [undefined, 7, 5, undefined],
  ]);
});

test("dated history can precede undated forecast columns or stand alone", () => {
  const past = { date: "2026-01-11", snowfall_cm: 1 };
  const legacy = { snowfall_cm: 0 };
  const timeline = daily => model.forecastTableTimeline([{ past_14d_daily: [past], daily }], 2, "2026-01-12");
  assert.deepEqual(timeline([legacy]).rows[0].days, [past, legacy, {}]);
  assert.deepEqual(timeline([]).rows[0].days, [past]);
  assert.deepEqual(timeline([]).forecast, []);
  assert.deepEqual(model.forecastTableTimeline([{ past_14d_daily: [past] }], 2, "2026-12-03").history, [past.date]);
});

test("precipitation bars share a calendar and scale across resorts, even with gaps or short forecasts", () => {
  const dated = (date, snowfall_cm) => ({ date, snowfall_cm, blocks: [0, snowfall_cm, 0] });
  const { dates, rows, maximumDaily } = model.precipitationTimeline([
    { past_14d_daily: [dated("2026-10-24", 200), dated("2026-10-25", 0), dated("2026-10-31", 5)],
      daily: [dated("2026-11-01", 1), dated("2026-11-03", 3), dated("2026-11-15", 2)] },
    { daily: [dated("2026-11-02", 10)] },
  ], { daily: day => day.snowfall_cm, blockField: "blocks" }, new Date(2026, 10, 1));
  assert.equal(dates.length, 22);
  assert.equal(new Set(dates.map(day => day.date)).size, 22);
  assert.deepEqual(dates[0], { date: "2026-10-25", offset: -7 });
  assert.deepEqual(dates[7], { date: "2026-11-01", offset: 0 });
  assert.deepEqual(dates[21], { date: "2026-11-15", offset: 14 });
  assert.equal(maximumDaily, 10);
  assert.equal(rows[0].days[21].mean, 2 / 3);
  assert.equal(rows[0].days[8].mean, null);
  assert.equal(rows[0].days[0].total, 0);
  assert.deepEqual(rows[0].days.slice(6, 10).map(day => day.total), [5, 1, null, 3]);
  assert.equal(rows[0].days[21].total, 2);
  assert.deepEqual(rows[1].days.slice(6, 10).map(day => day.total), [null, null, 10, null]);
});

test("temperature ranges preserve individual observations and include freezing in the shared scale", () => {
  const today = new Date(2026, 10, 1);
  const reading = (date, low, high) => ({ date, temperature_min_c: low, temperature_max_c: high });
  const timeline = model.temperatureTimeline([{
    past_14d_daily: [reading("2026-10-31", -8, -2)],
    daily: [reading("2026-11-01", 0, 0), reading("2026-11-02", null, 4), reading("2026-11-03", 20, -5)],
  }, { daily: [reading("2026-11-01", 3, 10)] }], today);
  assert.equal(timeline.minimum, -8);
  assert.equal(timeline.maximum, 10);
  assert.equal(timeline.dates.length, 22);
  assert.deepEqual(timeline.rows[0].days.slice(6, 10), [
    { low: -8, high: -2 }, { low: 0, high: 0 }, { low: null, high: 4 }, { low: null, high: null },
  ]);
  const warm = model.temperatureTimeline([{ daily: [reading("2026-11-01", 3, 10)] }], today);
  assert.equal(warm.minimum, 0);
  assert.equal(warm.maximum, 10);
});

test("search all overrides saved scope but still matches indexed aliases", () => {
  assert.deepEqual(ids(model.selectReports(reports, filters({
    search: " HIDDEN VALLEY ", favoritesOnly: true, includeDefault: true,
    passTypes: new Set(["ikon"]), subregions: new Set(["west-coast"]),
  }), new Set())), ["bowl"]);
});

test("search within filters retains favorites, pass, and regional restrictions", () => {
  const scoped = filters({ search: "bowl", searchAll: false, favoritesOnly: true, passTypes: ["EPIC"], subregions: ["ROCKIES"] });
  assert.deepEqual(ids(model.selectReports(reports, scoped, new Set(["bowl"]))), ["bowl"]);
  assert.deepEqual(model.selectReports(reports, scoped, new Set()), []);
});

test("region search matches region fields and readable subregion names", () => {
  assert.deepEqual(ids(model.selectReports(reports, filters({ search: "Rockies" }))), ["cedar", "bowl"]);
  assert.deepEqual(ids(model.selectReports(reports, filters({ search: "West Coast" }))), ["alpine"]);
  assert.deepEqual(ids(model.selectReports(reports, filters({ search: "west-coast" }))), ["alpine"]);
  const regional = [{ resort_id: "southern", query: "Southern", region: "oceania", subregion: "australia-new-zealand" }];
  for (const search of ["Oceania", "Australia / New Zealand", "Australia New Zealand", "australia-new-zealand"]) {
    assert.deepEqual(ids(model.selectReports(regional, filters({ search }))), ["southern"], search);
  }
});

test("default scope accepts the legacy default flag; blank search does not bypass it", () => {
  assert.deepEqual(ids(model.selectReports(reports, filters({ includeDefault: true, search: "  " }))), ["alpine", "cedar"]);
});

test("snow sorts handle missing values, zero, and partial two-week totals", () => {
  assert.deepEqual(ids(model.sortReports(reports, "today_snow")), ["bowl", "alpine", "cedar"]);
  assert.deepEqual(ids(model.sortReports(reports, "week_snow")), ["bowl", "alpine", "cedar"]);
  assert.deepEqual(ids(model.sortReports(reports, "next_week_snow")), ["cedar", "alpine", "bowl"]);
  assert.deepEqual(ids(model.sortReports(reports, "two_week_snow")), ["bowl", "cedar", "alpine"]);
});

test("equal missing snow values use the geographic tie-break", () => {
  const missing = [{ query: "Zulu", admin1: "UT" }, { query: "Alpha", admin1: "CA" }];
  assert.deepEqual(model.sortReports(missing, "week_snow").map((report) => report.query), ["Alpha", "Zulu"]);
});

test("favorite sorting and selection are pure and cannot mutate source arrays", () => {
  const source = Object.freeze([...reports]);
  const favorites = new Set(["cedar"]);
  assert.deepEqual(ids(model.sortReports(source, "favorites", favorites)), ["cedar", "alpine", "bowl"]);
  assert.deepEqual(ids(model.selectReports(source, filters({ sortBy: "week_snow" }), favorites)), ["bowl", "alpine", "cedar"]);
  assert.deepEqual(ids(source), ["alpine", "bowl", "cedar"]);
  assert.deepEqual([...favorites], ["cedar"]);
});

test("payload and filter metadata tolerate invalid rows and normalize pass labels", () => {
  assert.deepEqual(model.payloadReports({ reports: [null, false, [], ...reports] }), reports);
  assert.deepEqual(model.deriveAvailableFilters(reports).pass_type, { ikon: 2, epic: 1 });
});

test("compact static rows expand once without changing API data or losing zeroes", () => {
  const packed = { home_day_fields: ["date", "snowfall_cm"], reports: [
    { daily: [["2026-12-31", 0]], past_14d_daily: [["2026-12-30", null]] },
  ] };
  const expanded = model.expandHomePayload(packed);
  assert.deepEqual(expanded.reports[0].daily, [{ date: "2026-12-31", snowfall_cm: 0 }]);
  assert.equal(expanded.reports[0].past_14d_daily[0].snowfall_cm, null);
  assert.equal(model.expandHomePayload(expanded), expanded);
  assert.equal(model.expandHomePayload(null), null);
  assert.equal(packed.reports[0].daily[0][1], 0);
});
