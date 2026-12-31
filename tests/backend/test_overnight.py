from datetime import datetime, timedelta

import pytest
from src.backend.compute.overnight import overnight_snow


@pytest.mark.parametrize("date,offset,hours", [("2026-12-31", -7, 17), ("2026-03-07", -7, 16), ("2026-10-31", -6, 18)])
def test_local_overnight_excludes_close_and_includes_open(date, offset, hours):
    start = datetime.fromisoformat(date)
    morning = (start + timedelta(days=1)).date().isoformat()
    rows = [{"date": date}, {"date": morning}]
    hourly = {
        "time": [(start + timedelta(hours=i)).isoformat(timespec="minutes") for i in range(48)],
        "snowfall": [1] * 48,
    }
    hourly["snowfall"][16] = 99
    hourly["snowfall"][16 + hours] = 5
    data = {"hourly": hourly, "utc_offset_seconds": offset * 3600, "timezone": "America/Denver"}
    assert overnight_snow(data, rows) == {morning: hours + 4}
    hourly["snowfall"][17] = None
    assert overnight_snow(data, rows) == {morning: None}


def test_overnight_contract_rejects_bad_dates_and_impossible_readings(valid_payload):
    from src.contract.validators import ContractValidationError, validate_weather_payload_v1

    report = valid_payload["reports"][0]
    report["overnight_snowfall_cm"] = {"2026-12-31": 0, "2027-01-01": None}
    validate_weather_payload_v1(valid_payload)
    for invalid in ([], {"2026-02-30": 1}, {"2026-12-31": -1}, {"2026-12-31": True}, {"2026-12-31": float("nan")}):
        report["overnight_snowfall_cm"] = invalid
        with pytest.raises(ContractValidationError, match="overnight_snowfall_cm"):
            validate_weather_payload_v1(valid_payload)
