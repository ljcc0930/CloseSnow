from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler

import pytest
from src.web.data_sources.gateway import load_payload
from src.web.pipelines.static_site import write_payload_json
from src.web.weather_page_render_core import render_payload_html


@pytest.mark.integration
def test_file_gateway_to_renderer_integration(tmp_path, valid_payload):
    payload_path = write_payload_json(str(tmp_path / "data.json"), valid_payload)
    payload = load_payload(mode="file", source=str(payload_path))
    html = render_payload_html(payload)
    assert "<!doctype html>" in html
    assert "window.CLOSESNOW_PAGE_BOOTSTRAP" in html
    assert '"dataUrl": "./data.json"' in html


@pytest.mark.integration
def test_api_gateway_to_renderer_integration(valid_payload, http_server):
    body = json.dumps(valid_payload).encode("utf-8")

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format, *args):  # noqa: A003, ANN001
            return

    with http_server(Handler) as base:
        payload = load_payload(mode="api", source=f"{base}/api/data", timeout=3)
        html = render_payload_html(payload)
        assert payload["schema_version"] == valid_payload["schema_version"]
        assert "window.CLOSESNOW_PAGE_BOOTSTRAP" in html
