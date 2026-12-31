const test = require("node:test");
const assert = require("node:assert/strict");
const { bind, load } = require("../../assets/js/unit_switch.js");

const mockStorage = (saved = {}) => ({
  getItem: key => saved[key] ?? null,
  setItem: (key, value) => { saved[key] = value; },
});

function settings(localStorage = mockStorage()) {
  const window = { localStorage };
  function element() {
    const listeners = {};
    return {
      addEventListener(name, listener) { listeners[name] = listener; },
      emit(name, event = {}) { listeners[name](event); },
      setAttribute(name, value) { this[name] = value; },
      focus() { window.document.activeElement = this; },
    };
  }
  const trigger = element();
  const close = element();
  const inputs = ["snow", "rain", "temp", "sun_time"].flatMap(name =>
    ["metric", "imperial"].map(value => ({ ...element(), name, value, type: "radio" })));
  const summary = { name: "compact_summary", type: "select-one" };
  const panel = {
    ...element(), hidden: true,
    querySelectorAll: () => [...inputs, summary],
    querySelector: selector => selector === "input:checked" ? inputs.find(input => input.checked) : close,
  };
  const container = {
    ...element(),
    querySelector: selector => selector === ".settings-trigger" ? trigger : panel,
    contains: target => target === trigger || target === panel || inputs.includes(target),
  };
  const document = window.document = { ...element(), querySelector: () => container };
  const modes = load(window);
  const updates = [];
  bind(window, modes, () => updates.push({ ...modes }));
  return { window, container, trigger, panel, close, inputs, summary, modes, updates };
}

test("the header restores each existing table preference and rejects unknown values", () => {
  const { inputs, summary, modes } = settings(mockStorage({
    closesnow_unit_mode_snow: "imperial",
    closesnow_unit_mode_rain: "bogus",
    closesnow_unit_mode_temp: "auto",
    closesnow_unit_mode_sun_time: "imperial",
    closesnow_unit_mode_compact_summary: "metric",
  }));
  assert.deepEqual(modes, {
    snow: "imperial", rain: "metric", temp: "metric", sun_time: "imperial", compact_summary: "metric",
  });
  assert.deepEqual(inputs.filter(input => input.checked).map(input => input.value),
    ["imperial", "metric", "metric", "imperial"]);
  assert.equal(summary.value, "metric");
});

test("changes apply immediately and persist independently even for inactive views", () => {
  const { window, panel, updates, summary } = settings();
  assert.equal(summary.value, "auto");
  const change = (name, value) => panel.emit("change", { target: { name, value } });
  change("temp", "imperial");
  change("temp", "imperial");
  change("snow", "auto");
  change("unknown", "imperial");
  assert.equal(updates.length, 1);
  change("compact_summary", "imperial");
  change("sun_time", "imperial");
  change("compact_summary", "auto");
  assert.deepEqual(load(window), {
    snow: "metric", rain: "metric", temp: "imperial", sun_time: "imperial", compact_summary: "auto",
  });
  assert.deepEqual(updates.at(-1), load(window));
});

test("blocked storage still permits in-memory unit changes", () => {
  const blocked = () => { throw new Error("Storage disabled"); };
  const { panel, modes, updates } = settings({ getItem: blocked, setItem: blocked });
  assert.equal(modes.snow, "metric");
  panel.emit("change", { target: { name: "snow", value: "imperial" } });
  assert.equal(updates[0].snow, "imperial");
});

test("the gear focuses the checked option and dismisses on Escape, close, outside click or focus", () => {
  const { window, trigger, panel, close, container, inputs } = settings(mockStorage({ closesnow_unit_mode_snow: "imperial" }));
  const { document } = window;
  trigger.emit("click");
  assert.equal(panel.hidden, false);
  assert.equal(trigger["aria-expanded"], "true");
  assert.equal(document.activeElement, inputs[1]);
  document.emit("click", { target: inputs[1] });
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
