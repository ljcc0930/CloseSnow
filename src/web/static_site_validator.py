from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Final, Optional, Sequence
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from src.backend.constants import DEFAULT_STATIC_HOURLY_HOURS, FORECAST_DAYS
from src.backend.resort_catalog import load_resort_catalog
from src.contract.hourly_payload import is_hourly_payload
from src.web.asset_manifest import WEB_ASSET_MANIFEST
from src.web.pipelines.static_site import resort_artifact_path

REQUIRED_ENTRY_ARTIFACTS: Final[tuple[str, ...]] = ("index.html", "data.json")
PAGES_ENTRY_ARTIFACTS: Final[tuple[str, ...]] = (".nojekyll",)
PAGES_REQUIRED_PATTERNS: Final[tuple[str, ...]] = (
    "resort/*/index.html",
    "resort/*/hourly.json",
)


@dataclass(frozen=True)
class StaticSiteValidationIssue:
    path: Path
    message: str

    def render(self) -> str:
        return f"{self.path}: {self.message}"


def _daily_start(report: dict, days: int, generated: datetime | None) -> date | None:
    rows = report.get("daily")
    if not isinstance(rows, list) or len(rows) != days:
        return None
    try:
        dates = [date.fromisoformat(row["date"]) for row in rows]
        if any(d.isoformat() != row["date"] for d, row in zip(dates, rows)):
            return None
        if generated is not None:
            local_date = generated.astimezone(ZoneInfo(report["forecast_timezone"])).date()
            if dates[0] != local_date:
                return None
    except (KeyError, TypeError, ValueError, ZoneInfoNotFoundError, OverflowError):
        return None
    if any(b - a != timedelta(days=1) for a, b in zip(dates, dates[1:])):
        return None
    if not any(
        type(value) in (int, float) and math.isfinite(value)
        for row in rows
        for value in (row.get("snowfall_cm"), row.get("rain_mm"), row.get("temperature_max_c"))
    ):
        return None
    return dates[0]


def _has_hourly_forecast(path: Path, resort_id: str, start: date | None, min_hours: int) -> bool:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not is_hourly_payload(payload, resort_id) or payload["hours"] < min_hours:
            return False
        hourly = payload["hourly"]
        times = [datetime.fromisoformat(stamp) for stamp in hourly["time"]]
        if start is not None and times[0].date() != start:
            return False
        if any(t.minute or t.isoformat(timespec="minutes") != raw for t, raw in zip(times, hourly["time"])):
            return False
        if any(b - a != timedelta(hours=1) for a, b in zip(times, times[1:])):
            return False
        return any(value is not None for key in ("snowfall", "rain", "wind_speed_10m") for value in hourly[key])
    except (OSError, ValueError, TypeError, OverflowError):
        return False


def _pages_resort_starts(
    root: Path, issues: list[StaticSiteValidationIssue], expected_ids: set[str] | None = None
) -> dict[str, date | None]:
    data_path = root / "data.json"
    if not data_path.is_file():
        return {}
    try:
        payload = json.loads(data_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError, TypeError) as exc:
        issues.append(StaticSiteValidationIssue(data_path, f"invalid Pages payload JSON: {exc}"))
        return {}
    reports = payload.get("reports") if isinstance(payload, dict) else None
    if not isinstance(reports, list):
        issues.append(StaticSiteValidationIssue(data_path, "Pages payload must contain a reports list"))
        return {}
    if not reports:
        issues.append(StaticSiteValidationIssue(data_path, "No resort reports available for publication"))
    if payload.get("resorts_count", len(reports)) != len(reports):
        issues.append(StaticSiteValidationIssue(data_path, "resorts_count does not match reports"))
    days = payload.get("forecast_days")
    if type(days) is not int or days < 1 or (expected_ids is not None and days != FORECAST_DAYS):
        issues.append(StaticSiteValidationIssue(data_path, "Invalid Pages forecast_days"))
        days = FORECAST_DAYS
    generated = None
    try:
        stamp = datetime.fromisoformat(str(payload.get("generated_at_utc")).replace("Z", "+00:00"))
        if stamp.tzinfo is None:
            raise ValueError
        generated = stamp
    except ValueError:
        issues.append(StaticSiteValidationIssue(data_path, "Invalid Pages generated_at_utc"))
    starts: dict[str, date | None] = {}
    for index, report in enumerate(reports):
        resort_id = report.get("resort_id") if isinstance(report, dict) else None
        if not isinstance(resort_id, str) or not resort_id:
            issues.append(
                StaticSiteValidationIssue(
                    data_path,
                    f"reports[{index}] must contain a non-empty resort_id for Pages artifacts",
                )
            )
            continue
        try:
            resort_artifact_path(root, resort_id, "index.html")
        except ValueError as exc:
            issues.append(StaticSiteValidationIssue(data_path, f"reports[{index}] has unsafe resort_id: {exc}"))
            continue
        if resort_id in starts:
            issues.append(StaticSiteValidationIssue(data_path, f"Duplicate resort_id: {resort_id}"))
            continue
        starts[resort_id] = _daily_start(report, days, generated)
        if starts[resort_id] is None:
            issues.append(
                StaticSiteValidationIssue(
                    data_path,
                    f"Invalid daily forecast for {resort_id}, expected {days} consecutive days from the local build date",
                )
            )
    if expected_ids is not None:
        missing = sorted(expected_ids - starts.keys())
        if missing:
            issues.append(
                StaticSiteValidationIssue(
                    data_path, f"Missing {len(missing)}/{len(expected_ids)} catalog resorts: {', '.join(missing)}"
                )
            )
    if payload.get("failed_count") or payload.get("failed"):
        issues.append(StaticSiteValidationIssue(data_path, "Incomplete forecast: some resorts failed"))
    return starts


def _validate_pages_resort_artifacts(
    root: Path, issues: list[StaticSiteValidationIssue], expected_ids: set[str] | None
) -> None:
    min_hours = DEFAULT_STATIC_HOURLY_HOURS if expected_ids is not None else 1
    for resort_id, start in _pages_resort_starts(root, issues, expected_ids).items():
        for filename in ("index.html", "hourly.json"):
            try:
                path = resort_artifact_path(root, resort_id, filename)
            except ValueError as exc:
                issues.append(
                    StaticSiteValidationIssue(
                        root / "resort" / resort_id / filename,
                        f"unsafe Pages artifact path: {exc}",
                    )
                )
                continue
            if not path.is_file():
                issues.append(
                    StaticSiteValidationIssue(
                        path,
                        f"missing Pages artifact for resort_id {resort_id}",
                    )
                )
            elif filename == "hourly.json" and not _has_hourly_forecast(path, resort_id, start, min_hours):
                issues.append(
                    StaticSiteValidationIssue(
                        path,
                        f"Missing or invalid hourly forecast for {resort_id}, expected at least {min_hours} consecutive hours from {start}",
                    )
                )


def validate_static_site(
    directory: str | Path,
    *,
    require_pages_artifacts: bool = False,
    expected_ids: set[str] | None = None,
) -> tuple[StaticSiteValidationIssue, ...]:
    root = Path(directory).resolve()
    if not root.is_dir():
        return (StaticSiteValidationIssue(root, "static-site root is missing or is not a directory"),)

    issues: list[StaticSiteValidationIssue] = []
    required_entries = REQUIRED_ENTRY_ARTIFACTS + (PAGES_ENTRY_ARTIFACTS if require_pages_artifacts else ())
    for relative_path in required_entries:
        path = root / relative_path
        if not path.is_file():
            issues.append(StaticSiteValidationIssue(path, "missing required static-site entry artifact"))

    for asset in WEB_ASSET_MANIFEST:
        path = root / asset.repository_path
        if not path.is_file():
            issues.append(
                StaticSiteValidationIssue(
                    path,
                    f"missing manifest asset ({asset.mime_type})",
                )
            )

    if require_pages_artifacts:
        for pattern in PAGES_REQUIRED_PATTERNS:
            if not any(path.is_file() for path in root.glob(pattern)):
                issues.append(
                    StaticSiteValidationIssue(
                        root / pattern,
                        "no generated artifact matches required Pages pattern",
                    )
                )
        _validate_pages_resort_artifacts(root, issues, expected_ids)

    return tuple(issues)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Validate a generated CloseSnow static-site artifact.")
    parser.add_argument("--site-dir", default="site")
    parser.add_argument(
        "--require-pages-artifacts",
        action="store_true",
        help="Also require .nojekyll and generated resort index/hourly artifacts.",
    )
    parser.add_argument("--expected-catalog", help="Require every resort in this catalog before publishing Pages.")
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    site_root = Path(args.site_dir).resolve()
    expected_ids = None
    if args.expected_catalog:
        expected_ids = {item["resort_id"] for item in load_resort_catalog(args.expected_catalog)}
        if not expected_ids:
            print("Expected catalog is empty", file=sys.stderr)
            return 1
    issues = validate_static_site(
        site_root, require_pages_artifacts=args.require_pages_artifacts or bool(expected_ids), expected_ids=expected_ids
    )
    if issues:
        for issue in issues:
            print(issue.render(), file=sys.stderr)
        return 1
    print(f"Static site validation passed: {site_root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
