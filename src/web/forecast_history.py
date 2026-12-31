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
    result = {}
    stamp = source["generated_at_utc"]
    for resort in source["reports"]:
        key = resort["resort_id"]
        path = resort_artifact_path(site, key, "hourly.json")
        payload = json.loads(path.read_text(encoding="utf-8"))
        if payload.get("resort_id") != key:
            raise ValueError(f"Hourly payload mismatch for {key}")
        identity = [resort.get(k) for k in ("input_latitude", "input_longitude", "model")]
        prior = saved.get(key, {}) if isinstance(saved, dict) else {}
        old = prior.get("builds", {}) if isinstance(prior, dict) and prior.get("identity") == identity else {}
        dates = {day["date"]: day.get("snowfall_cm") for day in resort["daily"] if day.get("date")}
        builds = {stamp: dates}
        if isinstance(old, dict):
            for when in sorted(old, reverse=True):
                if len(builds) == MAX_BUILDS:
                    break
                if when >= stamp or not isinstance(old[when], dict):
                    continue
                overlap = {d: value for d, value in old[when].items() if d in dates}
                if overlap:
                    builds[when] = overlap
        result[key] = {"identity": identity, "builds": builds}
        payload["snow_history"] = builds
        path.write_text(json.dumps(payload, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    archive.parent.mkdir(parents=True, exist_ok=True)
    archive.write_text(json.dumps(result, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", type=Path, required=True)
    parser.add_argument("--archive", type=Path, required=True)
    args = parser.parse_args()
    update_history(args.site, args.archive)
