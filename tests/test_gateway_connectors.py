"""Gateway-backed connectors + approval-gated actions (fakes, no network)."""
import httpx
import pytest

import littlemuse.gateway as gw
from littlemuse.connectors import (
    AgentMail, BoxFilesAdapter, Browserbase, ExaSearch, PineconeIndex,
    VocalBridge, connector_status, exa_search_from_env,
)


class Resp:
    def __init__(self, payload=None, content=b""):
        self._payload = payload or {}
        self.content = content
        self.status_code = 200

    def json(self):
        return self._payload

    def raise_for_status(self):
        pass


BASES = {
    "pinecone": "https://gw.example/pinecone/x",
    "box": "https://gw.example/box/x",
    "exa": "https://gw.example/exa/x",
    "browserbase": "https://gw.example/browserbase/x",
    "vocalbridge": "https://gw.example/vocalbridge/x",
    "agentmail": "https://gw.example/agentmail/x",
}


def test_status_via_gateway():
    status = {c["name"]: c for c in connector_status(env={}, gateway_map=BASES)}
    for name in ("pinecone", "box", "exa", "browserbase", "vocal-bridge", "agentmail"):
        assert status[name]["enabled"] is True
        assert status[name]["via_gateway"] is True
        assert status[name]["connected_via"] == "gateway"
    assert "gw.example" not in str(status) or status["box"]["gateway_base_url"]


def test_exa_gateway_search_no_auth(monkeypatch):
    seen = {}

    def fake_post(url, **kw):
        seen["url"], seen["headers"] = url, kw.get("headers")
        return Resp({"results": [{"title": "Rain soon", "url": "https://x"}]})

    monkeypatch.setattr(httpx, "post", fake_post)
    exa = exa_search_from_env(env={}, gateway_map=BASES)
    hits = exa.search("weather", top_k=3)
    assert hits[0]["title"] == "Rain soon"
    assert seen["url"] == "https://gw.example/exa/x/search"
    assert "x-api-key" not in (seen["headers"] or {})


def test_pinecone_gateway_no_index_then_create(monkeypatch):
    def fake_get(url, **kw):
        assert "Api-Key" not in (kw.get("headers") or {})
        return Resp({"indexes": []})

    def fake_post(url, **kw):
        assert url == "https://gw.example/pinecone/x/indexes"
        return Resp({"name": "littlemuse"})

    monkeypatch.setattr(httpx, "get", fake_get)
    monkeypatch.setattr(httpx, "post", fake_post)
    from littlemuse.connectors import semantic_index_from_env

    idx = semantic_index_from_env(env={}, gateway_map=BASES)
    assert idx.via_gateway is True
    assert idx.list_indexes() == []
    assert idx.index_exists() is False
    assert idx.create_index()["name"] == "littlemuse"


def test_box_gateway_list_no_auth(monkeypatch):
    def fake_get(url, **kw):
        assert url == "https://gw.example/box/x/folders/0/items"
        assert "Authorization" not in (kw.get("headers") or {})
        return Resp({"entries": [{"name": "handbook.txt"}]})

    monkeypatch.setattr(httpx, "get", fake_get)
    from littlemuse.connectors import box_files_from_env

    box = box_files_from_env(env={}, gateway_map=BASES)
    assert box.list_files() == [{"name": "handbook.txt"}]


def test_browserbase_vocal_agentmail_gateway(monkeypatch):
    def fake_post(url, **kw):
        if url.endswith("/fetch"):
            return Resp({"url": kw["json"]["url"], "content": "hi"})
        if url.endswith("/calls/token"):
            return Resp({"token": "tok", "status": "ok"})
        return Resp({})

    def fake_get(url, **kw):
        if url.endswith("/inboxes"):
            return Resp({"inboxes": [{"email": "a@agentmail.example"}]})
        return Resp({"status": "ok"})

    monkeypatch.setattr(httpx, "post", fake_post)
    monkeypatch.setattr(httpx, "get", fake_get)
    from littlemuse.connectors import (
        agentmail_from_env, browserbase_from_env, vocal_bridge_from_env,
    )

    browser = browserbase_from_env(env={}, gateway_map=BASES)
    assert browser.fetch_page("https://example.com")["content"] == "hi"
    voice = vocal_bridge_from_env(env={}, gateway_map=BASES)
    assert voice.status()["status"] == "ok"
    assert voice.request_call_token()["token"] == "tok"
    mail = agentmail_from_env(env={}, gateway_map=BASES)
    assert mail.list_inboxes() == [{"email": "a@agentmail.example"}]


def test_gateway_preferred_over_key():
    # Discovery wins even when a key exists too.
    from littlemuse.connectors import exa_search_from_env as factory

    adapter = factory(env={"EXA_API_KEY": "k"}, gateway_map=BASES)
    assert adapter.via_gateway is True


def test_fakes_never_gateway():
    from littlemuse.connectors import (
        FakeAgentMail, FakeBoxFiles, FakeBrowserbase, FakeExaSearch,
        FakePineconeIndex, FakeVocalBridge,
    )

    assert FakePineconeIndex().via_gateway is False
    assert FakeBoxFiles().via_gateway is False
    assert FakeExaSearch().via_gateway is False
    assert FakeBrowserbase().via_gateway is False
    assert FakeVocalBridge().via_gateway is False
    assert FakeAgentMail().via_gateway is False
