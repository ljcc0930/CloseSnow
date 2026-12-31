"""Snow between closing time and first chair, keyed by resort-local morning."""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo


def overnight_snow(forecast: dict, rows: list, *, now: datetime | None = None) -> dict[str, float | None]:
    hourly = forecast.get("hourly") or {}
    clock = timezone(timedelta(seconds=forecast.get("utc_offset_seconds", 0)))
    zone = ZoneInfo(forecast["timezone"]) if forecast.get("timezone") else clock
    samples = dict(zip(hourly.get("time", []), hourly.get("snowfall", [])))
    totals = {}
    local_now = (now or datetime.now(zone)).astimezone(zone)
    for row in rows:
        if len(totals) == 7:
            break
        date = row.get("date")
        if not date:
            continue
        midnight = datetime.fromisoformat(date).replace(tzinfo=zone)
        opening = midnight + timedelta(hours=9)
        if opening <= local_now:
            continue
        start = (midnight - timedelta(hours=8)).astimezone(clock)
        end = opening.astimezone(clock)
        values = []
        # Preceding-hour totals, so 16:00 is excluded and 09:00 included.
        while start < end:
            start += timedelta(hours=1)
            value = samples.get(start.replace(tzinfo=None).isoformat(timespec="minutes"))
            if type(value) not in (float, int) or not math.isfinite(value) or value < 0:
                break
            values.append(value)
        else:
            if start == end:
                totals[date] = round(sum(values), 6)
        totals.setdefault(date, None)
    return totals
