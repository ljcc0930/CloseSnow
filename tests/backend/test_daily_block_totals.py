from datetime import datetime, timedelta

from src.backend.models import ResortLocation
from src.backend.report_builder import build_report


def test_daily_and_weekly_precipitation_use_same_complete_intervals():
    start = datetime(2026, 12, 14)
    hourly = {
        "time": [(start + timedelta(hours=i)).isoformat(timespec="minutes") for i in range(25)],
        "snowfall": [100, 3.39] + [0] * 7 + [0.94] + [0] * 14 + [0.02],
        "rain": [10, None] + [0] * 23,
    }
    data = {"daily": {"time": ["2026-12-14"], "snowfall_sum": [7.49], "rain_sum": [1.8]}, "hourly": hourly}
    location = ResortLocation("Test", "Test", 40, -110, None, None)
    report = build_report(location, data, history=data)
    for row in (report["daily"][0], report["past_14d_daily"][0]):
        assert row["snowfall_8h_cm"] == [3.39, 0.94, 0.02]
        assert row["snowfall_cm"] == 4.35
        assert row["rain_8h_mm"] == [None, 0, 0]
        assert row["rain_mm"] == 1.8
    assert report["week1_total_snowfall_cm"] == 4.35
    assert report["week1_total_rain_mm"] == 1.8
    hourly["rain"][1] = 0
    assert build_report(location, data)["daily"][0]["rain_mm"] == 0


def test_precipitation_covers_the_same_window_in_history_and_forecast():
    start = datetime(2026, 12, 8)
    hourly = {
        "time": [(start + timedelta(hours=i)).isoformat(timespec="minutes") for i in range(25)],
        "rain": [7, 23.4] + [0] * 22 + [10.46],
        "precipitation": [7, 23.4] + [0] * 22 + [11.6],
        "snowfall": [0] * 24 + [1.0],
    }
    data = {"daily": {"time": ["2026-12-08"], "rain_sum": [23.4], "precipitation_sum": [23.4]}, "hourly": hourly}
    loc = ResortLocation("Stevens", "Stevens", 47, -121, None, None)
    report = build_report(loc, data, data)
    for row in [report["daily"][0], report["past_14d_daily"][0]]:
        assert row["rain_mm"] == 33.86
        assert row["precipitation_mm"] == 35
    hourly["precipitation"][-1] = None
    assert build_report(loc, data)["daily"][0]["precipitation_mm"] is None
    hourly["precipitation"][-1] = 9
    assert build_report(loc, data)["daily"][0]["precipitation_mm"] is None
