(function () {
  "use strict";
  const endpoint = (dataUrl, id) => {
    const url = new URL(dataUrl);
    if (url.pathname.endsWith("/api/data")) {
      url.pathname = url.pathname.replace(/data$/, "resort-hourly");
      url.search = new URLSearchParams({ resort_id: id, hours: "72" });
      return url.toString();
    }
    return new URL("resort/" + encodeURIComponent(id) + "/hourly.json", url).toString();
  };
  const align = (payloads, key) => {
    const series = payloads.map(payload => {
      const hourly = payload?.hourly;
      return new Map((hourly?.time || []).slice(0, 72).map((time, index) => {
        const value = hourly[key]?.[index];
        return [time, Number.isFinite(value) ? value : null];
      }));
    });
    const times = [...new Set(series.flatMap(map => [...map.keys()]))].sort();
    return times.map(time => [time, ...series.map(map => map.get(time) ?? null)]);
  };
  let controller;
  const open = (reports, favorites, url, modes) => {
    const dialog = document.getElementById("favorite-comparison");
    const list = dialog.querySelector("fieldset");
    const output = dialog.querySelector("div");
    const notice = dialog.querySelector("p");
    const compare = dialog.querySelector("[data-compare]");
    const metric = dialog.querySelector("select");
    const results = new Map();
    const options = reports.filter(report => favorites.has(report.resort_id));
    const selected = () => {
      const inputs = list.querySelectorAll("input");
      return options.filter((_, i) => inputs[i].checked);
    };
    list.replaceChildren();
    output.replaceChildren();
    const legend = document.createElement("legend");
    legend.textContent = "Select 2–4 favorites";
    list.append(legend);
    options.forEach((report, index) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = index < 2;
      label.append(input, report.display_name || report.query);
      list.append(label);
    });
    const reset = () => {
      controller?.abort();
      const count = selected().length;
      list.querySelectorAll("input").forEach(input => { input.disabled = count >= 4 && !input.checked; });
      compare.disabled = count < 2 || count > 4;
      notice.textContent = options.length < 2 ? "Favorite at least two resorts to start." : "Compare 72 hours by resort local clock.";
      output.replaceChildren();
    };
    const draw = () => {
      const resorts = selected();
      if (!resorts.every(r => results.has(r.resort_id))) return;
      const payloads = resorts.map(r => results.get(r.resort_id));
      const key = metric.value;
      const unit = { snowfall: modes.snow === "imperial" ? "in" : "cm", rain: modes.rain === "imperial" ? "in" : "mm",
        wind_speed_10m: "km/h", visibility: "m", precipitation_probability: "%" }[key];
      const { escapeHtml, formatMeasure } = window.CloseSnowWeatherPageFormatters;
      const rows = align(payloads, key);
      const max = Math.max(0, ...rows.flatMap(row => row.slice(1)).filter(Number.isFinite));
      const cell = v => {
        if (v === null) return "<td>—</td>";
        const kind = key === "snowfall" ? "snow" : key === "rain" ? "rain" : null;
        const amount = kind ? formatMeasure(v, kind, modes[kind], { compact: true }) : v;
        return `<td style="--bar:${max ? 100 * v / max : 0}%">${escapeHtml(String(amount))}</td>`;
      };
      const headings = resorts.map(r => `<th scope="col">${escapeHtml(r.display_name || r.query)}</th>`);
      output.innerHTML = `<table><thead><tr><th>Local (${unit})</th>${headings.join("")}</tr></thead>
        <tbody>${rows.map(([time, ...values]) => `<tr><th scope="row">${escapeHtml(time.slice(5).replace("T", " "))}</th>${values.map(cell).join("")}</tr>`).join("")}</tbody></table>`;
    };
    list.onchange = reset;
    metric.onchange = draw;
    dialog.onclose = () => controller?.abort();
    compare.onclick = async () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      compare.disabled = true;
      notice.textContent = "Loading hourly forecasts…";
      const resorts = selected();
      const responses = await Promise.allSettled(resorts.map(async r => {
        if (results.get(r.resort_id)) return results.get(r.resort_id);
        const response = await fetch(endpoint(url, r.resort_id), { signal });
        if (!response.ok) throw Error("Unavailable");
        const payload = await response.json();
        if (!payload.hourly?.time?.length || payload.resort_id !== r.resort_id) throw Error("Missing hours");
        return payload;
      }));
      if (signal.aborted) return;
      responses.forEach((response, i) => results.set(resorts[i].resort_id, response.value || null));
      notice.textContent = responses.some(r => r.status === "rejected")
        ? "Some forecasts are unavailable. Compare again to retry." : "72 hours · Resort local times · Bars share a scale.";
      compare.disabled = false;
      draw();
    };
    reset();
    dialog.showModal();
  };
  if (typeof module === "object") module.exports = { align, endpoint };
  if (typeof window !== "undefined") window.CloseSnowFavoriteComparison = { open };
}());
