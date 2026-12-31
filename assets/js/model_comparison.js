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
    return daily.time.map((date, index) => {
      const read = key => {
        const value = daily[key]?.[index];
        return Number.isFinite(value) && value >= 0 ? value : null;
      };
      const ecmwf = read("snowfall_sum_ecmwf_ifs025");
      const gfs = read("snowfall_sum_gfs_global");
      const spread = ecmwf === null || gfs === null ? null : Math.abs(ecmwf - gfs);
      return [date, ecmwf, gfs, spread];
    });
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
        let daily;
        if (synthetic) {
          const days = window.CLOSESNOW_HOURLY_CONTEXT.dailySummary.daily.slice(0, 7);
          daily = { time: days.map(d => d.date), snowfall_sum_ecmwf_ifs025: days.map(d => d.snowfall_cm),
            snowfall_sum_gfs_global: days.map(d => d.snowfall_cm == null ? null : d.snowfall_cm * 0.8) };
        } else {
          const response = await fetch(query(payload), { signal: AbortSignal.timeout(15000) });
          if (!response.ok) throw Error("Model service unavailable.");
          daily = (await response.json()).daily;
        }
        for (const values of compare(daily)) {
          const row = tbody.insertRow();
          values.forEach((v, i) => { row.insertCell().textContent = i === 0 ? v : v === null ? "—" : v.toFixed(1); });
        }
        message.textContent = (synthetic ? "Synthetic comparison" : "Live daily estimates from Open-Meteo")
          + " · Snowfall in cm. Gap is the absolute difference between models.";
      } catch {
        message.textContent = "Forecasts unavailable. Check your connection and retry.";
      } finally {
        button.disabled = false;
      }
    };
  };
  if (typeof module === "object") module.exports = { query, compare };
  if (typeof window !== "undefined") window.CloseSnowModels = { connect };
}());
