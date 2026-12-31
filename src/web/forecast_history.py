"""Add a bounded history to each Pages hourly response after site validation."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from src.web.pipelines.static_site import resort_artifact_path

MAX_BUILDS = 24


def update_history(site: Path, archive: Path) -> None:
    source = json.loads((site / "data.json").read_text(encoding="utf-8"))
    try:
        saved = json.loads(archive.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        saved = {}
    stamp = source["generated_at_utc"]
    if not isinstance(saved, dict):
        saved = {}
    # Keep each original snapshot intact. A missing resort or date in one build
    # must not edit earlier observations. Expire by build, not by resort.
    previous = sorted(
        {
            when
            for prior in saved.values()
            if isinstance(prior, dict) and isinstance(prior.get("builds"), dict)
            for when in prior["builds"]
            if when < stamp
        },
        reverse=True,
    )[: MAX_BUILDS - 1]
    result = {}
    for key, prior in saved.items():
        if not isinstance(prior, dict) or not isinstance(prior.get("builds"), dict):
            continue
        old = prior["builds"]
        retained = {when: old[when] for when in previous if isinstance(old.get(when), dict)}
        if retained:
            result[key] = {"identity": prior.get("identity"), "builds": retained}
    for resort in source["reports"]:
        key = resort["resort_id"]
        path = resort_artifact_path(site, key, "hourly.json")
        payload = json.loads(path.read_text(encoding="utf-8"))
        if payload.get("resort_id") != key:
            raise ValueError(f"Hourly payload mismatch for {key}")
        identity = [resort.get(k) for k in ("input_latitude", "input_longitude", "model")]
        prior = result.get(key, {})
        old = prior.get("builds", {}) if isinstance(prior, dict) and prior.get("identity") == identity else {}
        dates = {day["date"]: day.get("snowfall_cm") for day in resort["daily"] if day.get("date")}
        result[key] = {"identity": identity, "builds": {stamp: dates, **old}}
        # Filter the display only. Explicit gaps suppress misleading deltas.
        payload["snow_history"] = {
            stamp: dates,
            **{when: {d: old.get(when, {}).get(d) for d in dates} for when in previous if old and when >= min(old)},
        }
        path.write_text(json.dumps(payload, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    archive.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(result, allow_nan=False, separators=(",", ":"))
    archive.write_text(serialized, encoding="utf-8")
    (site / "snow-history.json").write_text(serialized, encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", type=Path, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    args = parser.parse_args()
    update_history(args.site, args.archive)
