const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const sections = require("../../assets/js/weather_sections.js");
const reportModel = require("../../assets/js/weather_report_model.js");

const browser = { window: {} };
vm.createContext(browser);
for (const file of ["weather_colors.js", "weather_page_formatters.js", "compact_daily_summary.js", "weather_code_emoji.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../../assets/js", file), "utf8"), browser);
}
const create = (overrides = {}) => {
  const state = {
    payload: { forecast_days: 4 }, previewDate: "2026-09-12", layoutMode: "desktop",
    favoriteResortIds: new Set(), compactSummaryUnitMode: "metric", sunTimeToggleMode: "metric",
    ...overrides,
  };
  return { state, renderer: sections.createRenderer({
    state, reportModel, formatters: browser.window.CloseSnowWeatherPageFormatters,
    compactDailySummary: browser.window.CloseSnowCompactDailySummary,
    weatherCode: browser.window.CloseSnowWeatherCode,
  }) };
};
const reports = [{
  resort_id: "test", query: "Test <Mountain>", city: "Tahoe", admin1: "CA", week1_total_snowfall_cm: 12.5,
  week2_total_snowfall_cm: 4, week1_total_rain_mm: 1,
  daily: [{ date: "2026-09-12", snowfall_cm: 2.5, temperature_min_c: -4, temperature_max_c: 3, weather_code: 71, sunrise_local_hhmm: "06:30", sunset_local_hhmm: "19:15" }],
}];

test("every forecast view renders exactly one table and a complete accessible tab set", () => {
  const { state, renderer } = create();
  for (const { key } of sections.FORECAST_TABS) {
    state.forecastTab = key;
    const html = renderer.render(reports);
    assert.equal((html.match(/<table\b/g) || []).length, 1, key);
    assert.equal((html.match(/role="tab"/g) || []).length, 6);
    assert.equal((html.match(/role="tabpanel"/g) || []).length, 6);
    assert.equal((html.match(/aria-selected="true"/g) || []).length, 1);
    assert.match(html, new RegExp(`id="forecast-tab-${key}"[^>]*aria-selected="true"`));
    assert.match(html, /Test &lt;Mountain&gt;/);
  }
});

test("tab navigation wraps and supports Home and End", () => {
  assert.equal(sections.tabForKey("summary", "ArrowLeft"), "daylight");
  assert.equal(sections.tabForKey("daylight", "ArrowRight"), "summary");
  assert.equal(sections.tabForKey("rainfall", "Home"), "summary");
  assert.equal(sections.tabForKey("summary", "End"), "daylight");
  assert.equal(sections.tabForKey("summary", "Tab"), null);
  assert.equal(sections.resolveTab("unknown"), "snowfall");
});

test("rendering reads current explicit state while preserving selected view", () => {
  const { state, renderer } = create({ forecastTab: "daylight" });
  state.sunTimeToggleMode = "imperial";
  state.favoriteResortIds.add("test");
  const html = renderer.render(reports);
  assert.match(html, /6:30 AM/);
  assert.match(html, /7:15 PM/);
  assert.match(html, /data-resort-id='test' data-favorite-active='1'/);
  assert.match(html, /id="forecast-tab-daylight"[^>]*aria-selected="true"/);
  assert.match(renderer.render([], "No saved resorts."), /No saved resorts\./);
  assert.equal(state.forecastTab, "daylight");
});

test("mobile opens on the snowfall chart and can show the original weekly and daily table", () => {
  const { state, renderer } = create({ layoutMode: "compact" });
  const html = renderer.render(reports);
  assert.match(html, /id="forecast-tab-snowfall"[^>]*aria-selected="true"/);
  assert.match(html, /<th scope="rowgroup" colspan="22" class="precip-resort-heading">/);
  assert.equal((html.match(/class="precip-calendar"/g) || []).length, 22);
  assert.match(html, /role="switch" aria-label="Snowfall table view" aria-checked="false"/);
  assert.match(html, /class="precip-daily-mark"[^>]*><span>2\.5<\/span>/);
  assert.doesNotMatch(html, /class="precip-mean-line"/);
  assert.equal((html.match(/class="precip-bar-cell\b/g) || []).length, 22);
  assert.match(html, /data-favorite-all='1'/);
  state.precipView = "table";
  const table = renderer.render(reports);
  assert.match(table, /role="switch" aria-label="Snowfall table view" aria-checked="true"/);
  assert.match(table, /data-metric-value='12\.500000'/);
  assert.match(table, /data-metric-value='2\.500000'/);
  assert.doesNotMatch(table, /precip-bar-cell/);
});

test("rain charts distinguish trace amounts, dry days, and missing days in inches", () => {
  const { renderer } = create({ forecastTab: "rainfall", layoutMode: "compact", unitModes: { rain: "imperial" } });
  const html = renderer.render([{ ...reports[0], daily: [
    { date: "2026-09-12", rain_mm: 0.1, rain_8h_mm: [0.1, 0, 0] }, { date: "2026-09-13", rain_mm: 0, rain_8h_mm: [0, null, 0] },
  ] }]);
  assert.match(html, /00–08: &lt;0.01 in · 08–16: 0 in · 16–24: 0 in · Mean: &lt;0.01 in/);
  assert.match(html, /00–08: 0 in · 08–16: No data · 16–24: 0 in · Mean: No data/);
  assert.doesNotMatch(html, /class="precip-mean-line"/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

test("the daily mean curve levels off at the peak and stops at an incomplete day", () => {
  const { renderer } = create();
  const daily = [0, 16, 0, null, 8].map((value, i) => ({
    date: `2026-09-${12 + i}`,
    snowfall_8h_cm: [value, value, value],
  }));
  const html = renderer.render([{ ...reports[0], daily }]);
  const paths = Array.from(html.matchAll(/class="precip-mean-line" d="([^"]+)"/g), match => match[1]);
  assert.equal(paths.length, 3);
  // At the peak both control points touching the sample have its y coordinate.
  assert.match(paths[1], /10 4 30 4M30 4 C50 4 /);
  assert.equal((html.match(/class="precip-mean-dot"/g) || []).length, 4);
});

test("desktop charts center each day's three bars and leave a wider gap between dates", () => {
  const { renderer } = create();
  const html = renderer.render([{ ...reports[0], daily: [
    { date: "2026-09-12", snowfall_cm: 6, snowfall_8h_cm: [1, 2, 3] },
  ] }]);
  const [, cellWidth, bars] = html.match(/<svg class="precip-bars" viewBox="0 0 (\d+) 72"[^>]*>(<rect[^<]+<rect[^<]+<rect[^<]+)<\/svg>/);
  const [first, middle, last] = Array.from(bars.matchAll(/ x="([\d.]+)"[^>]* width="([\d.]+)"/g), match => ({
    x: Number(match[1]), width: Number(match[2]),
  }));
  const innerGap = middle.x - first.x - first.width;
  const rightMargin = Number(cellWidth) - last.x - last.width;
  assert.equal(first.x, rightMargin);
  assert.equal(last.x - middle.x - middle.width, innerGap);
  assert.ok(innerGap > 0 && innerGap < first.width && innerGap < rightMargin);
});

test("mobile precipitation charts share one horizontal scroller across independently rendered resorts", () => {
  const pair = [...reports, { ...reports[0], resort_id: "second", query: "Second Mountain" }];
  for (const forecastTab of ["snowfall", "rainfall"]) {
    const { renderer } = create({ layoutMode: "compact", forecastTab });
    const html = renderer.render(pair);
    assert.equal((html.match(/class="precip-chart-wrap"/g) || []).length, 1);
    const groups = [...html.matchAll(/class="precip-chart-group">([\s\S]*?)<\/table>/g)];
    assert.equal(groups.length, pair.length);
    for (const [, group] of groups) {
      assert.equal((group.match(/class="precip-resort-heading"/g) || []).length, 1);
      assert.equal((group.match(/class="precip-day"/g) || []).length, 22);
    }
  }
});

test("all unit selectors expose one native keyboard button with a named binary state", () => {
  for (const forecastTab of ["summary", "snowfall", "rainfall", "temperature", "daylight"]) {
    for (const mode of ["metric", "imperial"]) {
      const { renderer } = create({
        forecastTab, compactSummaryUnitMode: mode, sunTimeToggleMode: mode,
        unitModes: { snow: mode, rain: mode, temp: mode },
      });
      const html = renderer.render(reports);
      const switches = [...html.matchAll(/<button type="button" class="unit-toggle"([^>]*)>([\s\S]*?)<\/button>/g)];
      assert.ok(switches.length > 0, forecastTab);
      for (const [, attributes, content] of switches) {
        assert.match(attributes, /role="switch"/);
        assert.match(attributes, /aria-label="[^"]+"/);
        assert.match(attributes, new RegExp(`aria-checked="${mode === "imperial"}"`));
        assert.doesNotMatch(content, /<button\b/);
        assert.equal((content.match(/aria-hidden="true"/g) || []).length, 2);
      }
      assert.doesNotMatch(html, /class="unit-btn/);
    }
  }
});

test("phone tables share a multi-day calendar and group rows by resort", () => {
  const shifted = { ...reports[0], resort_id: "later", daily: [{ date: "2026-09-13", snowfall_cm: 7 }] };
  const { renderer, state } = create({ layoutMode: "compact", precipView: "table", temperatureView: "table" });
  for (const { key } of sections.FORECAST_TABS) {
    state.forecastTab = key;
    const html = renderer.render([...reports, shifted]);
    assert.equal((html.match(/class="mobile-forecast-wrap"/g) || []).length, 1, key);
    assert.equal((html.match(/scope="rowgroup"/g) || []).length, 2, key);
    assert.match(html, /--days:2/);
    assert.match(html, /aria-current="date"/);
  }
  state.forecastTab = "snowfall";
  const html = renderer.render([...reports, shifted]);
  assert.match(html, /<td[^>]+data-metric-value='2.500000'[^>]*>2.5<\/td><td>—<\/td>/);
  assert.match(html, /<td class='mobile-today'>—<\/td><td[^>]+data-metric-value='7.000000'/);
  assert.match(html, /class="mobile-week-totals"><span>Week 1 <b/);
  assert.match(html, /<span>Week 2 <b/);
  assert.match(renderer.render([], "No favorites."), /class="mobile-table-empty">No favorites\./);
});

test("one undated forecast still compares high and low and distinguishes zero from missing", () => {
  const { renderer } = create({ layoutMode: "compact", forecastTab: "temperature", temperatureView: "table", payload: { forecast_days: 1 } });
  const html = renderer.render([{ ...reports[0], daily: [{ temperature_max_c: 0 }] }]);
  assert.match(html, />Day 1<\/th>/);
  assert.match(html, />High<\/th><td[^>]+data-metric-value='0.000000'/);
  assert.match(html, />Low<\/th><td>—<\/td>/);
});

test("all six phone tables label the past and start at today with forecast-only week totals", () => {
  const { state, renderer } = create({ layoutMode: "compact", precipView: "table", temperatureView: "table" });
  const data = [{ ...reports[0], past_14d_daily: [{ date: "2026-09-11", snowfall_cm: 80 }] }];
  for (const { key } of sections.FORECAST_TABS) {
    state.forecastTab = key;
    const html = renderer.render(data);
    assert.match(html, /History <b>Sep 11<\/b>/);
    assert.match(html, /Forecast <b>Sep 12<\/b>/);
    assert.match(html, /class="mobile-history-day"/);
    assert.match(html, /data-table-anchor aria-current="date"/);
    const paired = key === "temperature" || key === "daylight";
    assert.equal((html.match(/<td class=["'][^"']*mobile-today/g) || []).length, paired ? 2 : 1);
    if (key === "snowfall") {
      assert.match(html, /Week 1 <b[^>]+data-metric-value='12\.500000'/);
      assert.match(html, /<td[^>]+data-metric-value='80\.000000'/);
    }
  }
});

test("phone temperature charts and tables have an independent view and preserve freezing readings", () => {
  const { state, renderer } = create({ forecastTab: "temperature", layoutMode: "compact", precipView: "table", unitModes: { temp: "imperial" } });
  const html = renderer.render([{ ...reports[0], daily: [
    { date: "2026-09-12", temperature_min_c: 0, temperature_max_c: 0 },
    { date: "2026-09-13", temperature_min_c: -5, temperature_max_c: null },
  ] }]);
  assert.match(html, /Temperature table view" aria-checked="false"/);
  assert.match(html, /32° freezing/);
  assert.match(html, /Low: 32°F · High: 32°F/);
  assert.match(html, /Low: 23°F · High: No data/);
  assert.equal((html.match(/class="temp-range-bar"/g) || []).length, 1);
  assert.equal((html.match(/class="temp-point"/g) || []).length, 1);
  assert.equal((html.match(/class="temp-missing"/g) || []).length, 20);
  assert.doesNotMatch(html, /NaN|Infinity/);
  state.temperatureView = "table";
  assert.match(renderer.render(reports), /class="mobile-forecast-table"/);
});

test("mobile summary hides repeated labels and dry amounts, and keeps mixed precipitation and trace amounts", () => {
  const summary = browser.window.CloseSnowCompactDailySummary.mobileDayHtml;
  const dry = summary({ weather_code: 0, temperature_max_c: 0, temperature_min_c: -4, snowfall_cm: 0, rain_mm: 0 }, "metric");
  assert.match(dry, /aria-label="Clear sky"/);
  assert.match(dry, /class="sr-only">High /);
  assert.match(dry, />0<\/span>°/);
  assert.doesNotMatch(dry, /summary-amount/);
  const mixed = summary({ weather_code: 73, snowfall_cm: 2.54, rain_mm: 0.01 }, "imperial");
  assert.equal((mixed.match(/class="summary-amount"/g) || []).length, 2);
  assert.match(mixed, /data-compact-metric-value="2.540000">1<\/span>/);
  assert.match(mixed, /&lt;0.01/);
  assert.doesNotMatch(mixed, /summary-temperatures/);
  assert.match(summary({}, "metric"), /aria-label="No data">—/);
});

test("desktop precipitation headers work for both populated and empty charts", () => {
  for (const forecastTab of ["snowfall", "rainfall"]) {
    const { renderer } = create({ forecastTab, precipView: "chart" });
    const chart = renderer.render(reports).split("precip-chart-desktop")[1];
    assert.match(chart, /scope="row" class="query-col"[\s\S]*resort\/test/);
    assert.match(chart, /favorite-all-btn/);
    assert.match(renderer.render([], "No resorts"), /colspan="23">No resorts/);
  }
});

test("desktop precipitation uses daily bars when no interval contains a reading", () => {
  const { renderer } = create({ forecastTab: "snowfall", precipView: "chart" });
  const daily = [
    { date: "2026-09-12", snowfall_cm: 16, snowfall_8h_cm: [null, null, null] },
    { date: "2026-09-13", snowfall_cm: 0, snowfall_8h_cm: [] },
  ];
  const html = renderer.render([{ ...reports[0], daily }]);
  assert.match(html, /Daily total \(cm\)/);
  assert.match(html, /class="precip-daily-mark" style="--fraction:1"><span>16<\/span>/);
  assert.match(html, /class="precip-daily-mark" style="--fraction:0"><span>0<\/span>/);
  assert.doesNotMatch(html, /Mean per 8h/);
});

test("mixed desktop charts label daily totals separately from measured intervals", () => {
  const { renderer } = create({ forecastTab: "rainfall", precipView: "chart", unitModes: { rain: "imperial" } });
  const daily = [
    { date: "2026-09-12", rain_mm: 25.4, rain_8h_mm: [null, null, null] },
    { date: "2026-09-13", rain_mm: 0, rain_8h_mm: [null, 0, null] },
    { date: "2026-09-14", rain_mm: null, rain_8h_mm: [null, null, null] },
  ];
  const html = renderer.render([{ ...reports[0], daily }]);
  assert.match(html, /Mean per 8h/);
  assert.equal((html.match(/class="precip-total-fallback"/g) || []).length, 1);
  assert.match(html, /<span>Day<\/span><strong>1<\/strong><span>in<\/span>/);
  assert.match(html, /<rect class="precip-band band-1"/);
  assert.doesNotMatch(html, /precip-daily-mark/);
});
