// Report selection stays independent of the DOM, storage, and page state.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.CloseSnowWeatherReportModel = api;
}(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  const expandHomePayload = payload => {
    const fields = payload?.home_day_fields;
    if (!Array.isArray(fields)) return payload;
    const expand = values => Object.fromEntries(fields.map((field, index) => [field, values[index]]));
    const reports = payload.reports.map(report => ({
      ...report,
      daily: report.daily.map(expand),
      past_14d_daily: report.past_14d_daily?.map(expand),
    }));
    const { home_day_fields, ...rest } = payload;
    return { ...rest, reports };
  };

  const normalize = (value) => String(value || "").trim().toLowerCase();
  const asNumber = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };
  const displayName = (report) => String(report?.display_name || report?.query || "").trim();
  const dailyAt = (report, index) => {
    const day = Array.isArray(report?.daily) ? report.daily[index] : null;
    return day && typeof day === "object" ? day : {};
  };
  const timelineOffsets = Array.from({ length: 22 }, (_, index) => index - 7);
  // Advance civil dates in UTC so DST never skips or duplicates a column.
  const timelineDay = (today, offset) => {
    const day = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + offset));
    return { date: day.toISOString().slice(0, 10), offset };
  };
  const indexDays = (days, byDate = new Map()) => {
    if (Array.isArray(days)) {
      for (const day of days) {
        if (day?.date) byDate.set(day.date, day);
      }
    }
    return byDate;
  };
  const daysByDate = report => indexDays(report.daily, indexDays(report.past_14d_daily));

  const forecastTableTimeline = (reports, forecastCount, today) => {
    const pastDates = new Set();
    const forecastDates = new Set();
    const collectDates = (byDate, dates) => {
      for (const date of byDate.keys()) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))) dates.add(date);
      }
    };
    const indexed = reports.map(report => {
      const daily = Array.isArray(report.daily) ? report.daily.slice(0, forecastCount) : [];
      const past = indexDays(report.past_14d_daily);
      const forecast = indexDays(daily);
      collectDates(past, pastDates);
      collectDates(forecast, forecastDates);
      return { report, past, forecast, daily };
    });
    const forecast = [...forecastDates].sort();
    const past = [...pastDates].filter(date => date < (forecast[0] || today)).sort();
    // Cached reports keep their original two-week window, including history-only reports.
    const cutoff = new Date(forecast[0] || past.at(-1) || today);
    cutoff.setUTCDate(cutoff.getUTCDate() - (forecast.length ? 14 : 13));
    const earliest = cutoff.toISOString().slice(0, 10);
    const history = past.filter(date => date >= earliest);
    if (!forecast.length && (!history.length || indexed.some(row => row.daily.length))) {
      forecast.push(...Array(forecastCount).fill(null));
    }
    const rows = indexed.map(row => ({
      report: row.report,
      // Legacy forecasts without dates remain indexed from the first forecast column.
      days: history.map(date => row.past.get(date) || {}).concat(
        forecast.map((date, index) => (row.forecast.size ? row.forecast.get(date) : row.daily[index]) || {}),
      ),
    }));
    return { history, forecast, rows };
  };
  const precipitationTimeline = (reports, options, today = new Date()) => {
    const dates = timelineOffsets.map(offset => {
      return timelineDay(today, offset);
    });
    let maximum = 0;
    let maximumDaily = 0;
    let hasBlockData = false;
    const rows = reports.map((report) => {
      const byDate = daysByDate(report);
      const days = dates.map(({ date }) => {
        const day = byDate.get(date);
        const source = day?.[options.blockField];
        const rawTotal = day && asNumber(options.daily(day));
        const total = rawTotal != null && rawTotal >= 0 ? rawTotal : null;
        if (total !== null) maximumDaily = Math.max(maximumDaily, total);
        const amounts = [0, 1, 2].map(index => {
          const value = Array.isArray(source) ? source[index] : null;
          if (!Number.isFinite(value) || value < 0) return null;
          hasBlockData = true;
          maximum = Math.max(maximum, value);
          return value;
        });
        const mean = amounts.includes(null) ? null : (amounts[0] + amounts[1] + amounts[2]) / 3;
        return { total, amounts, mean };
      });
      return { report, days };
    });
    return { dates, rows, maximum, maximumDaily, hasBlockData };
  };
  const temperatureTimeline = (reports, today = new Date()) => {
    const dates = timelineOffsets.map(offset => timelineDay(today, offset));
    let minimum = 0;
    let maximum = 0;
    const rows = reports.map(report => {
      const byDate = daysByDate(report);
      const days = dates.map(({ date }) => {
        const day = byDate.get(date);
        const low = asNumber(day?.temperature_min_c);
        const high = asNumber(day?.temperature_max_c);
        if (low !== null && high !== null && low > high) return { low: null, high: null };
        for (const value of [low, high]) {
          if (value !== null) {
            minimum = Math.min(minimum, value);
            maximum = Math.max(maximum, value);
          }
        }
        return { low, high };
      });
      return { report, days };
    });
    // Keep an all-freezing or empty series on a nonzero scale centered on freezing.
    return { dates, rows, minimum: minimum === maximum ? -1 : minimum, maximum: minimum === maximum ? 1 : maximum };
  };
  const weeklySnowfall = (report) => asNumber(report?.week1_total_snowfall_cm);
  const nextWeekSnowfall = (report) => asNumber(report?.week2_total_snowfall_cm);
  const twoWeekSnowfall = (report) => {
    const week1 = weeklySnowfall(report);
    const week2 = nextWeekSnowfall(report);
    return week1 === null && week2 === null ? null : (week1 || 0) + (week2 || 0);
  };
  const payloadReports = (payload) => (Array.isArray(payload?.reports) ? payload.reports : [])
    .filter((report) => report && typeof report === "object" && !Array.isArray(report));

  const deriveAvailableFilters = (reports) => {
    const out = { pass_type: {}, region: {}, subregion: {} };
    const add = (target, value) => {
      const key = normalize(value);
      if (key) target[key] = (target[key] || 0) + 1;
    };
    reports.forEach((report) => {
      add(out.region, report.region);
      add(out.subregion, report.subregion);
      (Array.isArray(report.pass_types) ? report.pass_types : [])
        .forEach((passType) => add(out.pass_type, passType));
    });
    return out;
  };

  const regionSearchText = (value) => {
    const key = normalize(value);
    const words = key.replaceAll("-", " ");
    const label = key === "australia-new-zealand" ? "Australia / New Zealand" : words;
    return `${key} ${words} ${label}`;
  };
  const searchText = (report) => normalize([
    displayName(report), report.query, report.admin1, report.state_name,
    report.country_code || report.country, report.country_name, report.city, report.address,
    regionSearchText(report.region), regionSearchText(report.subregion),
    ...(Array.isArray(report.pass_types) ? report.pass_types : []),
    ...(Array.isArray(report.search_terms) ? report.search_terms : []),
  ].filter(Boolean).join(" "));
  const isFavorite = (report, favoriteResortIds) => favoriteResortIds.has(String(report?.resort_id || "").trim());
  const compareSnow = (a, b, valueFor) => {
    const aValue = valueFor(a);
    const bValue = valueFor(b);
    // Equal missing values must return zero so the stable geographic tie-break works.
    if (aValue === bValue) return 0;
    if (aValue === null) return 1;
    if (bValue === null) return -1;
    return bValue - aValue;
  };
  const snowSorts = {
    today_snow: (report) => asNumber(dailyAt(report, 0).snowfall_cm),
    week_snow: weeklySnowfall,
    next_week_snow: nextWeekSnowfall,
    two_week_snow: twoWeekSnowfall,
  };
  const sortReports = (reports, sortBy, favoriteResortIds = new Set()) => [...reports].sort((a, b) => {
    if (sortBy === "favorites") {
      const delta = Number(isFavorite(b, favoriteResortIds)) - Number(isFavorite(a, favoriteResortIds));
      if (delta) return delta;
    }
    if (Object.prototype.hasOwnProperty.call(snowSorts, sortBy)) {
      const delta = compareSnow(a, b, snowSorts[sortBy]);
      if (delta) return delta;
    }
    if (sortBy === "name") return displayName(a).localeCompare(displayName(b));
    return String(a.admin1 || "").localeCompare(String(b.admin1 || ""))
      || String(a.query || "").localeCompare(String(b.query || ""));
  });

  const selectReports = (reports, filters, favoriteResortIds = new Set()) => {
    const keyword = normalize(filters.search);
    const searchAllActive = Boolean(keyword) && filters.searchAll;
    const passTypes = new Set(Array.from(filters.passTypes || [], normalize));
    const subregions = new Set(Array.from(filters.subregions || [], normalize));
    const visible = reports.filter((report) => {
      if (keyword && !searchText(report).includes(keyword)) return false;
      // Search all explicitly ignores the saved scope, including favorites.
      if (searchAllActive) return true;
      if (filters.favoritesOnly && !isFavorite(report, favoriteResortIds)) return false;
      if (filters.includeDefault && !(report.default_resort || report.ljcc_favorite)) return false;
      if (passTypes.size && !(Array.isArray(report.pass_types) ? report.pass_types : [])
        .some((passType) => passTypes.has(normalize(passType)))) return false;
      if (subregions.size && !subregions.has(normalize(report.subregion || report.region))) return false;
      return true;
    });
    return sortReports(visible, filters.sortBy, favoriteResortIds);
  };

  return { expandHomePayload, dailyAt, displayName, weeklySnowfall, forecastTableTimeline, precipitationTimeline, temperatureTimeline, payloadReports, deriveAvailableFilters, searchText, sortReports, selectReports };
}));
