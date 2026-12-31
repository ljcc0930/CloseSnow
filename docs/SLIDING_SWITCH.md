# Two-option switch

Use one native button for both halves. Each click, tap, Space or Enter flips the state once, even on the selected half. The thumb follows the same 180 ms slide as the Day/Night control. A second press during the transition reverses it from its current position.

## Template

Load [design_system.css](../assets/css/design_system.css) and [sliding_switch.js](../assets/js/sliding_switch.js) before mounting the control. The forecast homepage already includes both.

```html
<div id="temperature-switch"></div>
```

```js
const control = window.CloseSnowSlidingSwitch.create(document, {
  label: "Temperature in Fahrenheit",
  left: "°C",
  right: "°F",
  checked: appState.unitModes.temp === "imperial",
  onChange(checked) {
    appState.unitModes.temp = checked ? "imperial" : "metric";
    sectionRenderer.updateUnits(pageContentRoot, "temp");
  },
});
document.getElementById("temperature-switch").appendChild(control);
```

- Give the switch a stable accessible name describing the right-hand state. The button exposes `aria-checked` and updates it before calling `onChange`.
- Mount the button once outside the region that gets redrawn. Keep storage and rendering in the caller, as in [unit_switch.js](../assets/js/unit_switch.js).
- Let the shared CSS animate the thumb. It uses the Day/Night palette and disables motion when the user requests reduced motion.
- On the forecast page, use `sectionRenderer.updateUnits` to update existing readings. Only visible text that changes fades and slides into place over 180 ms. Keep the forecast and its scroll containers mounted.

## Check the interaction

Press the same half twice, then try the other half twice. Verify that the thumb reverses smoothly on a rapid second press. Tab to the button and try Space and Enter. Check both themes and the reduced motion setting.
