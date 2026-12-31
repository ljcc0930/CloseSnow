from __future__ import annotations

import json
import urllib.request

import pytest
from src.web.weather_page_server import make_handler


@pytest.mark.smoke
def test_dynamic_server_smoke(monkeypatch, valid_payload, http_server):
    monkeypatch.setattr("src.web.weather_page_server.load_request_payload", lambda **kwargs: valid_payload)

    handler = make_handler(
        cache_file=".cache/open_meteo_cache.json",
        geocode_cache_hours=720,
        forecast_cache_hours=3,
        max_workers=4,
    )
    with http_server(handler) as base:
        html = urllib.request.urlopen(f"{base}/", timeout=3).read().decode("utf-8")
        payload = json.loads(urllib.request.urlopen(f"{base}/api/data", timeout=3).read().decode("utf-8"))
        assert "<!doctype html>" in html
        assert payload["schema_version"] == valid_payload["schema_version"]
