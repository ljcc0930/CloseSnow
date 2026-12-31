from __future__ import annotations

import json
from copy import deepcopy
from dataclasses import FrozenInstanceError

import pytest
from src.backend import pipeline
from src.backend.runtime import WeatherPayloadBuildRequest, WeatherRuntimeOptions


class _DummyJsonCache:
    def __init__(self, path):  # noqa: ANN001
        self.path = path
        self.hits = 2
        self.misses = 1
        self.saved = False

    def save(self):
        self.saved = True


class _DummyCoordCache:
    def __init__(self, path):  # noqa: ANN001
        self.path = path
        self.saved = False
        self.set_calls = []

    def set(self, key, value):  # noqa: ANN001
        self.set_calls.append((key, value))

    def save(self):
        self.saved = True


def test_runtime_contracts_use_current_defaults_and_are_frozen():
    runtime = WeatherRuntimeOptions()
    first_request = WeatherPayloadBuildRequest()
    second_request = WeatherPayloadBuildRequest()

    assert runtime.cache_file == ".cache/open_meteo_cache.json"
    assert runtime.geocode_cache_hours == 720
    assert runtime.forecast_cache_hours == 3
    assert runtime.max_workers == 8
    assert runtime.api_retries == 2
    assert first_request.resorts == ()
    assert first_request.runtime == runtime
    assert first_request.runtime is not second_request.runtime

    with pytest.raises(FrozenInstanceError):
        runtime.max_workers = 1
    with pytest.raises(FrozenInstanceError):
        first_request.resorts = ("Snowbird, UT",)


def test_compute_pipeline_payload_adapts_legacy_arguments_to_request(monkeypatch):
    captured = []

    def fake_compute(request):  # noqa: ANN001
        captured.append(request)
        return {"reports": []}

    monkeypatch.setattr(pipeline, "compute_pipeline_payload_for_request", fake_compute)

    payload = pipeline.compute_pipeline_payload(
        resorts=["Snowbird, UT"],
        resorts_file="custom-resorts.json",
        include_all_resorts=True,
        use_default_resorts=True,
        output_json="custom-output.json",
        cache_file="custom-cache.json",
        geocode_cache_hours=11,
        forecast_cache_hours=12,
        max_workers=13,
        api_retries=14,
    )

    assert payload == {"reports": []}
    assert captured == [
        WeatherPayloadBuildRequest(
            resorts=("Snowbird, UT",),
            resorts_file="custom-resorts.json",
            include_all_resorts=True,
            use_default_resorts=True,
            output_json="custom-output.json",
            runtime=WeatherRuntimeOptions(
                cache_file="custom-cache.json",
                geocode_cache_hours=11,
                forecast_cache_hours=12,
                max_workers=13,
                api_retries=14,
            ),
        )
    ]


def test_read_resorts_ignores_comments_and_blanks(tmp_path):
    p = tmp_path / "plain_resorts.txt"
    p.write_text("Snowbird, UT\n# comment\n\nSnowbasin, UT\n", encoding="utf-8")
    assert pipeline.read_resorts(str(p)) == ["Snowbird, UT", "Snowbasin, UT"]


def test_read_resorts_from_yml_catalog(tmp_path):
    p = tmp_path / "resorts.yml"
    p.write_text(
        '[{"resort_id":"snowbird-ut","query":"Snowbird, UT"},{"resort_id":"solitude-ut","query":"Solitude, UT"}]',
        encoding="utf-8",
    )
    assert pipeline.read_resorts(str(p)) == ["Snowbird, UT", "Solitude, UT"]


def test_read_resorts_from_yml_catalog_include_all(tmp_path):
    p = tmp_path / "resorts.yml"
    p.write_text(
        (
            '[{"resort_id":"snowbird-ut","query":"Snowbird, UT","default_enabled":true},'
            '{"resort_id":"alta-ut","query":"Alta Ski Area, UT","default_enabled":false}]'
        ),
        encoding="utf-8",
    )
    assert pipeline.read_resorts(str(p)) == ["Snowbird, UT"]
    assert pipeline.read_resorts(str(p), include_all=True) == ["Snowbird, UT", "Alta Ski Area, UT"]


def _patch_pipeline_primitives(monkeypatch, tmp_path):
    monkeypatch.setattr("src.backend.pipeline.dated_cache_path", lambda path: str(tmp_path / "dated_cache.json"))
    monkeypatch.setattr("src.backend.pipeline.JsonCache", _DummyJsonCache)
    monkeypatch.setattr("src.backend.pipeline.ResortCoordinateCache", _DummyCoordCache)
    seed_unified_calls = []
    monkeypatch.setattr(
        "src.backend.pipeline.seed_coordinate_cache_from_unified",
        lambda cache, path: seed_unified_calls.append(path),
    )
    return seed_unified_calls


def test_run_pipeline_builds_contract_and_dedupes(monkeypatch, tmp_path):
    seed_unified_calls = _patch_pipeline_primitives(monkeypatch, tmp_path)
    captured = {}
    monkeypatch.setattr(
        "src.backend.pipeline.load_resort_catalog",
        lambda path: [
            {
                "resort_id": "a-id",
                "query": "A",
                "display_name": "Alpha Resort",
                "region": "west",
                "subregion": "rockies",
                "country": "US",
                "country_name": "United States",
                "pass_types": ["ikon"],
                "state": "UT",
                "state_name": "Utah",
                "city": "Salt Lake County",
                "address": "Salt Lake County, Utah, United States",
                "search_terms": ["Utah", "United States", "Salt Lake County"],
                "default_enabled": True,
            }
        ],
    )

    async def fake_run_pipeline_async(**kwargs):  # noqa: ANN001
        captured.update(kwargs)
        captured["selected"] = deepcopy(kwargs["selected"])
        return {
            "reports": [{"query": "A", "daily": []}],
            "failed": [{"query": "B", "reason": "boom"}],
        }

    validate_calls = {}
    monkeypatch.setattr("src.backend.pipeline._run_pipeline_async", fake_run_pipeline_async)
    monkeypatch.setattr(
        "src.backend.pipeline.validate_weather_payload_v1",
        lambda payload: validate_calls.setdefault("payload", payload),
    )

    out = pipeline.run_pipeline(
        resorts=["A", "A", " ", "B"],
        resorts_file="",
        use_default_resorts=False,
        write_outputs=False,
        max_workers=3,
    )
    assert captured["selected"] == ["A", "B"]
    assert captured["api_retries"] == 2
    assert out["schema_version"] == pipeline.SCHEMA_VERSION
    assert out["generated_at_utc"].endswith("Z")
    assert out["resorts_count"] == 1
    assert out["failed_count"] == 1
    assert out["cache"]["file"].endswith("dated_cache.json")
    assert validate_calls["payload"]["schema_version"] == pipeline.SCHEMA_VERSION
    assert out["reports"][0]["resort_id"] == "a-id"
    assert out["reports"][0]["pass_types"] == ["ikon"]
    assert out["reports"][0]["region"] == "west"
    assert out["reports"][0]["subregion"] == "rockies"
    assert out["reports"][0]["country_code"] == "US"
    assert out["reports"][0]["country_name"] == "United States"
    assert out["reports"][0]["state_name"] == "Utah"
    assert out["reports"][0]["city"] == "Salt Lake County"
    assert out["reports"][0]["address"] == "Salt Lake County, Utah, United States"
    assert out["reports"][0]["search_terms"] == ["Utah", "United States", "Salt Lake County"]
    assert out["reports"][0]["ljcc_favorite"] is True
    assert out["reports"][0]["display_name"] == "Alpha Resort"
    assert ".cache/resorts_weather_unified.json" in seed_unified_calls


def test_run_pipeline_writes_outputs_when_enabled(monkeypatch, tmp_path):
    _patch_pipeline_primitives(monkeypatch, tmp_path)
    captured = {}

    async def fake_run_pipeline_async(**kwargs):  # noqa: ANN001
        captured.update(kwargs)
        return {"reports": [{"query": "A", "daily": []}], "failed": []}

    monkeypatch.setattr("src.backend.pipeline._run_pipeline_async", fake_run_pipeline_async)
    monkeypatch.setattr("src.backend.pipeline.validate_weather_payload_v1", lambda payload: None)
    calls = []
    monkeypatch.setattr(
        "src.backend.pipeline.export_payload_artifacts",
        lambda payload, output_json, snow_csv, rain_csv, temp_csv: calls.append(
            ("export", output_json, snow_csv, rain_csv, temp_csv)
        ),
    )

    pipeline.run_pipeline(
        resorts=["A"],
        resorts_file="",
        output_json="o.json",
        snow_csv="s.csv",
        rain_csv="r.csv",
        temp_csv="t.csv",
        write_outputs=True,
        api_retries=5,
    )
    assert captured["api_retries"] == 5
    assert calls == [("export", "o.json", "s.csv", "r.csv", "t.csv")]


def test_run_pipeline_uses_default_resorts_when_empty(monkeypatch, tmp_path):
    _patch_pipeline_primitives(monkeypatch, tmp_path)
    monkeypatch.setattr("src.backend.pipeline.DEFAULT_RESORTS", ["D1", "D1", "D2"])
    captured = {}

    async def fake_run_pipeline_async(**kwargs):  # noqa: ANN001
        captured["selected"] = kwargs["selected"]
        return {"reports": [], "failed": []}

    monkeypatch.setattr("src.backend.pipeline._run_pipeline_async", fake_run_pipeline_async)
    monkeypatch.setattr("src.backend.pipeline.validate_weather_payload_v1", lambda payload: None)

    pipeline.run_pipeline(resorts=[], resorts_file="", use_default_resorts=False, write_outputs=False)
    assert captured["selected"] == ["D1", "D2"]


def test_run_pipeline_enriches_nearby_airports(monkeypatch, tmp_path):
    _patch_pipeline_primitives(monkeypatch, tmp_path)
    monkeypatch.setattr(
        "src.backend.pipeline.load_resort_catalog",
        lambda path: [
            {
                "resort_id": "snowbird-ut",
                "query": "Snowbird, UT",
                "display_name": "Snowbird, Utah",
                "region": "west",
                "country": "US",
                "pass_types": ["ikon"],
                "default_enabled": True,
            }
        ],
    )
    monkeypatch.setattr(
        "src.backend.pipeline.load_airport_catalog_airports",
        lambda: [
            {
                "airport_id": "slc-salt-lake-city",
                "iata_code": "SLC",
                "display_name": "Salt Lake City International Airport",
                "location_label": "Salt Lake City, UT, US",
                "latitude": 40.7884,
                "longitude": -111.9778,
            }
        ],
    )

    async def fake_run_pipeline_async(**kwargs):  # noqa: ANN001
        return {
            "reports": [
                {
                    "query": "Snowbird, UT",
                    "daily": [],
                    "input_latitude": 40.5764,
                    "input_longitude": -111.6549,
                }
            ],
            "failed": [],
        }

    monkeypatch.setattr("src.backend.pipeline._run_pipeline_async", fake_run_pipeline_async)
    monkeypatch.setattr("src.backend.pipeline.validate_weather_payload_v1", lambda payload: None)

    out = pipeline.run_pipeline(
        resorts=["Snowbird, UT"],
        resorts_file="",
        use_default_resorts=False,
        write_outputs=False,
    )
    nearby = out["reports"][0]["nearby_airports"]
    assert len(nearby) == 1
    assert nearby[0]["iata_code"] == "SLC"
    assert nearby[0]["distance_miles"] > 0


@pytest.mark.parametrize("custom", [False, True], ids=["relative-default-path", "custom-overrides-default"])
def test_pipeline_reads_each_catalog_once_and_preserves_precedence(monkeypatch, tmp_path, custom):
    _patch_pipeline_primitives(monkeypatch, tmp_path)
    monkeypatch.chdir(tmp_path)
    default_file = tmp_path / "resorts.yml"
    default_entry = {"query": "A", "display_name": "Default A", "latitude": 40, "longitude": -111}
    disabled = {"query": "B", "default_enabled": False}
    default_file.write_text(json.dumps([default_entry, disabled]), encoding="utf-8")
    monkeypatch.setattr(pipeline, "DEFAULT_RESORTS_FILE", str(default_file))
    requested = default_file
    expected = default_entry
    if custom:
        requested = tmp_path / "custom.json"
        expected = {**default_entry, "display_name": "Custom A", "latitude": 41}
        requested.write_text(json.dumps([expected, disabled]), encoding="utf-8")

    reads = []
    load_catalog = pipeline.load_resort_catalog

    def count_read(path):
        reads.append(path)
        return load_catalog(path)

    async def forecast(selected, coord_cache, **kwargs):
        assert selected == ["A"]
        assert dict(coord_cache.set_calls)["A"]["latitude"] == expected["latitude"]
        return {"reports": [{"query": "A", "daily": []}], "failed": []}

    monkeypatch.setattr(pipeline, "load_resort_catalog", count_read)
    monkeypatch.setattr(pipeline, "_run_pipeline_async", forecast)
    payload = pipeline.compute_pipeline_payload(resorts_file=requested.name)

    assert reads == ([str(default_file), str(requested)] if custom else [str(default_file)])
    assert payload["reports"][0]["display_name"] == expected["display_name"]
