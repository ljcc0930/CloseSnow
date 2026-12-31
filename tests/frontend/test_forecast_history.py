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
    assert build(28)["2026-12-27T00:00:00Z"]["2027-01-01"] is None


def test_gap_and_cache_eviction_preserve_old_forecasts(tmp_path):
    hourly = tmp_path / "resort/test/hourly.json"
    hourly.parent.mkdir(parents=True)
    hourly.write_text('{"resort_id":"test"}')
    archive = tmp_path / "cache" / "snow.json"

    def build(hour, dates):
        stamp = f"2026-12-31T{hour:02d}:00:00Z"
        rows = [{"date": d, "snowfall_cm": v} for d, v in dates.items()]
        (tmp_path / "data.json").write_text(
            json.dumps({"generated_at_utc": stamp, "reports": [{"resort_id": "test", "daily": rows}]})
        )
        update_history(tmp_path, archive)
        assert archive.read_bytes() == (tmp_path / "snow-history.json").read_bytes()
        return json.loads(hourly.read_text())["snow_history"]

    date = "2027-01-02"
    build(0, {date: 8})
    build(1, {"2027-01-01": 5})
    archive.unlink()
    archive.write_bytes((tmp_path / "snow-history.json").read_bytes())
    history = build(2, {date: 11})
    assert [history[t][date] for t in sorted(history)] == [8, None, 11]
