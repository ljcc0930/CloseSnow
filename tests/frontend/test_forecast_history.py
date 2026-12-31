import json

from src.web.forecast_history import update_history


def test_history_retains_bounded_matching_builds_and_resets_after_move(tmp_path):
    hourly = tmp_path / "resort/test/hourly.json"
    hourly.parent.mkdir(parents=True)
    hourly.write_text('{"resort_id":"test"}')
    archive = tmp_path / "cache" / "snow.json"
    report = {"resort_id": "test", "daily": [{"date": "2026-12-31", "snowfall_cm": 0}]}

    def build(day):
        (tmp_path / "data.json").write_text(
            json.dumps({"generated_at_utc": f"2026-12-{day:02d}T00:00:00Z", "reports": [report]})
        )
        update_history(tmp_path, archive)
        return json.loads(hourly.read_text())["snow_history"]

    for day in range(1, 27):
        build(day)
    result = build(26)
    assert len(result) == 24
    assert result["2026-12-26T00:00:00Z"] == {"2026-12-31": 0}
    report["input_latitude"] = 39
    assert len(build(27)) == 1
    report["daily"][0]["date"] = "2027-01-01"
    assert len(build(28)) == 1
