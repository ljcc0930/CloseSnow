"""Coalesce simultaneous single-location cache misses within one forecast build."""

from __future__ import annotations

import asyncio
import urllib.error
from contextlib import contextmanager
from contextvars import ContextVar

from src.backend.cache import canonical_query

_pending: ContextVar[dict | None] = ContextVar("pending_forecast_batches", default=None)
_BATCH_SIZE = 8


@contextmanager
def batch_forecasts():
    token = _pending.set({})
    try:
        yield
    finally:
        _pending.reset(token)


def _valid_response(result, params):
    if not isinstance(result, dict) or not result or result.get("error"):
        return False
    for key in ("daily", "hourly"):
        if key not in params:
            continue
        section = result.get(key)
        times = section.get("time") if isinstance(section, dict) else None
        if not isinstance(times, list) or not times or not all(isinstance(t, str) and t for t in times):
            return False
        for field in params[key].split(","):
            values = section.get(field)
            if not isinstance(values, list) or len(values) != len(times):
                return False
    return True


async def _single(params, request):
    result = await request(params)
    if not _valid_response(result, params):
        raise ValueError("Missing or malformed Open-Meteo forecast")
    return result


class _Batch:
    def __init__(self):
        self.points = []
        self.waiters = 0
        self.task = None

    async def run(self, pending, key, shared, request):
        # Seal the group before any network I/O. Subsequent misses start a new batch.
        if pending.get(key) is self:
            del pending[key]
        if len(self.points) == 1:
            return [await _single(self.points[0], request)]
        combined = dict(shared)
        for axis in ("latitude", "longitude"):
            combined[axis] = ",".join(str(point[axis]) for point in self.points)
        try:
            results = await request(combined)
        except urllib.error.HTTPError as exc:
            if exc.code not in (400, 422):
                raise
            results = None
        if not isinstance(results, list) or len(results) != len(self.points):
            return [None] * len(self.points)
        # An explicit location id that contradicts the order makes the whole batch ambiguous.
        if any(isinstance(item, dict) and item.get("location_id", i) != i for i, item in enumerate(results)):
            return [None] * len(self.points)
        return [item if _valid_response(item, shared) else None for item in results]


async def request_forecast(params, request):
    """Coalesce this turn's misses while letting each caller cancel independently."""
    pending = _pending.get()
    if pending is None or not {"latitude", "longitude"} <= params.keys():
        return await _single(params, request)
    shared = {k: v for k, v in params.items() if k not in ("latitude", "longitude")}
    key = canonical_query(shared)
    group = pending.setdefault(key, _Batch())
    index = len(group.points)
    group.points.append(params)
    if len(group.points) == _BATCH_SIZE:
        del pending[key]
    group.waiters += 1
    if group.task is None:
        group.task = asyncio.create_task(group.run(pending, key, shared, request))
    try:
        result = (await asyncio.shield(group.task))[index]
    finally:
        group.waiters -= 1
        if not group.waiters:
            if pending.get(key) is group:
                del pending[key]
            if not group.task.done():
                group.task.cancel()
    return result if result is not None else await _single(params, request)
