from __future__ import annotations

import json
import urllib.request
from datetime import datetime, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler
from pathlib import Path

from src.backend.constants import DEFAULT_STATIC_HOURLY_HOURS, FORECAST_DAYS
from src.contract.hourly_payload import HOURLY_METRIC_KEYS
from src.web.asset_manifest import WEB_ASSET_MANIFEST
from src.web.static_assets import copy_static_assets
from src.web.static_site_validator import main as validate_static_site_main
from src.web.static_site_validator import validate_static_site


def _write_valid_pages_site(site_dir: Path) -> None:
    resort_dir = site_dir / "resort" / "snowbird-ut"
    resort_dir.mkdir(parents=True)
    (site_dir / "index.html").write_text("<!doctype html><title>CloseSnow</title>", encoding="utf-8")
    start = datetime(2026, 12, 31)
    daily = [{"date": (start + timedelta(days=i)).date().isoformat(), "snowfall_cm": 0} for i in range(FORECAST_DAYS)]
    (site_dir / "data.json").write_text(
        json.dumps(
            {
                "forecast_days": FORECAST_DAYS,
                "generated_at_utc": "2027-01-01T03:00:00Z",
                "reports": [{"resort_id": "snowbird-ut", "forecast_timezone": "America/Denver", "daily": daily}],
            }
        ),
        encoding="utf-8",
    )
    (site_dir / ".nojekyll").touch()
    (resort_dir / "index.html").write_text("<!doctype html><title>Snowbird</title>", encoding="utf-8")
    hours = DEFAULT_STATIC_HOURLY_HOURS
    hourly = {
        "time": [(start + timedelta(hours=i)).isoformat(timespec="minutes") for i in range(hours)],
        **{key: [0] * hours for key in HOURLY_METRIC_KEYS},
    }
    (resort_dir / "hourly.json").write_text(
        json.dumps({"resort_id": "snowbird-ut", "hours": hours, "hourly": hourly}), encoding="utf-8"
    )
    copy_static_assets(str(site_dir))


def test_static_site_validator_accepts_complete_pages_artifact(tmp_path, capsys):
    site_dir = tmp_path / "site"
    _write_valid_pages_site(site_dir)

    assert validate_static_site(site_dir, require_pages_artifacts=True) == ()
    assert validate_static_site_main(["--site-dir", str(site_dir), "--require-pages-artifacts"]) == 0
    assert "Static site validation passed" in capsys.readouterr().out


def test_static_site_validator_detects_each_missing_manifest_asset(tmp_path):
    site_dir = tmp_path / "site"
    _write_valid_pages_site(site_dir)
    for asset in WEB_ASSET_MANIFEST:
        path = site_dir / asset.repository_path
        path.unlink()
        issues = validate_static_site(site_dir, require_pages_artifacts=True)
        assert [issue.path for issue in issues] == [path]
        assert "missing manifest asset" in issues[0].message
        path.write_bytes(asset.source_path().read_bytes())


def test_static_site_validator_reports_actionable_required_entry_paths(tmp_path, capsys):
    site_dir = tmp_path / "site"
    site_dir.mkdir()

    issues = validate_static_site(site_dir, require_pages_artifacts=True)
    rendered = {issue.render() for issue in issues}

    assert any(str(site_dir / "index.html") in issue for issue in rendered)
    assert any(str(site_dir / "data.json") in issue for issue in rendered)
    assert any(str(site_dir / ".nojekyll") in issue for issue in rendered)
    assert any(str(site_dir / "resort/*/index.html") in issue for issue in rendered)
    assert any(str(site_dir / "resort/*/hourly.json") in issue for issue in rendered)
    assert validate_static_site_main(["--site-dir", str(site_dir), "--require-pages-artifacts"]) == 1
    assert str(site_dir / "index.html") in capsys.readouterr().err


def test_static_site_validator_requires_pages_artifacts_for_every_payload_resort(tmp_path):
    site_dir = tmp_path / "site"
    _write_valid_pages_site(site_dir)
    (site_dir / "data.json").write_text(
        json.dumps(
            {
                "reports": [
                    {"resort_id": "snowbird-ut"},
                    {"resort_id": "alta-ut"},
                ]
            }
        ),
        encoding="utf-8",
    )

    issues = validate_static_site(site_dir, require_pages_artifacts=True)

    missing = {issue.path.relative_to(site_dir).as_posix() for issue in issues}
    assert "resort/alta-ut/index.html" in missing
    assert "resort/alta-ut/hourly.json" in missing


def test_static_server_serves_site_and_resort_routes(tmp_path, http_server):
    site_dir = tmp_path / "site"
    resort_dir = site_dir / "resort" / "snowbird-ut"
    resort_dir.mkdir(parents=True)
    (site_dir / "index.html").write_text("<!doctype html><title>CloseSnow</title>", encoding="utf-8")
    (site_dir / "data.json").write_text('{"ok":true}', encoding="utf-8")
    (resort_dir / "index.html").write_text("<!doctype html><title>Snowbird</title>", encoding="utf-8")

    handler = partial(SimpleHTTPRequestHandler, directory=str(site_dir))
    with http_server(handler) as base:
        root_html = urllib.request.urlopen(f"{base}/", timeout=3).read().decode("utf-8")
        assert "CloseSnow" in root_html

        data_json = urllib.request.urlopen(f"{base}/data.json", timeout=3).read().decode("utf-8")
        assert data_json == '{"ok":true}'

        resort_html = urllib.request.urlopen(f"{base}/resort/snowbird-ut/", timeout=3).read().decode("utf-8")
        assert "Snowbird" in resort_html


def test_catalog_coverage_cannot_be_hidden_by_fewer_reports(tmp_path):
    site = tmp_path / "site"
    _write_valid_pages_site(site)
    expected = {"snowbird-ut", "alta-ut"}
    issues = validate_static_site(site, require_pages_artifacts=True, expected_ids=expected)
    assert len(issues) == 1 and "alta-ut" in issues[0].message
    assert validate_static_site_main(["--site-dir", str(site), "--expected-catalog", "resorts.yml"]) == 1
    assert not validate_static_site(site, require_pages_artifacts=True, expected_ids={"snowbird-ut"})


def test_pages_reject_dropped_duplicate_or_empty_reports_even_with_leftover_files(tmp_path):
    _write_valid_pages_site(tmp_path)
    report = {"resort_id": "snowbird-ut"}
    for payload in [
        {"reports": [report], "failed_count": 28},
        {"reports": [report, report]},
        {"reports": [report], "resorts_count": 2},
        {"reports": []},
    ]:
        (tmp_path / "data.json").write_text(json.dumps(payload), encoding="utf-8")
        assert validate_static_site(tmp_path, require_pages_artifacts=True)
        assert not validate_static_site(tmp_path)


def test_catalog_does_not_mask_failed_or_empty_forecasts(tmp_path):
    _write_valid_pages_site(tmp_path)
    data = tmp_path / "data.json"
    valid = json.loads(data.read_text())

    def issues():
        return validate_static_site(tmp_path, require_pages_artifacts=True, expected_ids={"snowbird-ut"})

    for extra in [{"failed_count": 1}, {"failed": [{"query": "A"}]}]:
        data.write_text(json.dumps({**valid, **extra}))
        assert any("Incomplete forecast" in e.message for e in issues())
    for rows in ([], [{"date": "2026-12-31", "snowfall_cm": None}]):
        data.write_text(json.dumps({"reports": [{"resort_id": "snowbird-ut", "daily": rows}]}))
        assert any("daily forecast" in e.message for e in issues())
    data.write_text(json.dumps(valid))
    hourly = tmp_path / "resort" / "snowbird-ut" / "hourly.json"
    for body in ("{", '{"resort_id":"snowbird-ut","hours":0,"hourly":{"time":[]}}'):
        hourly.write_text(body)
        assert any("hourly forecast" in e.message for e in issues())


def test_catalog_publication_checks_calendar_horizon_and_hourly_coverage(tmp_path):
    _write_valid_pages_site(tmp_path)
    path = tmp_path / "data.json"
    hours_path = tmp_path / "resort/snowbird-ut/hourly.json"
    valid = path.read_text()
    hours = hours_path.read_text()

    def issues():
        return validate_static_site(tmp_path, require_pages_artifacts=True, expected_ids={"snowbird-ut"})

    assert not issues()  # The UTC and resort-local build dates differ.
    for change in ("truncated", "gap", "outdated", "invalid-zone", "short-declaration"):
        data = json.loads(valid)
        report = data["reports"][0]
        if change == "truncated":
            report["daily"] = report["daily"][:1]
        elif change == "gap":
            report["daily"][-1]["date"] = "2027-02-01"
        elif change == "outdated":
            data["generated_at_utc"] = "2027-01-05T00:00:00Z"
        elif change == "invalid-zone":
            report["forecast_timezone"] = "No/Zone"
        else:
            data["forecast_days"] = 1
            report["daily"] = report["daily"][:1]
        path.write_text(json.dumps(data))
        assert issues(), change
    path.write_text(valid)
    for change in ("truncated", "gap", "stale", "not-on-hour"):
        data = json.loads(hours)
        series = data["hourly"]
        if change == "truncated":
            data["hours"] = 1
            data["hourly"] = {k: v[:1] for k, v in series.items()}
        elif change == "gap":
            series["time"][-1] = "2027-02-01T00:00"
        else:
            delta = timedelta(days=-730) if change == "stale" else timedelta(minutes=15)
            series["time"] = [(datetime.fromisoformat(t) + delta).isoformat(timespec="minutes") for t in series["time"]]
        hours_path.write_text(json.dumps(data))
        assert any("hourly forecast" in i.message for i in issues()), change
