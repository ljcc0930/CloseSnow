from src.backend.models import ResortLocation
from src.backend.open_meteo import _forecast_params
from src.backend.report_builder import build_report


def test_wind_is_aligned_by_date_and_preserves_calm():
    loc = ResortLocation("Test", "Test", 40, -110, None, None)
    assert "wind_speed_10m_max" in _forecast_params(loc)["daily"]
    daily = {"time": ["2026-12-31", "2027-01-01", "2027-01-02"], "wind_speed_10m_max": [None, 0, 25]}
    assert build_report(loc, {"daily": daily})["max_wind_kmh_by_date"] == {"2027-01-01": 0, "2027-01-02": 25}
