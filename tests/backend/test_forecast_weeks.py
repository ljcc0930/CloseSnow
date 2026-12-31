from datetime import date, timedelta

from src.backend.models import ResortLocation
from src.backend.report_builder import build_report


def test_each_week_uses_seven_days_without_losing_day_fifteen():
    location = ResortLocation("Test", "Test", 40, -110, None, None)
    daily = {
        "time": [(date(2026, 12, 24) + timedelta(days=i)).isoformat() for i in range(15)],
        "snowfall_sum": [1] * 7 + [2] * 7 + [100],
        "rain_sum": [3] * 7 + [4] * 7 + [200],
    }
    report = build_report(location, {"daily": daily})
    assert [report[f"week{i}_total_snowfall_cm"] for i in (1, 2)] == [7, 14]
    assert [report[f"week{i}_total_rain_mm"] for i in (1, 2)] == [21, 28]
    assert report["daily"][14]["snowfall_cm"] == 100
    assert report["daily"][14]["rain_mm"] == 200
