from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Final, Optional, Sequence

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


def _has_daily_forecast(rows: object) -> bool:
    if not isinstance(rows, list) or not rows:
        return False
    try:
        dates = [date.fromisoformat(row["date"]) for row in rows]
    except (KeyError, TypeError, ValueError):
        return False
    return dates == sorted(set(dates)) and any(
        type(value) in (int, float) and math.isfinite(value)
        for row in rows
        for value in (row.get("snowfall_cm"), row.get("rain_mm"), row.get("temperature_max_c"))
    )


def _has_hourly_forecast(path: Path, resort_id: str) -> bool:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        if not is_hourly_payload(payload, resort_id) or not payload["hours"]:
            return False
        hourly = payload["hourly"]
        times = [datetime.fromisoformat(stamp) for stamp in hourly["time"]]
        return times == sorted(set(times)) and any(
            value is not None for key in ("snowfall", "rain", "wind_speed_10m") for value in hourly[key]
        )
    except (OSError, ValueError, TypeError):
        return False


def _pages_resort_ids(
    root: Path, issues: list[StaticSiteValidationIssue], expected_ids: set[str] | None = None
) -> tuple[str, ...]:
    data_path = root / "data.json"
    if not data_path.is_file():
        return ()
    try:
        payload = json.loads(data_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError, TypeError) as exc:
        issues.append(StaticSiteValidationIssue(data_path, f"invalid Pages payload JSON: {exc}"))
        return ()
    reports = payload.get("reports") if isinstance(payload, dict) else None
    if not isinstance(reports, list):
        issues.append(StaticSiteValidationIssue(data_path, "Pages payload must contain a reports list"))
        return ()
    if not reports:
        issues.append(StaticSiteValidationIssue(data_path, "No resort reports available for publication"))
    if payload.get("resorts_count", len(reports)) != len(reports):
        issues.append(StaticSiteValidationIssue(data_path, "resorts_count does not match reports"))
    resort_ids: list[str] = []
    seen: set[str] = set()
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
        if not _has_daily_forecast(report.get("daily")):
            issues.append(StaticSiteValidationIssue(data_path, f"Missing or invalid daily forecast for {resort_id}"))
        if resort_id not in seen:
            seen.add(resort_id)
            resort_ids.append(resort_id)
        else:
            issues.append(StaticSiteValidationIssue(data_path, f"Duplicate resort_id: {resort_id}"))
    if expected_ids is not None:
        missing = sorted(expected_ids - seen)
        if missing:
            issues.append(
                StaticSiteValidationIssue(
                    data_path, f"Missing {len(missing)}/{len(expected_ids)} catalog resorts: {', '.join(missing)}"
                )
            )
    if payload.get("failed_count") or payload.get("failed"):
        issues.append(StaticSiteValidationIssue(data_path, "Incomplete forecast: some resorts failed"))
    return tuple(resort_ids)


def _validate_pages_resort_artifacts(
    root: Path, issues: list[StaticSiteValidationIssue], expected_ids: set[str] | None
) -> None:
    for resort_id in _pages_resort_ids(root, issues, expected_ids):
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
            elif filename == "hourly.json" and not _has_hourly_forecast(path, resort_id):
                issues.append(StaticSiteValidationIssue(path, f"Missing or invalid hourly forecast for {resort_id}"))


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
