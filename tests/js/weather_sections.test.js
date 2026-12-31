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
    favoriteResortIds: new Set(), unitModes: {},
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
  state.unitModes.sun_time = "imperial";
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

test("desktop precipitation tabs keep the weekly and daily tables", () => {
  for (const forecastTab of ["snowfall", "rainfall"]) {
    const { renderer } = create({ forecastTab, layoutMode: "desktop" });
    const html = renderer.render(reports);
    assert.match(html, /data-sticky-leading-cols="4"/);
    assert.match(html, /class='week-group'>Weekly/);
    assert.doesNotMatch(html, /class="precip-chart|class="precip-view-toggle"/);
  }
});

test("forecast tabs show the current units without per-table unit buttons", () => {
  for (const layoutMode of ["desktop", "compact"]) {
    const { state, renderer } = create({
      layoutMode, precipView: "table", temperatureView: "table",
      unitModes: { snow: "imperial", rain: "metric", temp: "imperial", sun_time: "imperial" },
    });
    const units = { snowfall: "in", rainfall: "mm", temperature: "°F", daylight: "12h", summary: "°F / in / mm" };
    for (const { key } of sections.FORECAST_TABS) {
      state.forecastTab = key;
      const html = renderer.render(reports);
      assert.doesNotMatch(html, /unit-toggle|unit-switch|data-target-kind/);
      if (units[key]) assert.ok(html.includes(`class="forecast-unit">${units[key]}</span>`), key);
      if (key === "snowfall") assert.match(html, /data-metric-value='12\.500000'>4\.9<\/\w+>/);
      if (key === "temperature") assert.match(html, /data-metric-value='3\.000000'>37\.4<\/td>/);
      if (key === "daylight") assert.match(html, />7:15 PM<\/td>/);
    }
  }
});

test("summary and overview can follow mixed units or use an independent override", () => {
  for (const layoutMode of ["desktop", "compact"]) {
    const unitModes = { snow: "imperial", rain: "metric", temp: "metric", compact_summary: "auto" };
    const { renderer } = create({ forecastTab: "summary", layoutMode, unitModes });
    const data = [{ ...reports[0], daily: [{ ...reports[0].daily[0], snowfall_cm: 2.54, rain_mm: 25.4 }] }];
    const mixed = renderer.render(data);
    assert.match(mixed, /data-compact-unit-label="snow">in<\/em>/);
    assert.match(mixed, /data-compact-metric-value="2\.540000">1(?:\.0)?<\/span>/);
    assert.match(mixed, /data-compact-metric-value="25\.400000">25\.4<\/span>/);
    assert.match(mixed, /data-compact-metric-value="3\.000000">3<\/span>/);
    unitModes.compact_summary = "imperial";
    const imperial = renderer.render(data);
    assert.match(imperial, /data-compact-metric-value="25\.400000">1(?:\.00)?<\/span>/);
    assert.match(imperial, /data-compact-metric-value="3\.000000">37<\/span>/);
    unitModes.compact_summary = "metric";
    assert.match(renderer.render(data), /data-compact-unit-label="snow">cm<\/em>/);
    unitModes.compact_summary = "auto";
    assert.equal(renderer.render(data), mixed);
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
  const dry = summary({ weather_code: 0, temperature_max_c: 0, temperature_min_c: -4, snowfall_cm: 0, rain_mm: 0 });
  assert.match(dry, /aria-label="Clear sky"/);
  assert.match(dry, /class="sr-only">High /);
  assert.match(dry, />0<\/span>°/);
  assert.doesNotMatch(dry, /summary-amount/);
  const mixed = summary({ weather_code: 73, snowfall_cm: 2.54, rain_mm: 0.01 }, { snow: "imperial", rain: "imperial" });
  assert.equal((mixed.match(/class="summary-amount"/g) || []).length, 2);
  assert.match(mixed, /data-compact-metric-value="2.540000">1<\/span>/);
  assert.match(mixed, /&lt;0.01/);
  assert.doesNotMatch(mixed, /summary-temperatures/);
  assert.match(summary({}), /aria-label="No data">—/);
});

// A unit change may edit existing readings, but must never reset the forecast or its scrollers.
function scope(selectors) {
  return {
    querySelectorAll: selector => selectors[selector] || [],
    querySelector: selector => selectors[selector]?.[0] || null,
    set innerHTML(_) { assert.fail("replaced the forecast"); },
    set scrollLeft(_) { assert.fail("reset the scroller"); },
    set scrollTop(_) { assert.fail("reset the scroller"); },
  };
}

test("unit changes edit the mounted cells and skip unrelated tabs and overridden summaries", () => {
  const { state, renderer } = create({ forecastTab: "snowfall", unitModes: { compact_summary: "auto" } });
  const heading = { textContent: "cm" };
  const cell = { dataset: { metricValue: "2.540000" }, textContent: "2.5" };
  const card = { dataset: { compactUnitKind: "snow", compactMetricValue: "12.700000" }, closest: () => null };
  const label = { dataset: { compactUnitLabel: "snow" } };
  const root = scope({
    ".forecast-unit": [heading],
    '[data-kind="snow"][data-metric-value]': [cell],
    '[data-compact-unit-kind="snow"]': [card],
    '[data-compact-unit-label="snow"]': [label],
  });
  state.unitModes.snow = "imperial";
  renderer.updateUnits(root, "snow");
  assert.deepEqual([heading, cell, label, card].map(el => el.textContent), ["in", "1.0", "in", "5.0"]);
  state.unitModes.rain = "imperial";
  renderer.updateUnits(root, "rain");
  assert.equal(heading.textContent, "in");
  state.unitModes.compact_summary = "imperial";
  state.unitModes.snow = "metric";
  renderer.updateUnits(root, "snow");
  assert.deepEqual([heading, cell, label, card].map(el => el.textContent), ["cm", "2.5", "in", "5.0"]);
});

test("returning to mixed units updates the summary heading, rounded temperatures and phone trace labels", () => {
  const { state, renderer } = create({
    forecastTab: "summary", layoutMode: "compact",
    unitModes: { compact_summary: "auto", rain: "imperial", temp: "metric", snow: "metric" },
  });
  const heading = {};
  const temp = { dataset: { compactUnitKind: "temp", compactMetricValue: "-3.4" }, closest: () => null };
  const rain = { dataset: { compactUnitKind: "rain", compactMetricValue: "0.1" }, closest: () => true };
  const label = { dataset: { compactUnitLabel: "rain" } };
  const root = scope({
    ".forecast-unit": [heading], "[data-compact-unit-kind]": [temp, rain], "[data-compact-unit-label]": [label],
  });
  renderer.updateUnits(root, "compact_summary");
  assert.deepEqual([heading, temp, rain, label].map(el => el.textContent), ["°C / cm / in", "-3", "<0.01", "in"]);
  state.unitModes.compact_summary = "imperial";
  renderer.updateUnits(root, "compact_summary");
  assert.equal(heading.textContent, "°F / in / in");
  assert.equal(temp.textContent, "26");
});

test("the selected rain bar and its detail readings stay in sync across rapid reversals", () => {
  const { renderer, state } = create({ forecastTab: "rainfall", layoutMode: "compact" });
  const total = {};
  const legend = {};
  const day = {
    ...scope({ ".precip-daily-mark span": [total] }),
    dataset: { chartValues: "[25.4,0.1,0,null,null]", date: "2026-09-12" },
    "aria-pressed": "true",
    getAttribute(key) { return this[key]; },
    setAttribute(key, value) { this[key] = value; },
  };
  const details = Array.from({ length: 5 }, (_, i) => i >= 3 ? { textContent: "No data" } : {
    ...scope({ ".reading-value": [{}], ".reading-unit": [{}] }),
    get textContent() {
      return `${this.querySelector(".reading-value").textContent} ${this.querySelector(".reading-unit").textContent}`;
    },
  });
  const row = {
    ...scope({ "[data-chart-values]": [day], ".precip-reading dd": details }),
    dataset: { chartName: "Test <Mountain>" },
  };
  const root = scope({ ".precip-chart-wrap": [{}], "[data-chart-name]": [row], "[data-chart-unit]": [legend] });
  for (const mode of ["imperial", "metric", "imperial"]) {
    state.unitModes.rain = mode;
    renderer.updateUnits(root, "rain");
    assert.equal(total.textContent, mode === "imperial" ? "1" : "25.4");
    assert.equal(day["aria-pressed"], "true");
    const expected = mode === "imperial"
      ? ["1 in", "<0.01 in", "0 in", "No data", "No data"]
      : ["25.4 mm", "0.1 mm", "0 mm", "No data", "No data"];
    assert.deepEqual(details.map(item => item.textContent), expected);
    const html = renderer.renderPrecipReading(day.dataset.date, JSON.parse(day.dataset.chartValues));
    assert.equal((html.match(/class="reading-value"/g) || []).length, 3);
    assert.equal((html.match(/<dd>No data<\/dd>/g) || []).length, 2);
    assert.ok(html.includes(mode === "imperial"
      ? 'class="reading-value">&lt;0.01</span> <span class="reading-unit">in</span>'
      : 'class="reading-value">0.1</span> <span class="reading-unit">mm</span>'));
  }
  assert.equal(legend.textContent, "Daily total (in)");
  assert.match(day["aria-label"], /Total: 1 in · 00–08: <0.01 in · 08–16: 0 in · 16–24: No data/);
});

test("temperature marks, missing readings, accessible text and freezing legend update together", () => {
  const { renderer } = create({ forecastTab: "temperature", layoutMode: "compact", unitModes: { temp: "imperial" } });
  const low = {};
  const label = {};
  const freezing = {};
  const day = {
    ...scope({ ".sr-only": [label], ".temp-low": [low] }),
    dataset: { chartValues: "[-5,null]", date: "2026-09-12" },
  };
  const row = { ...scope({ "[data-chart-values]": [day] }), dataset: { chartName: "Test" } };
  const root = scope({ ".precip-chart-wrap": [{}], "[data-chart-name]": [row], "[data-freezing]": [freezing] });
  renderer.updateUnits(root, "temp");
  assert.equal(low.textContent, "23");
  assert.equal(label.textContent, "Test · 2026-09-12 · Low: 23°F · High: No data");
  assert.equal(freezing.textContent, "32° freezing");
});

test("daylight switches back to the raw times without resetting the table", () => {
  const { renderer, state } = create({ forecastTab: "daylight" });
  const cells = ["00:00", "12:15", "19:30", ""].map(sunTimeRaw => ({ dataset: { sunTimeRaw } }));
  const heading = {};
  const root = scope({ ".forecast-unit": [heading], "[data-sun-time-raw]": cells });
  state.unitModes.sun_time = "imperial";
  renderer.updateUnits(root, "sun_time");
  assert.equal(heading.textContent, "12h");
  assert.deepEqual(cells.map(cell => cell.textContent), ["12:00 AM", "12:15 PM", "7:30 PM", ""]);
  state.unitModes.sun_time = "metric";
  renderer.updateUnits(root, "sun_time");
  assert.equal(heading.textContent, "24h");
  assert.deepEqual(cells.map(cell => cell.textContent), ["00:00", "12:15", "19:30", ""]);
});

test("only changed readings in view animate and a rapid reversal keeps the latest value", () => {
  const { state, renderer } = create({ forecastTab: "snowfall", unitModes: { snow: "imperial" } });
  const bounds = { left: 0, top: 60, right: 440, bottom: 200 };
  const scroller = { contains: () => true, getBoundingClientRect: () => bounds };
  const doc = {
    defaultView: { innerWidth: 800, innerHeight: 600, matchMedia: () => ({ matches: true }) },
    createRange: () => ({
      selectNodeContents(node) { this.node = node; },
      getBoundingClientRect() { return { left: this.node.getBoundingClientRect().left + 8 }; },
    }),
    createElement: () => ({
      dataset: {},
      style: { setProperty(key, value) { this[key] = value; } },
      getBoundingClientRect: () => ({ left: 120 }),
      appendChild(child) { this.child = child; },
      addEventListener(name, fn) { this[name] = fn; },
      get firstChild() { return { textContent: this.textContent }; },
    }),
  };
  const reading = (left, top) => ({
    ownerDocument: doc, classList: { contains: () => false },
    dataset: { metricValue: "127" }, textContent: "127.0",
    getBoundingClientRect: () => ({ left, top, width: 60, height: 20, right: left + 60, bottom: top + 20 }),
    replaceChildren(layer) {
      this.layer = layer;
      this.textContent = layer.child.textContent;
      layer.replaceWith = text => {
        if (this.layer !== layer) return;
        this.textContent = text.textContent;
        delete this.layer;
      };
    },
  });
  const visible = reading(100, 80);
  const clipped = reading(460, 80);
  const unchanged = { ...reading(200, 80), textContent: "50.0" };
  const root = scope({
    "[data-sticky-single-table-section], .mobile-forecast-wrap, .precip-chart-wrap": [scroller],
    '[data-kind="snow"][data-metric-value]': [visible, clipped, unchanged],
  });
  root.ownerDocument = doc;
  renderer.updateUnits(root, "snow");
  const first = visible.layer;
  assert.equal(first.dataset.previous, "127.0");
  assert.equal(first.style["--unit-offset"], "-12px");
  assert.equal(visible.textContent, "50.0");
  assert.equal(clipped.textContent, "50.0");
  assert.equal(clipped.layer, undefined);
  assert.equal(unchanged.layer, undefined);

  state.unitModes.snow = "metric";
  renderer.updateUnits(root, "snow");
  first.child.animationcancel();
  assert.equal(visible.layer.dataset.previous, "50.0");
  visible.layer.child.animationend();
  assert.equal(visible.textContent, "127.0");
  assert.equal(visible.layer, undefined);
});

test("reduced motion updates the final text immediately without measuring the layout", () => {
  const { renderer } = create({ forecastTab: "snowfall", unitModes: { snow: "imperial" } });
  const heading = { textContent: "cm" };
  const root = scope({ ".forecast-unit": [heading] });
  root.ownerDocument = { defaultView: { matchMedia(query) {
    assert.equal(query, "(prefers-reduced-motion: no-preference)");
    return { matches: false };
  } } };
  renderer.updateUnits(root, "snow");
  assert.equal(heading.textContent, "in");
});
