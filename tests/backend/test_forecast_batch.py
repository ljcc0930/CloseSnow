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
        results = [{"local": lat, "daily": {"time": ["2026-12-31"], q["daily"][0]: [0]}} for lat in lats]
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

    expected = [str(i) for i in range(1, 10)] * 2
    for _ in range(2):
        assert [v["local"] for v in asyncio.run(run())] == expected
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


def test_cancel_first_subscriber_does_not_cancel_shared_transport():
    async def run():
        started = asyncio.Event()
        finish = asyncio.Event()

        async def request(_):
            started.set()
            await finish.wait()
            return [{"n": 1}, {"n": 2}]

        with batch_forecasts():
            first, second = [
                asyncio.create_task(request_forecast({"latitude": i, "longitude": 0}, request)) for i in (1, 2)
            ]
            await started.wait()
            first.cancel()
            with pytest.raises(asyncio.CancelledError):
                await first
            finish.set()
            assert await second == {"n": 2}

    asyncio.run(run())


@pytest.mark.parametrize(
    "invalid",
    [
        {},
        {"daily": {"time": []}},
        {"daily": {"time": ["2026-12-31"], "snowfall_sum": []}},
        {"daily": {"time": ["2026-02-30"], "snowfall_sum": [0]}},
        {"daily": {"time": ["2026-12-31", "2027-01-02"], "snowfall_sum": [1, 2]}},
        {"daily": {"time": ["2026-12-31"], "snowfall_sum": [float("nan")]}},
        {"daily": {"time": ["2026-12-31"], "snowfall_sum": ["invalid"]}},
    ],
)
def test_invalid_result_never_poison_cache(tmp_path, monkeypatch, invalid):
    cache = JsonCache(str(tmp_path / "cache.json"))
    valid = {"daily": {"time": ["2026-12-31"], "snowfall_sum": [0]}}
    calls = []

    async def request(url, timeout):
        lat = parse_qs(urlsplit(url).query)["latitude"][0]
        calls.append(lat)
        return [invalid, valid] if "," in lat else invalid

    monkeypatch.setattr(open_meteo, "_request_json_async", request)

    async def run():
        with batch_forecasts():
            return await asyncio.gather(
                *(
                    open_meteo.fetch_json_async(
                        open_meteo.FORECAST_URL,
                        {"latitude": i, "longitude": 0, "daily": "snowfall_sum"},
                        cache,
                        "forecast",
                        120,
                    )
                    for i in (1, 2)
                ),
                return_exceptions=True,
            )

    for _ in range(2):
        first, second = asyncio.run(run())
        assert isinstance(first, ValueError) and second == valid
    assert calls == ["1,2", "1", "1"]
    assert cache.hits == 1


def test_location_id_mismatch_retries_individually():
    async def request(params):
        if isinstance(params["latitude"], str):
            return [{"location_id": 1}, {"location_id": 0}]
        return {"n": params["latitude"]}

    async def run():
        with batch_forecasts():
            return await asyncio.gather(*(request_forecast({"latitude": i, "longitude": 0}, request) for i in (1, 2)))

    assert asyncio.run(run()) == [{"n": 1}, {"n": 2}]


def test_old_invalid_entry_is_replaced_on_success(tmp_path, monkeypatch):
    cache = JsonCache(str(tmp_path / "cache.json"))
    params = {"latitude": 1, "longitude": 0, "hourly": "snowfall"}
    key = open_meteo._cache_key("forecast", open_meteo.FORECAST_URL, open_meteo.canonical_query(params))
    cache.set(key, {"hourly": {"time": ["2026-12-31T00:00", "2026-12-31T00:00"], "snowfall": [1, 2]}})
    valid = {"hourly": {"time": ["2026-12-31T00:00", "2026-12-31T01:00"], "snowfall": [None, 0]}}
    calls = []

    async def request(url, timeout):
        calls.append(url)
        return valid

    monkeypatch.setattr(open_meteo, "_request_json_async", request)
    for _ in range(2):
        assert (
            asyncio.run(open_meteo.fetch_json_async(open_meteo.FORECAST_URL, params, cache, "forecast", 120)) == valid
        )
    assert len(calls) == 1
    assert cache.get(key, 120) == valid


def test_batch_retries_only_the_invalid_calendar_member():
    calls = []

    async def request(params):
        lat = params["latitude"]
        calls.append(lat)

        def day(stamp):
            return {
                "daily": {"time": [stamp], "sunrise": [stamp + "T07:00"], "sunset": [None], "temperature_2m_max": [-1]}
            }

        if isinstance(lat, str):
            return [day("2026-02-30"), day("2026-02-28")]
        return day("2026-03-01")

    async def run():
        with batch_forecasts():
            return await asyncio.gather(
                *(
                    request_forecast(
                        {"latitude": i, "longitude": 0, "daily": "sunrise,sunset,temperature_2m_max"}, request
                    )
                    for i in [1, 2]
                )
            )

    data = asyncio.run(run())
    assert [item["daily"]["time"][0] for item in data] == ["2026-03-01", "2026-02-28"]
    assert calls == ["1,2", 1]
