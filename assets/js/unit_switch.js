// Display preferences live outside the forecast panels, which are replaced on tab changes.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CloseSnowUnitSwitch = api;
}(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  const switches = {
    snow: { label: "Snowfall in inches", left: "cm", right: "in" },
    rain: { label: "Rainfall in inches", left: "mm", right: "in" },
    temp: { label: "Temperature in Fahrenheit", left: "°C", right: "°F" },
    sun_time: { label: "Sunrise and sunset in 12-hour time", left: "24h", right: "12h" },
  };
  const prefix = "closesnow_unit_mode_";
  const defaults = { snow: "metric", rain: "metric", temp: "metric", compact_summary: "auto", sun_time: "metric" };
  const valid = (kind, value) => Object.hasOwn(defaults, kind) && (
    value === "metric" || value === "imperial" || (kind === "compact_summary" && value === "auto")
  );

  const load = (window) => {
    const modes = { ...defaults };
    try {
      for (const kind of Object.keys(modes)) {
        const saved = window.localStorage.getItem(prefix + kind);
        if (valid(kind, saved)) modes[kind] = saved;
      }
    } catch (_) {
      // Storage can be blocked by the browser.
    }
    return modes;
  };

  const bind = (window, modes, onChange) => {
    const document = window.document;
    const container = document.querySelector(".unit-settings");
    const trigger = container.querySelector(".settings-trigger");
    const panel = container.querySelector(".settings-panel");
    const save = (name, value) => {
      if (!valid(name, value) || modes[name] === value) return;
      modes[name] = value;
      try {
        window.localStorage.setItem(prefix + name, value);
      } catch (_) {
        // The in-memory preference still applies.
      }
      onChange(name);
    };

    panel.querySelectorAll("[data-unit]").forEach((row) => {
      const name = row.dataset.unit;
      row.appendChild(window.CloseSnowSlidingSwitch.create(document, {
        ...switches[name],
        checked: modes[name] === "imperial",
        onChange: checked => save(name, checked ? "imperial" : "metric"),
      }));
    });
    const summary = panel.querySelector("select");
    summary.value = modes.compact_summary;
    summary.addEventListener("change", () => save("compact_summary", summary.value));

    const close = (restoreFocus = false) => {
      panel.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      if (restoreFocus) trigger.focus({ preventScroll: true });
    };
    trigger.addEventListener("click", () => {
      if (!panel.hidden) return close(true);
      panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      panel.querySelector(".sliding-switch").focus({ preventScroll: true });
    });
    panel.querySelector(".settings-close").addEventListener("click", () => close(true));
    container.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !panel.hidden) close(true);
    });
    const dismissOutside = (event) => {
      if (!panel.hidden && !container.contains(event.target)) close();
    };
    document.addEventListener("click", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
  };

  return { bind, load };
}));
