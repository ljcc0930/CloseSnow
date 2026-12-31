(function () {
  "use strict";
  const endpoint = (dataUrl, id) => {
    const url = new URL(dataUrl);
    if (url.pathname.endsWith("/api/data")) {
      url.pathname = url.pathname.replace(/data$/, "resort-hourly");
      url.search = new URLSearchParams({ resort_id: id, hours: "120" });
      return url.toString();
    }
    return new URL("resort/" + encodeURIComponent(id) + "/hourly.json", url).toString();
  };
  const HOUR = 3600000;
  const localClock = zone => {
    const format = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    return instant => {
      const p = Object.fromEntries(format.formatToParts(instant).map(part => [part.type, part.value]));
      return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
    };
  };
  const metrics = ["snowfall", "rain", "wind_speed_10m", "visibility", "precipitation_probability"];
  const loadFavorite = async (url, id, signal) => {
    const response = await fetch(endpoint(url, id), {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    if (!response.ok) throw Error("Unavailable");
    const payload = await response.json();
    const times = payload?.hourly?.time;
    if (payload?.error || payload?.resort_id !== id || !Array.isArray(times) || !times.length
      || (payload.hours != null && payload.hours !== times.length)) throw Error("Invalid hourly forecast");
    const offset = payload.utc_offset_seconds;
    if (offset != null && (!Number.isInteger(offset) || Math.abs(offset) > 86400)) throw Error("Invalid offset");
    localClock(payload.timezone || "UTC");
    for (const [i, stamp] of times.entries()) {
      if (typeof stamp !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:00$/.test(stamp)
        || !Number.isFinite(Date.parse(stamp + "Z")) || new Date(stamp + "Z").toISOString().slice(0, 16) !== stamp
        || (i > 0 && stamp <= times[i - 1])) throw Error("Invalid hourly time");
    }
    for (const key of metrics) {
      const values = payload.hourly[key];
      if (!Array.isArray(values) || values.length !== times.length
        || values.some(v => v !== null && !Number.isFinite(v))) throw Error("Invalid hourly readings");
    }
    return payload;
  };
  const align = (payloads, key, now = Date.now()) => {
    const series = payloads.map(payload => {
      if (!payload?.hourly?.time?.length) return () => null;
      const { hourly, timezone, utc_offset_seconds: offset } = payload;
      const readings = new Map(hourly.time.map((time, i) => [time, hourly[key]?.[i]]));
      const local = localClock(timezone || "UTC");
      const sampleClock = Number.isFinite(offset)
        ? instant => new Date(instant + offset * 1000).toISOString().slice(0, 16)
        : local;
      // The provider labels samples with a fixed offset. Display civil time
      // separately so changing the clocks does not duplicate or skip samples.
      const first = now + HOUR - Number(sampleClock(now).slice(-2)) * 60000 - (now % 60000);
      return index => {
        const instant = first + index * HOUR;
        const preview = payload.model === "synthetic-theme-qa" ? hourly.time[index] : null;
        const value = readings.get(preview || sampleClock(instant));
        return { time: preview || local(instant), value: Number.isFinite(value) ? value : null };
      };
    });
    return Array.from({ length: 72 }, (_, i) => series.map(read => read(i)));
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
    // Server-side filters can temporarily hide saved resorts from /api/data.
    if (new URL(url).pathname.endsWith("/api/data")) {
      const present = new Set(options.map(r => r.resort_id));
      for (const id of favorites) {
        if (!present.has(id)) options.push({ resort_id: id, query: id });
      }
    }
    let comparedAt;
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
      comparedAt = null;
      const count = selected().length;
      list.querySelectorAll("input").forEach(input => { input.disabled = count >= 4 && !input.checked; });
      compare.disabled = count < 2 || count > 4;
      notice.textContent = options.length < 2 ? "Favorite at least two resorts to start." : "Compare the next 72 hourly readings in each resort’s local time.";
      output.replaceChildren();
    };
    const draw = () => {
      const resorts = selected();
      if (resorts.length < 2 || comparedAt == null) return;
      const payloads = resorts.map(r => results.get(r.resort_id));
      const key = metric.value;
      const unit = { snowfall: modes.snow === "imperial" ? "in" : "cm", rain: modes.rain === "imperial" ? "in" : "mm",
        wind_speed_10m: "km/h", visibility: "m", precipitation_probability: "%" }[key];
      const { escapeHtml, formatMeasure } = window.CloseSnowWeatherPageFormatters;
      const rows = align(payloads, key, comparedAt);
      const values = rows.flat().map(point => point?.value).filter(Number.isFinite);
      const max = Math.max(0, ...values);
      if (payloads.every(Boolean)) {
        notice.textContent = values.length === 0 ? "No upcoming readings available for this metric."
          : "Next 72 hourly readings · Resort local times · Missing readings shown as —";
      }
      const cell = point => {
        if (!point) return "<td>—</td>";
        const stamp = `<small>${escapeHtml(point.time.slice(5).replace("T", " "))}</small>`;
        const v = point.value;
        if (v === null) return `<td>${stamp}—</td>`;
        const kind = key === "snowfall" ? "snow" : key === "rain" ? "rain" : null;
        const amount = kind ? formatMeasure(v, kind, modes[kind], { compact: true }) : v;
        return `<td style="--bar:${max ? 100 * v / max : 0}%">${stamp}${escapeHtml(String(amount))}</td>`;
      };
      const headings = resorts.map((r, i) => `<th scope="col">${escapeHtml(payloads[i]?.display_name || r.display_name || r.query)}</th>`);
      output.innerHTML = `<table><thead><tr><th>Hour (${unit})</th>${headings.join("")}</tr></thead>
        <tbody>${rows.map((row, i) => `<tr><th scope="row">${i + 1}</th>${row.map(cell).join("")}</tr>`).join("")}</tbody></table>`;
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
      comparedAt = Date.now();
      // Each resort has its own deadline. Render successes while slower resorts are pending.
      const responses = await Promise.allSettled(resorts.map(async ({ resort_id: id }) => {
        if (results.has(id)) return;
        const payload = await loadFavorite(url, id, signal);
        if (signal.aborted) return;
        results.set(id, payload);
        draw();
      }));
      if (signal.aborted) return;
      if (responses.some(r => r.status === "rejected")) {
        notice.textContent = "Some forecasts are unavailable. Compare again to retry.";
      }
      compare.disabled = false;
      draw();
    };
    reset();
    dialog.showModal();
  };
  if (typeof module === "object") module.exports = { align, endpoint };
  if (typeof window !== "undefined") window.CloseSnowFavoriteComparison = { open };
}());
