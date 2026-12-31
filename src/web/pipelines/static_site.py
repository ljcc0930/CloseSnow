from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Mapping

from src.contract import WeatherPayloadV1
from src.contract.hourly_payload import HourlyPayload
from src.web.resort_hourly_context import build_resort_daily_summary_contexts
from src.web.resort_hourly_renderer import render_hourly_page_html
from src.web.weather_page_render_core import render_payload_html

_RESORT_ARTIFACT_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
_RESORT_ARTIFACT_FILENAMES = frozenset({"index.html", "hourly.json"})


def write_payload_json(path: str, payload: Dict[str, Any]) -> Path:
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return out


# Browser tables need the values but not the repeated object keys. Keep the
# public JSON contract and the per-resort contexts intact, including airports.
_HOME_FIELDS = (
    "date",
    "snowfall_cm",
    "rain_mm",
    "snowfall_8h_cm",
    "rain_8h_mm",
    "temperature_min_c",
    "temperature_max_c",
    "weather_code",
    "sunrise_local_hhmm",
    "sunset_local_hhmm",
    "sunrise_iso",
    "sunset_iso",
    "precipitation_mm",
    "above_0",
)


def _home_payload(payload: WeatherPayloadV1) -> dict:
    reports = []
    for report in payload["reports"]:
        compact = {key: value for key, value in report.items() if key != "nearby_airports"}
        for name in ("daily", "past_14d_daily"):
            if isinstance(report.get(name), list):
                compact[name] = [[day.get(field) for field in _HOME_FIELDS] for day in report[name]]
        reports.append(compact)
    return {**payload, "reports": reports, "home_day_fields": _HOME_FIELDS}


def render_html(path: str, payload: WeatherPayloadV1, *, data_url: str = "./data.json") -> Path:
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(render_payload_html(_home_payload(payload), data_url=data_url), encoding="utf-8")
    return out


def resort_ids_from_payload(payload: WeatherPayloadV1) -> List[str]:
    reports = payload.get("reports")
    if not isinstance(reports, list):
        return []
    seen: set[str] = set()
    resort_ids: List[str] = []
    for report in reports:
        if not isinstance(report, dict):
            continue
        resort_id = str(report.get("resort_id", "")).strip()
        if not resort_id or resort_id in seen:
            continue
        seen.add(resort_id)
        resort_ids.append(resort_id)
    return resort_ids


def resort_artifact_dir_name(resort_id: str) -> str:
    normalized = resort_id.strip()
    if normalized != resort_id or _RESORT_ARTIFACT_ID_PATTERN.fullmatch(normalized) is None:
        raise ValueError(f"Invalid resort_id for a static artifact path: {resort_id!r}")
    return normalized


def resort_artifact_path(root: str | Path, resort_id: str, filename: str) -> Path:
    if filename not in _RESORT_ARTIFACT_FILENAMES:
        raise ValueError(f"Unsupported static resort artifact filename: {filename!r}")
    root_path = Path(root).resolve()
    resort_root = root_path / "resort"
    artifact_dir = resort_root / resort_artifact_dir_name(resort_id)
    candidate = artifact_dir / filename
    if resort_root.is_symlink() or artifact_dir.is_symlink() or candidate.is_symlink():
        raise ValueError(f"Static resort artifact path must not contain symlinks: {candidate}")
    resolved_candidate = candidate.resolve(strict=False)
    try:
        resolved_candidate.relative_to(root_path)
    except ValueError as exc:
        raise ValueError(f"Static resort artifact path escapes its selected root: {candidate}") from exc
    return candidate


def render_hourly_pages(
    index_html_path: str,
    payload: WeatherPayloadV1,
    *,
    hourly_payloads: Mapping[str, HourlyPayload | None] | None = None,
) -> List[Path]:
    """Render resort routes from already-fetched data without backend or network access."""
    site_root = Path(index_html_path).parent
    outputs: List[Path] = []
    resort_ids = resort_ids_from_payload(payload)
    daily_summary_by_resort = build_resort_daily_summary_contexts(payload)
    available_hourly = hourly_payloads or {}

    for resort_id in resort_ids:
        out = resort_artifact_path(site_root, resort_id, "index.html")
        out_dir = out.parent
        hourly_data_path = resort_artifact_path(site_root, resort_id, "hourly.json")
        out_dir.mkdir(parents=True, exist_ok=True)

        daily_summary = daily_summary_by_resort.get(resort_id)
        hourly_data_url = None
        hourly_payload = available_hourly.get(resort_id)
        if isinstance(hourly_payload, dict) and "error" not in hourly_payload:
            hourly_data_path.write_text(
                json.dumps(hourly_payload, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            hourly_data_url = "./hourly.json"
        elif hourly_data_path.is_file():
            hourly_data_path.unlink()

        html = render_hourly_page_html(
            resort_id,
            daily_summary,
            asset_prefix="../../assets",
            back_href="../../",
            hourly_data_url=hourly_data_url,
        )
        out.write_text(html, encoding="utf-8")
        outputs.append(out)
    return outputs
