from __future__ import annotations

import argparse
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from src import cli
from src.backend.constants import (
    API_RETRY_TIMES,
    DEFAULT_FORECAST_CACHE_HOURS,
    DEFAULT_GEOCODE_CACHE_HOURS,
    DEFAULT_MAX_WORKERS,
    DEFAULT_OPEN_METEO_CACHE_FILE,
)
from src.shared.config import DEFAULT_RESORTS_FILE
from src.web.asset_manifest import WEB_ASSET_MANIFEST
from src.web.static_assets import copy_static_assets


def test_build_parser_shared_option_defaults_and_overrides():
    parser = cli.build_parser()

    fetch_args = parser.parse_args(["fetch"])
    assert fetch_args.resort == []
    assert fetch_args.resorts_file == DEFAULT_RESORTS_FILE
    assert fetch_args.include_all_resorts is False
    assert fetch_args.cache_file == DEFAULT_OPEN_METEO_CACHE_FILE
    assert fetch_args.geocode_cache_hours == DEFAULT_GEOCODE_CACHE_HOURS
    assert fetch_args.forecast_cache_hours == DEFAULT_FORECAST_CACHE_HOURS
    assert fetch_args.max_workers == DEFAULT_MAX_WORKERS
    assert fetch_args.api_retries == API_RETRY_TIMES

    serve_static_args = parser.parse_args(["serve-static"])
    assert serve_static_args.host == "127.0.0.1"
    assert serve_static_args.port == 8011
    assert serve_static_args.directory == "site"
    assert serve_static_args.cache_file == DEFAULT_OPEN_METEO_CACHE_FILE

    serve_args = parser.parse_args(["serve"])
    assert serve_args.host == "127.0.0.1"
    assert serve_args.port == 8010
    assert serve_args.api_retries == API_RETRY_TIMES

    serve_data_args = parser.parse_args(["serve-data"])
    assert serve_data_args.host == "127.0.0.1"
    assert serve_data_args.port == 8020
    assert serve_data_args.allow_origin == "*"
    assert serve_data_args.max_workers == DEFAULT_MAX_WORKERS

    serve_web_args = parser.parse_args(
        [
            "serve-web",
            "--host",
            "0.0.0.0",
            "--port",
            "9000",
            "--cache-file",
            ".cache/custom.json",
            "--api-retries",
            "5",
        ]
    )
    assert serve_web_args.host == "0.0.0.0"
    assert serve_web_args.port == 9000
    assert serve_web_args.cache_file == ".cache/custom.json"
    assert serve_web_args.api_retries == 5


def test_serve_web_parser_uses_env_default(monkeypatch):
    monkeypatch.setenv("CLOSESNOW_DATA_URL", "https://example.test/api/data")
    parser = cli.build_parser()
    args = parser.parse_args(["serve-web"])
    assert args.data_source == "https://example.test/api/data"


def test_resolve_resorts_prefers_cli_resorts():
    args = argparse.Namespace(resort=[" Snowbird, UT ", ""], resorts_file="resorts.yml", include_all_resorts=True)
    resorts, resorts_file, include_all_resorts = cli._resolve_resorts(args)
    assert resorts == ["Snowbird, UT"]
    assert resorts_file == ""
    assert include_all_resorts is False


def test_resolve_resorts_uses_file_when_no_resort():
    args = argparse.Namespace(resort=[], resorts_file="resorts.yml", include_all_resorts=True)
    resorts, resorts_file, include_all_resorts = cli._resolve_resorts(args)
    assert resorts == []
    assert resorts_file == "resorts.yml"
    assert include_all_resorts is True


def _build_fetch_like_args(tmp_path: Path):
    return argparse.Namespace(
        resort=[],
        resorts_file="resorts.yml",
        include_all_resorts=False,
        cache_file=".cache/open_meteo_cache.json",
        geocode_cache_hours=720,
        forecast_cache_hours=3,
        max_workers=8,
        api_retries=2,
        output_json=str(tmp_path / "data.json"),
    )


def _fake_static_result(tmp_path: Path, *, fetched: bool = True, rendered: bool = True):
    fetch_result = None
    if fetched:
        fetch_result = SimpleNamespace(
            bundle=SimpleNamespace(input_json=tmp_path / "data.json"),
            hourly_json_paths=(),
        )
    render_result = None
    if rendered:
        render_result = SimpleNamespace(
            index_html=tmp_path / "index.html",
            hourly_page_paths=(),
            asset_directories=(),
        )
    return SimpleNamespace(fetch_result=fetch_result, render_result=render_result)


def test_fetch_command_builds_requested_bundle(monkeypatch, tmp_path, capsys):
    output = tmp_path / "data.json"
    monkeypatch.setattr(
        sys, "argv", ["closesnow", "fetch", "--output-json", str(output), "--include-all-resorts", "--api-retries", "5"]
    )

    def fetch(request):
        assert request.payload_request.output_json == str(output)
        assert request.payload_request.include_all_resorts is True
        assert request.payload_request.runtime.max_workers == DEFAULT_MAX_WORKERS
        assert request.payload_request.runtime.api_retries == 5
        return SimpleNamespace(hourly_json_paths=())

    monkeypatch.setattr(cli, "fetch_static_bundle", fetch)
    assert cli.main() == 0
    assert f"Done: {output}" in capsys.readouterr().out


def test_render_command_uses_requested_paths(monkeypatch, tmp_path, capsys):
    source, output = tmp_path / "in.json", tmp_path / "out"
    monkeypatch.setattr(sys, "argv", ["closesnow", "render", "--input-json", str(source), "--output-dir", str(output)])

    def render(request):
        assert request.input_json == str(source)
        assert request.output_dir == str(output)
        return SimpleNamespace(hourly_page_paths=(), asset_directories=())

    monkeypatch.setattr(cli, "render_static_bundle", render)
    assert cli.main() == 0
    assert str(output / "index.html") in capsys.readouterr().out


def test_static_command_builds_and_renders_in_output_directory(monkeypatch, tmp_path, capsys):
    output = tmp_path / "site"
    monkeypatch.setattr(sys, "argv", ["closesnow", "static", "--output-dir", str(output), "--max-workers", "5"])

    def build(request):
        assert request.skip_fetch is False
        assert request.skip_render is False
        assert request.fetch.payload_request.output_json == str(output / "data.json")
        assert request.fetch.payload_request.runtime.max_workers == 5
        assert request.render.resolved_output_dir == output
        return _fake_static_result(output)

    monkeypatch.setattr(cli, "build_static_site", build)
    assert cli.main() == 0
    assert str(output / "index.html") in capsys.readouterr().out


def test_run_static_skip_fetch(monkeypatch, tmp_path):
    args = _build_fetch_like_args(tmp_path)
    args.output_dir = str(tmp_path / "site")
    args.output_json = None
    args.skip_fetch = True
    args.skip_render = False
    payload_path = Path(args.output_dir) / "data.json"
    payload_path.parent.mkdir(parents=True)
    payload_path.write_text("{}", encoding="utf-8")
    captured = {}

    def fake_build_static_site(request):  # noqa: ANN001
        captured["request"] = request
        return _fake_static_result(Path(args.output_dir), fetched=False)

    monkeypatch.setattr("src.cli.build_static_site", fake_build_static_site)
    rc = cli.run_static(args)
    assert rc == 0
    assert captured["request"].skip_fetch is True


def test_run_static_skip_render(monkeypatch, tmp_path):
    args = _build_fetch_like_args(tmp_path)
    args.output_dir = str(tmp_path / "site")
    args.output_json = None
    args.skip_fetch = False
    args.skip_render = True
    captured = {}

    def fake_build_static_site(request):  # noqa: ANN001
        captured["request"] = request
        return _fake_static_result(Path(args.output_dir), rendered=False)

    monkeypatch.setattr("src.cli.build_static_site", fake_build_static_site)
    rc = cli.run_static(args)
    assert rc == 0
    assert captured["request"].skip_render is True


def test_run_static_server_boot_path(monkeypatch, tmp_path, capsys):
    calls = {"closed": False, "served": False}
    captured = {}

    class DummyServer:
        def __init__(self, addr, handler):  # noqa: ANN001
            assert addr == ("127.0.0.1", 8011)
            assert callable(handler)

        def serve_forever(self):
            calls["served"] = True
            raise KeyboardInterrupt

        def server_close(self):
            calls["closed"] = True

    def fake_run_static(run_args):  # noqa: ANN001
        captured["output_dir"] = run_args.output_dir
        captured["skip_fetch"] = run_args.skip_fetch
        captured["skip_render"] = run_args.skip_render
        output_html = Path(run_args.output_dir) / "index.html"
        output_json = Path(run_args.output_dir) / "data.json"
        output_html.parent.mkdir(parents=True, exist_ok=True)
        output_html.write_text("<!doctype html>", encoding="utf-8")
        output_json.write_text("{}", encoding="utf-8")

    monkeypatch.setattr(sys, "argv", ["closesnow", "serve-static", "--directory", str(tmp_path)])
    monkeypatch.setattr("src.cli.run_static", fake_run_static)
    monkeypatch.setattr("src.cli.ThreadingHTTPServer", DummyServer)
    rc = cli.main()
    out = capsys.readouterr().out
    assert rc == 0
    assert captured["output_dir"] == str(tmp_path)
    assert captured["skip_fetch"] is False
    assert captured["skip_render"] is False
    assert calls["served"] is True
    assert calls["closed"] is True
    assert "Serving static site" in out
    assert "Static payload:" in out
    assert str(tmp_path.resolve()) in out


def test_run_static_server_propagates_missing_directory_when_static_skips_render(monkeypatch, tmp_path):
    args = argparse.Namespace(
        host="127.0.0.1",
        port=8011,
        directory=str(tmp_path / "missing"),
        resort=[],
        resorts_file="resorts.yml",
        include_all_resorts=False,
        cache_file=".cache/open_meteo_cache.json",
        geocode_cache_hours=720,
        forecast_cache_hours=3,
        max_workers=8,
        skip_fetch=True,
        skip_render=True,
        output_dir=None,
        output_json=None,
    )
    monkeypatch.setattr("src.cli.run_static", lambda run_args: 0)
    with pytest.raises(FileNotFoundError, match="Static directory does not exist"):
        cli.run_static_server(args)


def test_copy_static_assets_copies_only_manifest_assets_from_non_repo_cwd(tmp_path, monkeypatch):
    outside_repo = tmp_path / "outside-repo"
    outside_repo.mkdir()
    output_dir = tmp_path / "site"
    monkeypatch.chdir(outside_repo)

    copied = copy_static_assets(str(output_dir))

    expected_directories = list(
        dict.fromkeys((output_dir / Path(asset.repository_path)).parent for asset in WEB_ASSET_MANIFEST)
    )
    copied_files = {
        path.relative_to(output_dir).as_posix() for path in (output_dir / "assets").rglob("*") if path.is_file()
    }
    assert copied == expected_directories
    assert copied_files == {asset.repository_path for asset in WEB_ASSET_MANIFEST}
    for asset in WEB_ASSET_MANIFEST:
        assert (output_dir / asset.repository_path).read_bytes() == asset.source_path().read_bytes()


def test_run_render_uses_input_parent_when_output_dir_missing(monkeypatch, tmp_path):
    input_json = tmp_path / "site" / "data.json"
    input_json.parent.mkdir(parents=True)
    input_json.write_text("{}", encoding="utf-8")
    captured = {}

    def fake_render_static_bundle(request):  # noqa: ANN001
        captured["request"] = request
        return SimpleNamespace(
            index_html=input_json.parent / "index.html",
            hourly_page_paths=(),
            asset_directories=(),
        )

    monkeypatch.setattr("src.cli.render_static_bundle", fake_render_static_bundle)

    cli.run_render(argparse.Namespace(input_json=str(input_json), output_dir=None))
    assert captured["request"].resolved_output_dir == input_json.parent.resolve()


@pytest.mark.parametrize(
    ("command", "handler_name", "port", "banner"),
    [
        ("serve", "make_handler", 8010, "Serving dynamic page"),
        ("serve-data", "make_data_handler", 8020, "Serving backend data API"),
        ("serve-web", "make_handler", 8010, "Serving frontend web"),
    ],
)
def test_server_command_starts_and_closes(monkeypatch, capsys, command, handler_name, port, banner):
    monkeypatch.setattr(sys, "argv", ["closesnow", command])
    handler = object()
    monkeypatch.setattr(cli, handler_name, lambda **kwargs: handler)
    events = []

    class Server:
        def __init__(self, address, request_handler):
            assert address == ("127.0.0.1", port)
            assert request_handler is handler

        def serve_forever(self):
            events.append("serve")
            raise KeyboardInterrupt

        def server_close(self):
            events.append("close")

    monkeypatch.setattr(cli, "ThreadingHTTPServer", Server)
    assert cli.main() == 0
    assert events == ["serve", "close"]
    out = capsys.readouterr().out
    assert banner in out
    if command == "serve-web":
        assert "Data mode: api" in out


def test_main_reports_static_missing_payload_without_traceback(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(sys, "argv", ["closesnow", "static", "--output-dir", str(tmp_path), "--skip-fetch"])
    assert cli.main() == 2
    err = capsys.readouterr().err
    assert "static --skip-fetch" in err
    assert "Traceback" not in err
