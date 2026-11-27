"""Voice mode tests: fake gateway only, no live calls (no network).

Covers: token proxy (gateway discovery + 503 when missing + no token
logging), voice-turn formatting + addendum + via=voice saves, and the
voice call record round-trip.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from littlemuse import gateway, voice
from littlemuse.app import create_app
from littlemuse.chats import ChatStore
from littlemuse.voice import (
    MISSING_MESSAGE, VOICE_SYSTEM_ADDENDUM, VoiceUnavailable,
    format_voice_reply, request_voice_token,
)


# --- token proxy -------------------------------------------------------

def test_token_via_gateway_fake(monkeypatch):
    gateway.set_cache({"vocalbridge": "https://api.sprites.dev/v1/gateway/vocalbridge/conn-1"})
    seen = {}

    def fake_fetch(url, participant_name, api_key=""):
        seen["url"] = url
        seen["participant_name"] = participant_name
        seen["api_key"] = api_key
        return {"livekit_url": "wss://x", "token": "tok",
                "room_name": "r1", "participant_identity": "u1"}

    monkeypatch.setattr(voice, "_fetch_token", fake_fetch)
    out = request_voice_token("User")
    assert out["token"] == "tok"
    assert seen["url"] == "https://api.sprites.dev/v1/gateway/vocalbridge/conn-1/api/v1/token"
    assert seen["participant_name"] == "User"
    assert seen["api_key"] == ""  # gateway injects credentials: no auth header


def test_token_missing_connector(monkeypatch):
    gateway.set_cache({})
    monkeypatch.delenv("VOCAL_BRIDGE_API_KEY", raising=False)

    def fake_fetch(url, participant_name, api_key=""):
        raise AssertionError("must not fetch without a connection")

    monkeypatch.setattr(voice, "_fetch_token", fake_fetch)
    with pytest.raises(VoiceUnavailable) as exc:
        request_voice_token("User")
    assert "Vocal Bridge" in str(exc.value)


# --- formatting ----------------------------------------------------------

@pytest.mark.parametrize("raw,expected", [
    ("Hello **there**. How are you?", "Hello there. How are you?"),
    ("# Title\n- one\n- two\n- three", "one two three"),
    ("1. first\n2. second", "first second"),
    ("One. Two. Three. Four.", "One. Two. Three."),
    ("**Bold** `code` and # hash", "Bold code and  hash"),
    ("", ""),
])
def test_format_voice_reply(raw, expected):
    assert format_voice_reply(raw) == " ".join(expected.split())


# --- HTTP endpoints ------------------------------------------------...

@pytest.fixture
def api_client(settings, client, store):
    app = create_app(settings, client=client, store=store)
    return TestClient(app)


def test_token_endpoint_503_no_store(api_client, monkeypatch):
    gateway.set_cache({})
    monkeypatch.delenv("VOCAL_BRIDGE_API_KEY", raising=False)
    res = api_client.post("/api/voice/token", json={"participant_name": "User"})
    assert res.status_code == 503
    assert res.headers.get("cache-control") == "no-store"
    assert "Vocal Bridge" in res.json()["error"]


def test_token_endpoint_passthrough(api_client, monkeypatch, caplog):
    gateway.set_cache({"vocalbridge": "https://api.sprites.dev/v1/gateway/vocalbridge/conn-9"})

    def fake_fetch(url, participant_name, api_key=""):
        return {"livekit_url": "wss://x", "token": "secret-tok",
                "room_name": "r", "participant_identity": "u"}

    monkeypatch.setattr(voice, "_fetch_token", fake_fetch)
    res = api_client.post("/api/voice/token", json={"participant_name": "User"})
    assert res.status_code == 200
    assert res.headers.get("cache-control") == "no-store"
    assert res.json()["token"] == "secret-tok"
    assert "secret-tok" not in caplog.text  # token never logged


def test_voice_turn_saves_via_voice(api_client, chat_store):
    chat = chat_store.ensure_main()
    res = api_client.post("/api/voice/turn",
                          json={"chat_id": chat["id"], "text": "What should we cook?"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["text"]
    assert "cost_usd" in body
    # Spoken formatting: no markdown, at most 3 sentences.
    assert "**" not in body["text"] and "#" not in body["text"]
    assert len([s for s in body["text"].split(". ") if s.strip()]) <= 3
    msgs = chat_store.messages(chat["id"])
    assert len(msgs) == 2
    assert all(m["via"] == "voice" for m in msgs)
    assert msgs[1]["content"] == body["text"]


def test_voice_turn_addendum_reaches_model(api_client, mock, chat_store):
    chat = chat_store.ensure_main()
    api_client.post("/api/voice/turn",
                    json={"chat_id": chat["id"], "text": "Tell me a short story."})
    # The addendum is a system message in the last model call.
    last_messages = mock.history[-1]["messages"]
    assert any(VOICE_SYSTEM_ADDENDUM.strip()[:12] in str(m.get("content", ""))
               for m in last_messages if m.get("role") == "system")


def test_voice_call_record_roundtrip(api_client, chat_store):
    chat = chat_store.ensure_main()
    res = api_client.post("/api/voice/calls", json={
        "chat_id": chat["id"], "started_at": 1700000000.0,
        "duration_sec": 134.0, "cost_usd": 0.0012,
        "captions": [{"role": "user", "text": "hi"}, {"role": "agent", "text": "hello"}],
    })
    assert res.status_code == 200, res.text
    listed = api_client.get("/api/voice/calls", params={"chat_id": chat["id"]})
    assert listed.status_code == 200
    calls = listed.json()["calls"]
    assert len(calls) == 1 and calls[0]["duration_sec"] == 134.0


def test_via_column_migrates_existing_db(settings):
    # An old DB without the `via` column still opens and writes via="voice".
    import sqlite3

    settings.db_path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(settings.db_path))
    con.executescript(
        "CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT,"
        " name TEXT NOT NULL, is_main INTEGER NOT NULL DEFAULT 0,"
        " archived INTEGER NOT NULL DEFAULT 0, summary TEXT NOT NULL DEFAULT '',"
        " created REAL NOT NULL, updated REAL NOT NULL);"
        "CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT,"
        " chat_id INTEGER NOT NULL REFERENCES chats(id),"
        " role TEXT NOT NULL, content TEXT NOT NULL, ts REAL NOT NULL);"
    )
    con.execute("INSERT INTO chats (name, is_main, created, updated) VALUES ('Main chat', 1, 1.0, 1.0)")
    con.commit()
    con.close()
    store = ChatStore(settings.db_path)
    chat = store.ensure_main()
    msg = store.add_message(chat["id"], "user", "hi", via="voice")
    assert msg["via"] == "voice"
    assert store.messages(chat["id"])[-1]["via"] == "voice"
