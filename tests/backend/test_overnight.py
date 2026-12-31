from datetime import datetime, timedelta, timezone

import pytest
from src.backend.compute.overnight import overnight_snow


@pytest.mark.parametrize("date,offset,hours", [("2026-12-31", -7, 17), ("2026-03-07", -7, 16), ("2026-10-31", -6, 18)])
def test_local_overnight_excludes_close_and_includes_open(date, offset, hours):
    start = datetime.fromisoformat(date)
    now = start.replace(hour=18, tzinfo=timezone.utc)
    morning = (start + timedelta(days=1)).date().isoformat()
    rows = [{"date": date}, {"date": morning}]
    hourly = {
        "time": [(start + timedelta(hours=i)).isoformat(timespec="minutes") for i in range(48)],
        "snowfall": [1] * 48,
    }
    hourly["snowfall"][16] = 99
    hourly["snowfall"][16 + hours] = 5
    data = {"hourly": hourly, "utc_offset_seconds": offset * 3600, "timezone": "America/Denver"}
    assert overnight_snow(data, rows, now=now) == {morning: hours + 4}
    hourly["snowfall"][17] = None
    assert overnight_snow(data, rows, now=now) == {morning: None}


def test_overnight_contract_rejects_bad_dates_and_impossible_readings(valid_payload):
    from src.contract.validators import ContractValidationError, validate_weather_payload_v1

    report = valid_payload["reports"][0]
    report["overnight_snowfall_cm"] = {"2026-12-31": 0, "2027-01-01": None}
    validate_weather_payload_v1(valid_payload)
    for invalid in ([], {"2026-02-30": 1}, {"2026-12-31": -1}, {"2026-12-31": True}, {"2026-12-31": float("nan")}):
        report["overnight_snowfall_cm"] = invalid
        with pytest.raises(ContractValidationError, match="overnight_snowfall_cm"):
            validate_weather_payload_v1(valid_payload)


def test_before_open_uses_yesterday_without_shifting_daily_forecasts():
    from src.backend.models import ResortLocation
    from src.backend.open_meteo import _forecast_params, _forecast_window

    assert _forecast_params(ResortLocation("A", "A", 40, -110, None, None))["past_days"] == 1
    start = datetime(2026, 12, 30)
    dates = [(start + timedelta(days=i)).date().isoformat() for i in range(10)]
    raw = {
        "timezone": "America/Denver",
        "utc_offset_seconds": -25200,
        "hourly": {
            "time": [(start + timedelta(hours=i)).isoformat(timespec="minutes") for i in range(240)],
            "snowfall": [1] * 240,
        },
        "daily": {"time": dates, "snowfall_sum": list(range(10))},
    }
    forecast = _forecast_window(raw)
    assert forecast["daily"]["snowfall_sum"][0] == 1
    assert raw["daily"]["time"] == dates
    rows = [{"date": d} for d in forecast["daily"]["time"]]

    def at(hour):
        return overnight_snow(forecast, rows, now=datetime(2026, 12, 31, hour, tzinfo=timezone.utc))

    assert list(at(14)) == dates[1:8]
    assert at(14)[dates[1]] == 17
    assert list(at(16)) == dates[2:9]
    forecast["hourly"]["snowfall"][17] = None
    assert at(14)[dates[1]] is None
