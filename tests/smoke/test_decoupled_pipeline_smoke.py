from __future__ import annotations

import json
import urllib.request

import pytest
from src.backend.weather_data_server import make_handler as make_data_handler
from src.web.weather_page_server import make_handler as make_web_handler


@pytest.mark.smoke
def test_decoupled_pipeline_smoke(monkeypatch, valid_payload, http_server):
    monkeypatch.setattr("src.backend.weather_data_server.run_live_payload", lambda **kwargs: valid_payload)

    data_handler = make_data_handler(
        cache_file=".cache/open_meteo_cache.json",
        geocode_cache_hours=720,
        forecast_cache_hours=3,
        max_workers=4,
    )
    with http_server(data_handler) as data_url:
        web_handler = make_web_handler(
            cache_file=".cache/open_meteo_cache.json",
            geocode_cache_hours=720,
            forecast_cache_hours=3,
            max_workers=4,
            data_mode="api",
            data_source=f"{data_url}/api/data",
            data_timeout=3,
        )
        with http_server(web_handler) as web_url:
            html = urllib.request.urlopen(f"{web_url}/", timeout=3).read().decode("utf-8")
            payload = json.loads(urllib.request.urlopen(f"{web_url}/api/data", timeout=3).read().decode("utf-8"))
            assert "<!doctype html>" in html
            assert payload["schema_version"] == valid_payload["schema_version"]
