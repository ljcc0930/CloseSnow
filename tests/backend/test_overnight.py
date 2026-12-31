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
