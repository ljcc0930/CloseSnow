(function () {
  "use strict";
  // Published base and summit elevations in feet. The midpoint is calculated.
  const presets = {
    "snowbird-ut": [7760, 11000, "https://www.onthesnow.com/utah/snowbird/ski-resort"],
    "brighton-ut": [8755, 10500, "https://www.brightonresort.com/about"],
    "solitude-mountain-resort-ut": [7994, 10488, "https://www.solitudemountain.com/mountain-and-village/mountain-information/solitude-by-the-numbers"],
    "mammoth-mountain-ca": [7953, 11053, "https://www.mammothmountain.com/-/media/project/mammoth/library/pdfs/Fact-Sheets/26-27_Marketing_MMSA_Fact-Sheets_85x11"],
    "palisades-tahoe-ca": [6200, 9050, "https://www.palisadestahoe.com/footer/mountain-statistics"],
  };
  const bands = (base, summit) => {
    if (![base, summit].every(Number.isFinite) || base < 0 || summit > 30000 || summit <= base) {
      throw Error("Enter a summit above the base.");
    }
    return [base, Math.round((base + summit) / 2), summit];
  };
  const query = (point, heights) => {
    if (![point.input_latitude, point.input_longitude].every(Number.isFinite)) throw Error("Missing location");
    return "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
      latitude: heights.map(() => point.input_latitude).join(","),
      longitude: heights.map(() => point.input_longitude).join(","),
      elevation: heights.map(ft => Math.round(ft * 0.3048)).join(","),
      models: "ecmwf_ifs025", timezone: "auto", forecast_days: 5,
      daily: "temperature_2m_min,temperature_2m_max,snowfall_sum",
    });
  };
  const rows = (data, heights) => {
    if (!Array.isArray(data) || data.length !== 3 || data.some(r => !r.daily?.time?.length)) throw Error("Missing bands");
    return data.flatMap(({ daily }, i) => daily.time.map((date, j) => [
      date, ["Base", "Middle", "Summit"][i] + " · " + heights[i] + " ft",
      daily.temperature_2m_min?.[j], daily.temperature_2m_max?.[j], daily.snowfall_sum?.[j],
    ])).sort((a, b) => a[0].localeCompare(b[0]));
  };
  const connect = payload => {
    const panel = document.getElementById("elevation-bands");
    const form = panel?.querySelector("form");
    if (!form || panel.dataset.ready) return;
    panel.dataset.ready = "1";
    panel.hidden = false;
    const synthetic = payload.model === "synthetic-theme-qa";
    const preset = synthetic ? [7000, 10000] : presets[payload.resort_id];
    const { base, summit } = form.elements;
    if (preset) {
      [base.value, summit.value] = preset;
      const source = panel.querySelector("a");
      if (preset[2]) { source.href = preset[2]; source.hidden = false; }
    }
    const message = panel.querySelector("[role=status]");
    const tbody = panel.querySelector("tbody");
    form.onsubmit = async event => {
      event.preventDefault();
      const fields = form.querySelector("fieldset");
      tbody.replaceChildren();
      if (base.valueAsNumber >= summit.valueAsNumber) {
        message.textContent = "Summit must be above base.";
        return;
      }
      fields.disabled = true;
      message.textContent = "Loading forecasts…";
      try {
        const heights = bands(base.valueAsNumber, summit.valueAsNumber);
        let results;
        if (synthetic) {
          const days = window.CLOSESNOW_HOURLY_CONTEXT.dailySummary.daily.slice(0, 5);
          results = heights.map((_, i) => {
            const temperature = key => days.map(d => d[key] == null ? null : d[key] - 3 * i);
            return { daily: { time: days.map(d => d.date), temperature_2m_min: temperature("temperature_min_c"),
              temperature_2m_max: temperature("temperature_max_c"), snowfall_sum: days.map(d => d.snowfall_cm) } };
          });
        } else {
          const response = await fetch(query(payload, heights), { signal: AbortSignal.timeout(15000) });
          if (!response.ok) throw Error("Elevation forecast unavailable");
          results = await response.json();
        }
        for (const values of rows(results, heights)) {
          const row = tbody.insertRow();
          values.forEach((v, i) => { row.insertCell().textContent = i < 2 ? v : Number.isFinite(v) ? v.toFixed(1) : "—"; });
        }
        message.textContent = synthetic ? "Illustrative elevations and forecasts" : "Open-Meteo · ECMWF IFS · resort local dates";
      } catch {
        message.textContent = "Unable to load all three elevations. Check your connection and retry.";
      } finally {
        fields.disabled = false;
      }
    };
  };
  if (typeof module === "object") module.exports = { bands, rows, query, presets };
  if (typeof window !== "undefined") window.CloseSnowElevation = { connect };
}());
