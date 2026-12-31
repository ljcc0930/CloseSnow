import asyncio
from urllib.parse import parse_qs, urlsplit

import pytest
from src.backend import open_meteo
from src.backend.cache import JsonCache
from src.backend.io.forecast_batch import batch_forecasts, request_forecast


def test_batch_uses_ordered_coordinates_and_individual_cache_keys(tmp_path, monkeypatch):
    cache = JsonCache(str(tmp_path / "cache.json"))
    calls = []

    async def request(url, timeout):
        q = parse_qs(urlsplit(url).query)
        calls.append(q)
        lats = q["latitude"][0].split(",")
        results = [{"local": lat} for lat in lats]
        return results if len(results) > 1 else results[0]

    monkeypatch.setattr(open_meteo, "_request_json_async", request)

    async def run():
        with batch_forecasts():
            return await asyncio.gather(
                *[
                    open_meteo.fetch_json_async(
                        open_meteo.FORECAST_URL, {"latitude": i, "longitude": -i, "daily": metric}, cache, metric, 120
                    )
                    for metric in ("snowfall_sum", "rain_sum")
                    for i in range(1, 10)
                ]
            )

    expected = [{"local": str(i)} for i in range(1, 10)] * 2
    assert asyncio.run(run()) == expected
    assert asyncio.run(run()) == expected
    assert len(calls) == 4
    assert cache.hits == 18
    assert any(c["longitude"] == ["-1,-2,-3,-4,-5,-6,-7,-8"] for c in calls)


@pytest.mark.parametrize("result", [[{}], [{"error": True}, {"n": 2}], TimeoutError("offline")])
def test_bad_batches_fall_back_without_cross_assigning_forecasts(result):
    async def request(params):
        if isinstance(params["latitude"], str):
            if isinstance(result, Exception):
                raise result
            return result
        return {"n": params["latitude"]}

    async def run():
        with batch_forecasts():
            return await asyncio.gather(
                *(request_forecast({"latitude": i, "longitude": 1}, request) for i in [1, 2]), return_exceptions=True
            )

    values = asyncio.run(run())
    if isinstance(result, Exception):
        assert all(isinstance(v, TimeoutError) for v in values)
    else:
        assert values == [{"n": 1}, {"n": 2}]
