(function () {
  "use strict";
  const query = ({ input_latitude, input_longitude }) => {
    if (![input_latitude, input_longitude].every(Number.isFinite)) throw Error("Resort coordinates unavailable.");
    return "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
      latitude: input_latitude, longitude: input_longitude, models: "ecmwf_ifs025,gfs_global",
      timezone: "auto", daily: "snowfall_sum", forecast_days: 7,
    });
  };
  const compare = daily => {
    if (!Array.isArray(daily?.time) || !daily.time.length) throw Error("No model forecasts available.");
    const samples = new Map();
    daily.time.forEach((date, index) => {
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)
        || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
        || (index > 0 && daily.time[index - 1] >= date)) throw Error("Invalid forecast date");
      const read = key => {
        if (!Array.isArray(daily[key])) return null;
        const value = daily[key][index];
        return Number.isFinite(value) && value >= 0 ? value : null;
      };
      const ecmwf = read("snowfall_sum_ecmwf_ifs025");
      const gfs = read("snowfall_sum_gfs_global");
      const spread = ecmwf === null || gfs === null ? null : Math.abs(ecmwf - gfs);
      samples.set(date, [date, ecmwf, gfs, spread]);
    });
    // Keep calendar slots fixed. A later sample cannot stand in for a missing day.
    const start = Date.parse(daily.time[0]);
    const end = Date.parse(daily.time[daily.time.length - 1]);
    const rows = [];
    for (let day = start; day <= end && rows.length < 7; day += 86400000) {
      const date = new Date(day).toISOString().slice(0, 10);
      rows.push(samples.get(date) ?? [date, null, null, null]);
    }
    if (!rows.some(([, a, b]) => a !== null || b !== null)) throw Error("No snowfall readings");
    return rows;
  };
  const availability = rows => {
    const missing = ["ECMWF IFS", "GFS"].filter((_, i) => rows.every(row => row[i + 1] === null));
    if (missing.length) return `${missing[0]} unavailable. Only one model returned data.`;
    if (rows.length < 7 || rows.some(row => row[3] === null)) return "Partial comparison. Some daily readings are missing.";
    return "Gap is the absolute difference between models.";
  };
  const loadModels = async (payload, request = fetch) => {
    const response = await request(query(payload), { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error("Model service unavailable.");
    const result = await response.json();
    if (result.error) throw Error("Forecast request rejected.");
    return compare(result.daily);
  };
  const connect = payload => {
    const panel = document.getElementById("model-comparison");
    if (!panel?.querySelector("button") || panel.dataset.ready) return;
    panel.dataset.ready = "1";
    panel.hidden = false;
    const button = panel.querySelector("button");
    const message = panel.querySelector("p");
    const tbody = panel.querySelector("tbody");
    const synthetic = payload.model === "synthetic-theme-qa";
    button.onclick = async () => {
      button.disabled = true;
      message.textContent = "Comparing model forecasts…";
      tbody.replaceChildren();
      try {
        let rows;
        if (synthetic) {
          const days = window.CLOSESNOW_HOURLY_CONTEXT.dailySummary.daily.slice(0, 7);
          rows = compare({ time: days.map(d => d.date), snowfall_sum_ecmwf_ifs025: days.map(d => d.snowfall_cm),
            snowfall_sum_gfs_global: days.map(d => d.snowfall_cm == null ? null : d.snowfall_cm * 0.8) });
        } else {
          rows = await loadModels(payload);
        }
        for (const values of rows) {
          const row = tbody.insertRow();
          values.forEach((v, i) => { row.insertCell().textContent = i === 0 ? v : v === null ? "—" : v.toFixed(1); });
        }
        message.textContent = (synthetic ? "Synthetic comparison" : "Live daily estimates from Open-Meteo")
          + " · Snowfall in cm. " + availability(rows);
      } catch {
        message.textContent = "No usable model forecasts. Try again later.";
      } finally {
        button.disabled = false;
      }
    };
  };
  if (typeof module === "object") module.exports = { query, compare, availability, loadModels };
  if (typeof window !== "undefined") window.CloseSnowModels = { connect };
}());
