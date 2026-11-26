"""Approval-gated outward actions: pinecone/box/browser/vocal (fakes)."""
import littlemuse.gateway as gw
from littlemuse.approvals import ApprovalStore
from littlemuse.connectors import (
    FakeBoxFiles, FakeBrowserbase, FakePineconeIndex, FakeVocalBridge,
)
from littlemuse.mailer import DemoMailer


def _gateway():
    return {
        "pinecone": "https://gw.example/pinecone/x",
        "box": "https://gw.example/box/x",
        "browserbase": "https://gw.example/browserbase/x",
        "vocalbridge": "https://gw.example/vocalbridge/x",
        "agentmail": "https://gw.example/agentmail/x",
        "meta": "https://gw.example/meta/x",
    }


def test_health_reports_gateway_provider(tmp_path):
    from fastapi.testclient import TestClient

    from littlemuse.app import create_app
    from littlemuse.config import Settings

    gw.set_cache(_gateway())
    auto = Settings(
        data_dir=tmp_path / "d", db_path=tmp_path / "d" / "t.db",
        memory_dir=tmp_path / "d" / "m", provider="auto", daily_cap=100.0,
    )
    with TestClient(create_app(auto)) as c:
        data = c.get("/api/health").json()
    assert data["provider"] == "gateway"
    assert data["provider_display"] == "Muse Ember via Fly gateway"
    assert data["gateway_available"] is True


def test_connectors_refresh_shows_gateway(app_client):
    import littlemuse.gateway as gw2

    gw2._fetch = lambda url: {
        "connections": [
            {"provider": "box", "gateway_base_url": "https://gw.example/box/x"},
            {"provider": "meta", "gateway_base_url": "https://gw.example/meta/x"},
        ]
    }
    import littlemuse.app as appmod

    r = app_client.post("/api/connectors/refresh").json()
    box = {c["name"]: c for c in r["connectors"]}["box"]
    assert box["via_gateway"] is True
    assert box["connected_via"] == "gateway"
    listing = app_client.get("/api/connectors").json()["connectors"]
    assert {c["name"]: c for c in listing}["box"]["via_gateway"] is True


def test_pinecone_index_lifecycle(app_client, fake_pinecone, monkeypatch):
    import littlemuse.app as appmod

    monkeypatch.setattr(appmod, "semantic_index_from_env", lambda *a, **k: fake_pinecone)
    assert app_client.get("/api/pinecone").json()["message"] == "No index yet"
    r = app_client.post("/api/pinecone/create-index").json()
    assert r["created"] is False
    approval = r["approval"]
    assert approval["kind"] == "pinecone_create_index"
    out = app_client.post(f"/api/approvals/{approval['id']}/approve").json()
    assert "created" in out["receipt"]
    assert app_client.get("/api/pinecone").json()["index_exists"] is True


def test_box_upload_artifact_approval(app_client, fake_box, artifacts, monkeypatch):
    import littlemuse.app as appmod

    item = artifacts.create("Trip plan", "pdf", {"parts": ["x"]})
    monkeypatch.setattr(appmod, "box_files_from_env", lambda *a, **k: fake_box)
    r = app_client.post(f"/api/box/upload-artifact/{item['id']}").json()
    assert r["uploaded"] is False
    out = app_client.post(f"/api/approvals/{r['approval']['id']}/approve").json()
    assert "Uploaded" in out["receipt"]
    assert any(f["name"].endswith(".pdf") for f in fake_box.list_files())


def test_browser_fetch_and_vocal_token_approvals(app_client, monkeypatch):
    import littlemuse.app as appmod

    fake_browser = FakeBrowserbase()
    fake_voice = FakeVocalBridge()
    monkeypatch.setattr(appmod, "browserbase_from_env", lambda *a, **k: fake_browser)
    monkeypatch.setattr(appmod, "vocal_bridge_from_env", lambda *a, **k: fake_voice)
    r = app_client.post("/api/browserbase/fetch",
                        json={"payload": {"url": "https://example.com"}}).json()
    assert r["fetched"] is False
    out = app_client.post(f"/api/approvals/{r['approval']['id']}/approve").json()
    assert "Fetched" in out["receipt"]
    t = app_client.post("/api/vocal/call-token").json()
    assert t["requested"] is False
    out = app_client.post(f"/api/approvals/{t['approval']['id']}/approve").json()
    assert "token" in out["receipt"].lower()


def test_execute_pinecone_kind_direct(approval_store, fake_pinecone):
    approval = approval_store.propose("pinecone_create_index", "idx", {"name": "littlemuse"})
    receipt = approval_store.execute(
        approval, None, None, DemoMailer(), connectors={"pinecone": fake_pinecone}
    )
    assert "littlemuse" in receipt
