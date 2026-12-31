(function () {
  "use strict";
  const meters = feet => Math.round(feet * 0.3048);
  const requestedMeters = heights => {
    const values = heights.map(meters);
    if (values.length !== 3 || !values.every(Number.isFinite)
      || values[0] >= values[1] || values[1] >= values[2]) {
      throw Error("Choose a wider elevation range so all three heights differ in whole meters.");
    }
    return values;
  };
  const bands = (base, summit) => {
    if (![base, summit].every(Number.isFinite) || base < 0 || summit > 30000 || summit <= base) {
      throw Error("Enter a summit above the base.");
    }
    const heights = [base, Math.round((base + summit) / 2), summit];
    requestedMeters(heights);
    return heights;
  };
  const query = (point, heights) => {
    if (![point.input_latitude, point.input_longitude].every(Number.isFinite)) throw Error("Missing location");
    return "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
      latitude: heights.map(() => point.input_latitude).join(","),
      longitude: heights.map(() => point.input_longitude).join(","),
      elevation: requestedMeters(heights).join(","),
      models: "ecmwf_ifs025", timezone: "auto", forecast_days: 5,
      daily: "temperature_2m_min,temperature_2m_max,snowfall_sum",
    });
  };
  const rows = (data, heights) => {
    if (!Array.isArray(data) || data.length !== 3) throw Error("Missing bands");
    // All three coordinates are identical. Match each series to the requested
    // elevation or provider location ID, and reject conflicting identifiers.
    const expected = requestedMeters(heights);
    const ordered = [];
    for (const result of data) {
      const id = result?.location_id;
      const elevation = result?.elevation;
      const index = id ?? expected.indexOf(elevation);
      if (!Number.isInteger(index) || index < 0 || index >= expected.length || ordered[index]
        || (elevation != null && elevation !== expected[index])) throw Error("Ambiguous forecast elevation");
      ordered[index] = result;
    }
    const dates = ordered[0].daily?.time;
    if (!Array.isArray(dates) || !dates.length || dates.length > 5 || dates.some((date, i) =>
      typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
      || (i > 0 && Date.parse(date) - Date.parse(dates[i - 1]) !== 86400000))) throw Error("Invalid dates");

    const readings = ordered.map((result, index) => {
      const daily = result?.daily;
      if (result?.error || !Array.isArray(daily?.time) || daily.time.length !== dates.length
        || dates.some((date, j) => date !== daily.time[j])) throw Error("Misaligned forecast dates");
      const label = ["Base", "Middle", "Summit"][index] + " · " + heights[index] + " ft";
      const values = dates.map((date, j) => {
        const read = key => {
          const v = daily[key]?.[j];
          return Array.isArray(daily[key]) && Number.isFinite(v) ? v : null;
        };
        const low = read("temperature_2m_min");
        const high = read("temperature_2m_max");
        const snow = read("snowfall_sum");
        if (low !== null && high !== null && low > high) throw Error("Invalid temperature range");
        return [date, label, low, high, snow < 0 ? null : snow];
      });
      if (!values.some(row => row.slice(2).some(Number.isFinite))) throw Error("No readings at this elevation");
      return values;
    });
    return dates.flatMap((_, j) => readings.map(band => band[j]));
  };
  const loadBands = async (point, heights, request = fetch) => {
    const response = await request(query(point, heights), { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error("Elevation forecast unavailable");
    return rows(await response.json(), heights);
  };
  const connect = payload => {
    const panel = document.getElementById("elevation-bands");
    const form = panel?.querySelector("form");
    if (!form || panel.dataset.ready) return;
    panel.dataset.ready = "1";
    panel.hidden = false;
    const synthetic = payload.model === "synthetic-theme-qa";
    const preset = synthetic ? { base_ft: 7000, summit_ft: 10000 } : window.CLOSESNOW_HOURLY_CONTEXT?.elevationPreset;
    const { base, summit } = form.elements;
    if (preset) {
      base.value = preset.base_ft;
      summit.value = preset.summit_ft;
      if (preset.source) {
        const source = panel.querySelector("a");
        source.href = preset.source;
        source.hidden = false;
        if (preset.area) source.textContent = `Reference elevations · ${preset.area}`;
      }
    }
    const message = panel.querySelector("[role=status]");
    const tbody = panel.querySelector("tbody");
    form.oninput = () => {
      tbody.replaceChildren();
      message.textContent = "Compare heights to refresh the forecast.";
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const fields = form.querySelector("fieldset");
      tbody.replaceChildren();
      let heights;
      try {
        heights = bands(base.valueAsNumber, summit.valueAsNumber);
      } catch (error) {
        message.textContent = error.message;
        return;
      }
      fields.disabled = true;
      message.textContent = "Loading forecasts…";
      try {
        let readings;
        if (synthetic) {
          const days = window.CLOSESNOW_HOURLY_CONTEXT.dailySummary.daily.slice(0, 5);
          const results = heights.map((_, i) => {
            const temperature = key => days.map(d => d[key] == null ? null : d[key] - 3 * i);
            return { location_id: i, daily: { time: days.map(d => d.date), temperature_2m_min: temperature("temperature_min_c"),
              temperature_2m_max: temperature("temperature_max_c"), snowfall_sum: days.map(d => d.snowfall_cm) } };
          });
          readings = rows(results, heights);
        } else {
          readings = await loadBands(payload, heights);
        }
        for (const values of readings) {
          const row = tbody.insertRow();
          values.forEach((v, i) => { row.insertCell().textContent = i < 2 ? v : Number.isFinite(v) ? v.toFixed(1) : "—"; });
        }
        message.textContent = synthetic ? "Illustrative elevations and forecasts" : "Open-Meteo · ECMWF IFS · resort local dates";
        if (readings.length < 15 || readings.some(row => row.includes(null))) {
          message.textContent += " · Partial forecast. Missing readings shown as —.";
        }
      } catch {
        message.textContent = "Unable to load all three elevations. Check your connection and retry.";
      } finally {
        fields.disabled = false;
      }
    };
  };
  if (typeof module === "object") module.exports = { bands, rows, query, loadBands };
  if (typeof window !== "undefined") window.CloseSnowElevation = { connect };
}());
