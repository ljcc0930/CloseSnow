const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const CloseSnowSlidingSwitch = require("../../assets/js/sliding_switch.js");
const { bind, load } = require("../../assets/js/unit_switch.js");

const mockStorage = (saved = {}) => ({
  getItem: key => saved[key] ?? null,
  setItem: (key, value) => { saved[key] = value; },
});

function settingsDom(localStorage = mockStorage()) {
  const window = { localStorage, CloseSnowSlidingSwitch };
  function element(tagName) {
    const listeners = {};
    return {
      tagName, children: [],
      appendChild(child) { this.children.push(child); },
      addEventListener(name, listener) { listeners[name] = listener; },
      emit(name, event = {}) { listeners[name](event); },
      setAttribute(name, value) { this[name] = value; },
      getAttribute(name) { return this[name]; },
      focus() { window.document.activeElement = this; },
    };
  }
  const trigger = element("button");
  const close = element("button");
  const rows = ["snow", "rain", "temp", "sun_time"].map(unit => ({ ...element("div"), dataset: { unit } }));
  const summary = element("select");
  const panel = {
    ...element("div"), hidden: true,
    querySelectorAll: selector => selector === "[data-unit]" ? rows : [],
    querySelector: selector => ({
      ".sliding-switch": rows[0].children[0], ".settings-close": close, select: summary,
    })[selector],
  };
  const container = {
    ...element("div"),
    querySelector: selector => selector === ".settings-trigger" ? trigger : panel,
    contains: target => target === trigger || target === panel || rows.some(row => row.children.includes(target)),
  };
  window.document = { ...element(), createElement: element, querySelector: () => container };
  return { window, container, trigger, panel, close, rows, summary };
}

function settings(localStorage) {
  const dom = settingsDom(localStorage);
  const { window, rows } = dom;
  const modes = load(window);
  const updates = [];
  const changes = [];
  bind(window, modes, kind => {
    changes.push(kind);
    updates.push({ ...modes });
  });
  const buttons = Object.fromEntries(rows.map(row => [row.dataset.unit, row.children[0]]));
  return { ...dom, buttons, modes, updates, changes };
}

test("the header restores each existing table preference and rejects unknown values", () => {
  const { buttons, summary, modes } = settings(mockStorage({
    closesnow_unit_mode_snow: "imperial",
    closesnow_unit_mode_rain: "bogus",
    closesnow_unit_mode_temp: "auto",
    closesnow_unit_mode_sun_time: "imperial",
    closesnow_unit_mode_compact_summary: "metric",
  }));
  assert.deepEqual(modes, {
    snow: "imperial", rain: "metric", temp: "metric", sun_time: "imperial", compact_summary: "metric",
  });
  assert.deepEqual(Object.values(buttons).map(button => button["aria-checked"]), ["true", "false", "false", "true"]);
  assert.equal(summary.value, "metric");
});

test("either half flips each switch once, including repeated presses on the active side", () => {
  const { buttons, updates, window } = settings();
  for (const [name, button] of Object.entries(buttons)) {
    assert.equal(button.tagName, "button");
    assert.equal(button.type, "button");
    assert.equal(button.role, "switch");
    assert.ok(button["aria-label"]);
    assert.equal(button.children.length, 2);
    const [left, right] = button.children;
    for (const target of [left, left, right, right, button, button]) {
      const count = updates.length;
      const wasRight = button["aria-checked"] === "true";
      button.emit("click", { target });
      assert.equal(updates.length, count + 1);
      assert.equal(button["aria-checked"], String(!wasRight));
      assert.equal(button.title, "Switch to " + (wasRight ? right : left).textContent);
      assert.equal(updates.at(-1)[name], wasRight ? "metric" : "imperial");
      assert.deepEqual(load(window), updates.at(-1));
    }
  }
});

test("the sliding switch updates before notifying the caller and respects disabled state", () => {
  const { window } = settings();
  const changes = [];
  const button = CloseSnowSlidingSwitch.create(window.document, {
    label: "Show chart", left: "Table", right: "Chart", checked: true,
    onChange: checked => changes.push([checked, button.getAttribute("aria-checked")]),
  });
  button.emit("click");
  button.emit("click");
  button.disabled = true;
  button.emit("click");
  assert.deepEqual(changes, [[false, "false"], [true, "true"]]);
  assert.equal(button["aria-checked"], "true");
});

test("the shared thumb slides like Day/Night and honors reduced motion", () => {
  const css = fs.readFileSync(path.join(__dirname, "../../assets/css/design_system.css"), "utf8");
  assert.match(css, /\.theme-toggle-thumb,\s*\.sliding-switch::before\s*{[^}]*transition: transform 180ms ease-out/);
  assert.match(css, /\.sliding-switch\[aria-checked="true"\]::before\s*{[^}]*transform: translateX\(100%\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*{[^{]*\.sliding-switch::before[^{]*{[^}]*transition: none/);
});

test("changes apply immediately and persist independently even for inactive views", () => {
  const { window, buttons, updates, changes, summary } = settings();
  assert.equal(summary.value, "auto");
  const changeSummary = value => {
    summary.value = value;
    summary.emit("change");
  };
  buttons.temp.emit("click");
  changeSummary("auto");
  changeSummary("unknown");
  assert.equal(updates.length, 1);
  changeSummary("imperial");
  buttons.sun_time.emit("click");
  changeSummary("auto");
  assert.deepEqual(load(window), {
    snow: "metric", rain: "metric", temp: "imperial", sun_time: "imperial", compact_summary: "auto",
  });
  assert.deepEqual(updates.at(-1), load(window));
  assert.deepEqual(changes, ["temp", "compact_summary", "sun_time", "compact_summary"]);
});

test("blocked storage still permits in-memory unit changes", () => {
  const blocked = () => { throw new Error("Storage disabled"); };
  const { buttons, modes, updates } = settings({ getItem: blocked, setItem: blocked });
  assert.equal(modes.snow, "metric");
  buttons.snow.emit("click");
  assert.equal(updates[0].snow, "imperial");
});

test("the gear focuses the first switch and dismisses on Escape, close, outside click or focus", () => {
  const { window, trigger, panel, close, container, buttons } = settings(mockStorage({ closesnow_unit_mode_snow: "imperial" }));
  const { document } = window;
  trigger.emit("click");
  assert.equal(panel.hidden, false);
  assert.equal(trigger["aria-expanded"], "true");
  assert.equal(document.activeElement, buttons.snow);
  document.emit("click", { target: buttons.snow });
  assert.equal(panel.hidden, false);
  container.emit("keydown", { key: "Escape" });
  assert.equal(panel.hidden, true);
  assert.equal(trigger["aria-expanded"], "false");
  assert.equal(document.activeElement, trigger);
  for (const button of [close, trigger]) {
    trigger.emit("click");
    button.emit("click");
    assert.equal(panel.hidden, true);
    assert.equal(document.activeElement, trigger);
  }
  for (const event of ["click", "focusin"]) {
    trigger.emit("click");
    document.activeElement = {};
    document.emit(event, { target: document.activeElement });
    assert.equal(panel.hidden, true);
    assert.notEqual(document.activeElement, trigger);
  }
});

test("the page controller never replaces or repositions the forecast on settings clicks", () => {
  const { window, rows, trigger, panel, summary } = settingsDom();
  const { document, localStorage } = window;
  const cell = { dataset: { metricValue: "25.400000" }, textContent: "25.4" };
  const heading = { textContent: "cm" };
  let renders = 0;
  let frames = 0;
  const root = {
    set innerHTML(_) { renders += 1; },
    querySelector: selector => selector === ".forecast-unit" ? heading : null,
    querySelectorAll: selector => selector === '[data-kind="snow"][data-metric-value]' ? [cell] : [],
    removeAttribute() {},
  };
  Object.assign(document, {
    getElementById: id => id === "page-content-root" ? root : null,
    querySelectorAll: () => [],
    body: { classList: { toggle() {} } },
  });
  Object.assign(window, {
    CLOSESNOW_INITIAL_PAYLOAD: { reports: [] },
    CloseSnowUnitSwitch: { bind, load },
    innerWidth: 1280, location: { search: "" }, addEventListener() {}, setInterval() {},
    requestAnimationFrame() { return ++frames; },
  });
  const context = vm.createContext({ window, document, localStorage, URLSearchParams });
  for (const name of ["weather_colors", "weather_page_formatters", "weather_filter_state", "weather_report_model",
    "weather_sections", "weather_table_layout", "weather_page"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../../assets/js/" + name + ".js"), "utf8"), context);
  }
  assert.equal(renders, 1);
  const initialFrames = frames;
  trigger.emit("click");
  const snow = rows[0].children[0];
  snow.emit("click");
  assert.deepEqual([cell.textContent, heading.textContent], ["10.0", "in"]);
  for (const row of rows) row.children[0].emit("click");
  summary.value = "imperial";
  summary.emit("change");
  assert.deepEqual([cell.textContent, heading.textContent], ["25.4", "cm"]);
  assert.equal(document.activeElement, snow);
  assert.equal(panel.hidden, false);
  assert.equal(renders, 1);
  assert.equal(frames, initialFrames);
});
