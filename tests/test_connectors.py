"""Connectors: fakes only, off by default, status never leaks keys."""
import pytest

from littlemuse.connectors import (
    BoxFiles, Browser, FakeBoxFiles, FakeBrowserbase, FakeExaSearch,
    FakePineconeIndex, FakeVocalBridge, PineconeIndex, SemanticIndex,
    WebSearch, connector_status,
)


def test_all_off_by_default_no_keys():
    status = {c["name"]: c for c in connector_status(env={})}
    assert set(status) == {"pinecone", "box", "exa", "browserbase",
                           "vocal-bridge", "agentmail"}
    for c in status.values():
        assert c["enabled"] is False and c["key_present"] is False
    # key values never appear in the status payload
    assert "secret" not in str(status)


def test_status_reports_presence_not_values():
    env = {"PINECONE_API_KEY": "super-secret-value",
           "BOX_DEVELOPER_TOKEN": "box-secret"}
    status = {c["name"]: c for c in connector_status(env=env)}
    assert status["pinecone"]["enabled"] is True
    assert status["pinecone"]["key_present"] is True
    assert status["box"]["enabled"] is True
    assert "super-secret-value" not in str(status)
    assert "box-secret" not in str(status)
    assert status["exa"]["enabled"] is False


def test_interfaces():
    assert isinstance(FakePineconeIndex(), SemanticIndex)
    assert isinstance(FakeBoxFiles(), BoxFiles)
    assert isinstance(FakeExaSearch(), WebSearch)
    assert isinstance(FakeBrowserbase(), Browser)
    assert issubclass(PineconeIndex, SemanticIndex)


def test_fake_pinecone_roundtrip(fake_pinecone):
    fake_pinecone.upsert("a#0", "the 5pm pickup rule")
    fake_pinecone.upsert("b#0", "peanut allergy card")
    hits = fake_pinecone.query("5pm pickup", top_k=2)
    assert hits and hits[0]["chunk_id"] in ("a#0", "b#0")


def test_fake_box_roundtrip(fake_box):
    files = fake_box.list_files()
    assert files and files[0]["name"] == "handbook.txt"
    name, data = fake_box.download("handbook.txt")
    assert name == "handbook.txt" and b"5pm" in data
    fake_box.upload("new.txt", b"hi")
    assert {f["name"] for f in fake_box.list_files()} == {"handbook.txt", "new.txt"}
    with pytest.raises(KeyError):
        fake_box.download("missing")


def test_fake_web_voice_and_browser():
    exa = FakeExaSearch({"weather": [{"title": "Rain soon", "url": "https://x.example"}]})
    assert exa.search("weather today")[0]["title"] == "Rain soon"
    assert FakeVocalBridge().transcribe(b"audio") == ""
    assert FakeBrowserbase().open_session()["status"] == "ok"


def test_live_adapters_require_keys():
    with pytest.raises(RuntimeError):
        PineconeIndex(api_key="")
    from littlemuse.connectors import BoxFilesAdapter, ExaSearch, VocalBridge

    with pytest.raises(RuntimeError):
        BoxFilesAdapter(token="")
    with pytest.raises(RuntimeError):
        ExaSearch(api_key="")
    with pytest.raises(RuntimeError):
        VocalBridge(api_key="")


def test_connectors_api(app_client):
    data = app_client.get("/api/connectors").json()["connectors"]
    names = {c["name"] for c in data}
    assert {"pinecone", "box", "exa", "browserbase", "vocal-bridge"} <= names
    # Box off without the token: friendly 409, no network
    r = app_client.get("/api/box/files")
    assert r.status_code == 409 and "BOX_DEVELOPER_TOKEN" in r.json()["error"]
