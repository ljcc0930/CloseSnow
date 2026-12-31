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


async def request_forecast(params, request):
    """Keep the original cache key and retry budget for each resort."""
    pending = _pending.get()
    if pending is None or not {"latitude", "longitude"} <= params.keys():
        return await request(params)
    shared = {k: v for k, v in params.items() if k not in ("latitude", "longitude")}
    key = canonical_query(shared)
    group = pending.setdefault(key, [])
    future = asyncio.get_running_loop().create_future()
    group.append((params, future))
    if len(group) == _BATCH_SIZE:
        del pending[key]
    if len(group) == 1:
        # Let the other workers that are ready this turn join the same request.
        try:
            await asyncio.sleep(0)
            if pending.get(key) is group:
                del pending[key]
            if len(group) == 1:
                return await request(params)
            combined = dict(shared)
            for axis in ("latitude", "longitude"):
                combined[axis] = ",".join(str(item[axis]) for item, _ in group)
            try:
                results = await request(combined)
            except urllib.error.HTTPError as exc:
                if exc.code not in (400, 422):
                    raise
                results = None
            # Do not assign an ambiguous response to a different resort.
            if not isinstance(results, list) or len(results) != len(group):
                results = [None] * len(group)
            for (_, waiter), result in zip(group, results):
                if not waiter.done():
                    waiter.set_result(result if isinstance(result, dict) and not result.get("error") else None)
        except asyncio.CancelledError:
            for _, waiter in group:
                waiter.cancel()
            raise
        except Exception as exc:
            for _, waiter in group:
                if not waiter.done():
                    waiter.set_exception(exc)
        finally:
            if pending.get(key) is group:
                del pending[key]
    result = await future
    return result if result is not None else await request(params)
