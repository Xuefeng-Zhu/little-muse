"""Ember-only mode (opt-in): connectors backed by other AI models are off."""
from __future__ import annotations

import pytest

from littlemuse import connectors, voice


@pytest.fixture
def ember_only_on(monkeypatch):
    monkeypatch.setenv("LITTLEMUSE_EMBER_ONLY", "1")


def test_default_is_off(monkeypatch):
    monkeypatch.delenv("LITTLEMUSE_EMBER_ONLY", raising=False)
    assert connectors.ember_only() is False


@pytest.mark.parametrize("val,expected", [("0", False), ("false", False), ("off", False), ("1", True), ("yes", True)])
def test_env_switch(monkeypatch, val, expected):
    monkeypatch.setenv("LITTLEMUSE_EMBER_ONLY", val)
    assert connectors.ember_only() is expected


def test_non_ember_connectors_disabled(ember_only_on):
    env = {"PINECONE_API_KEY": "k", "EXA_API_KEY": "k", "VOCAL_BRIDGE_API_KEY": "k"}
    gw = {"pinecone": "http://gw/p", "exa": "http://gw/e", "vocal-bridge": "http://gw/v", "huggingface": "http://gw/h"}
    assert connectors.semantic_index_from_env(env, gw) is None
    assert connectors.exa_search_from_env(env, gw) is None
    assert connectors.vocal_bridge_from_env(env, gw) is None
    assert connectors.huggingface_whisper_from_env(env, gw) is None


def test_voice_token_refused(ember_only_on):
    with pytest.raises(voice.VoiceUnavailable):
        voice.request_voice_token("User", env={"VOCAL_BRIDGE_API_KEY": "k"}, gateway_map={"vocal-bridge": "http://gw/v"})


def test_connector_status_marks_blocked(ember_only_on):
    env = {"PINECONE_API_KEY": "k", "EXA_API_KEY": "k", "BOX_DEVELOPER_TOKEN": "k"}
    rows = {r["name"]: r for r in connectors.connector_status(env, {})}
    assert rows["pinecone"]["enabled"] is False and rows["pinecone"]["ember_only_disabled"] is True
    assert rows["exa"]["enabled"] is False
    assert rows["box"]["enabled"] is True and rows["box"]["ember_only_disabled"] is False


def test_settings_payload_reports_ember_only(ember_only_on, app_client):
    body = app_client.get("/api/user-settings").json()
    assert body["ember_only"] is True
    assert body["whisper_available"] is False
