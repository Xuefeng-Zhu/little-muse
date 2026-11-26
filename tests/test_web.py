"""React build serving: / prefers littlemuse/web, /static/* stays available."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import littlemuse.app as app_module
from littlemuse.app import create_app


def _client(tmp_path, settings, client, store):
    return TestClient(create_app(settings=settings, client=client, store=store))


def test_root_missing_web_returns_friendly_error(app_client, tmp_path, monkeypatch):
    empty = tmp_path / "empty-web"
    empty.mkdir()
    monkeypatch.setattr(app_module, "WEB_DIR", empty)
    r = app_client.get("/")
    assert r.status_code == 503
    assert "frontend missing" in r.text


def test_root_serves_react_index_when_web_exists(app_client, tmp_path, monkeypatch):
    web = tmp_path / "web"
    (web / "assets").mkdir(parents=True)
    (web / "index.html").write_text("<html><body><div id='root'></div><script type='module' src='/assets/index.js'></script></body></html>")
    (web / "assets" / "index.js").write_text("console.log('react')")
    (web / "assets" / "index.css").write_text("body{}")
    monkeypatch.setattr(app_module, "WEB_DIR", web)
    r = app_client.get("/")
    assert r.status_code == 200
    assert 'id=\'root\'' in r.text or 'id="root"' in r.text
    asset = app_client.get("/assets/index.js")
    assert asset.status_code == 200
    assert asset.headers.get("content-type", "").startswith("text/javascript")
    css = app_client.get("/assets/index.css")
    assert css.status_code == 200
    # /static/* avatar frames stay served even with web present.
    frame = app_client.get("/static/avatars/boone-idle-128.webp")
    assert frame.status_code == 200
    # Traversal is blocked.
    assert app_client.get("/assets/../index.html").status_code in (404, 422)


def test_assets_404_when_web_missing(app_client):
    assert app_client.get("/assets/missing.js").status_code == 404
