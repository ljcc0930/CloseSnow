from __future__ import annotations

import asyncio

from src.backend.compute import coordinator
from src.backend.compute.payload_metadata import build_payload_metadata
from src.backend.compute.resort_selection import select_resorts
from src.backend.models import ResortLocation
from src.contract import SCHEMA_VERSION


def test_select_resorts_with_file_and_defaults():
    selected = select_resorts(
        resorts=["A", " ", "A"],
        resorts_file="custom_resorts.txt",
        use_default_resorts=True,
        default_resorts=["D1", "D2"],
        read_resorts_fn=lambda path: ["B", "A"],
    )
    assert selected == ["A", "B", "D1", "D2"]


def test_select_resorts_fallback_to_defaults():
    selected = select_resorts(
        resorts=[],
        resorts_file="",
        use_default_resorts=False,
        default_resorts=["D1", "D2", "D1"],
        read_resorts_fn=lambda path: [],
    )
    assert selected == ["D1", "D2"]


def test_daily_pipeline_preserves_order_and_isolates_failures(monkeypatch):
    async def run():
        fast_finished = asyncio.Event()

        async def geocode(query, **kwargs):
            if query == "unmatched":
                return None
            return ResortLocation(query, query, 40, -111, None, None)

        async def forecast(location, **kwargs):
            if location.query == "slow":
                await asyncio.wait_for(fast_finished.wait(), timeout=2)
            elif location.query == "fast":
                fast_finished.set()
            else:
                raise OSError("forecast unavailable")
            return {}

        async def history(location, **kwargs):
            raise OSError("history unavailable")

        monkeypatch.setattr(coordinator, "geocode_async", geocode)
        monkeypatch.setattr(coordinator, "fetch_forecast_async", forecast)
        monkeypatch.setattr(coordinator, "fetch_history_async", history)
        return await coordinator.run_pipeline_async(
            ["slow", "unmatched", "fast", "offline"],
            cache=None,
            coord_cache=None,
            geocode_ttl=0,
            forecast_ttl=0,
            max_workers=2,
        )

    result = asyncio.run(run())
    assert [report["query"] for report in result["reports"]] == ["slow", "fast"]
    assert all(report["past_14d_daily"] == [] for report in result["reports"])
    assert result["failed"] == [
        {"query": "unmatched", "reason": "No geocoding match"},
        {"query": "offline", "reason": "forecast unavailable"},
    ]


def test_build_payload_metadata_shape():
    payload = build_payload_metadata(
        cache_path=".cache/test.json",
        cache_hits=2,
        cache_misses=3,
        geocode_cache_hours=720,
        forecast_cache_hours=3,
        api_retries=2,
        reports=[{"query": "A", "daily": []}],
        failed=[{"query": "B", "reason": "x"}],
    )
    assert payload["schema_version"] == SCHEMA_VERSION
    assert payload["forecast_days"] == 15
    assert payload["cache"]["hits"] == 2
    assert payload["cache"]["api_retries"] == 2
    assert payload["resorts_count"] == 1
    assert payload["failed_count"] == 1
