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
      const count = selected().length;
      list.querySelectorAll("input").forEach(input => { input.disabled = count >= 4 && !input.checked; });
      compare.disabled = count < 2 || count > 4;
      notice.textContent = options.length < 2 ? "Favorite at least two resorts to start." : "Compare the next 72 hourly readings in each resort’s local time.";
      output.replaceChildren();
    };
    const draw = () => {
      const resorts = selected();
      if (resorts.length < 2 || !resorts.every(r => results.has(r.resort_id))) return;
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
      const responses = await Promise.allSettled(resorts.map(async r => {
        if (results.get(r.resort_id)) return results.get(r.resort_id);
        const response = await fetch(endpoint(url, r.resort_id), { signal });
        if (!response.ok) throw Error("Unavailable");
        const payload = await response.json();
        if (!payload.hourly?.time?.length || payload.resort_id !== r.resort_id) throw Error("Missing hours");
        localClock(payload.timezone || "UTC");
        return payload;
      }));
      if (signal.aborted) return;
      comparedAt = Date.now();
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
