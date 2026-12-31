// One native button owns both labels. CSS moves the thumb from aria-checked.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CloseSnowSlidingSwitch = api;
}(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  const create = (document, { label, left, right, checked = false, onChange }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sliding-switch";
    button.setAttribute("role", "switch");
    button.setAttribute("aria-label", label);
    for (const text of [left, right]) {
      const option = document.createElement("span");
      option.setAttribute("aria-hidden", "true");
      option.textContent = text;
      button.appendChild(option);
    }

    const sync = (active) => {
      button.setAttribute("aria-checked", String(active));
      button.title = `Switch to ${active ? left : right}`;
    };
    sync(checked);
    button.addEventListener("click", () => {
      if (button.disabled) return;
      const next = button.getAttribute("aria-checked") !== "true";
      sync(next);
      onChange(next);
    });
    return button;
  };

  return { create };
}));
