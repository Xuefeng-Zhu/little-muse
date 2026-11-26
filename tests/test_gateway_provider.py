"""Auto provider selection + gateway Chat Completions fallback (fakes)."""
import pytest

import littlemuse.gateway as gw
from littlemuse.config import Settings
from littlemuse.ember_client import (
    EmberClient, EmberProvider, MockEmber, default_provider,
    describe_provider, resolve_provider_kind,
)


META = {"meta": "https://api.sprites.dev/v1/gateway/meta/abc"}


def _settings(tmp_path, provider="auto"):
    return Settings(
        data_dir=tmp_path / "d", db_path=tmp_path / "d" / "t.db",
        memory_dir=tmp_path / "d" / "m", provider=provider, daily_cap=100.0,
    )


def test_auto_prefers_gateway(tmp_path):
    gw.set_cache(META)
    s = _settings(tmp_path, "auto")
    assert resolve_provider_kind(s) == "gateway"
    p = default_provider(s)
    assert isinstance(p, EmberProvider) and p.via_gateway is True
    assert p.base_url == "https://api.sprites.dev/v1/gateway/meta/abc/v1"
    assert p.api_key and p.api_key  # dummy key for the SDK


def test_auto_real_then_mock(tmp_path, monkeypatch):
    gw.set_cache({})
    monkeypatch.setenv("META_API_KEY", "real-key")
    s = _settings(tmp_path, "auto")
    assert resolve_provider_kind(s) == "real"
    monkeypatch.delenv("META_API_KEY")
    assert resolve_provider_kind(s) == "mock"
    assert isinstance(default_provider(s), MockEmber)


def test_explicit_values(tmp_path, monkeypatch):
    monkeypatch.setenv("META_API_KEY", "k")
    assert resolve_provider_kind(_settings(tmp_path, "real")) == "real"
    assert resolve_provider_kind(_settings(tmp_path, "mock")) == "mock"
    gw.set_cache({})
    with pytest.raises(RuntimeError):
        default_provider(_settings(tmp_path, "gateway"))
    gw.set_cache(META)
    assert resolve_provider_kind(_settings(tmp_path, "gateway")) == "gateway"


def test_describe_provider_reports_display(tmp_path):
    gw.set_cache(META)
    r = describe_provider(_settings(tmp_path, "auto"))
    assert r["provider"] == "gateway"
    assert r["display"] == "Muse Ember via Fly gateway"
    assert r["gateway_available"] is True


# --- fake OpenAI SDK -----------------------------------------------------------

class FakeRoutingError(Exception):
    status_code = 403


class _Resp:
    def __init__(self, fail):
        self._fail = fail

    def create(self, **kwargs):
        if self._fail:
            raise FakeRoutingError("403 forbidden from gateway")
        out = type("O", (), {})()
        out.output_text = "gateway reply"
        out.output = []
        usage = type("U", (), {})()
        usage.input_tokens, usage.output_tokens = 10, 5
        usage.input_tokens_details = None
        usage.output_tokens_details = None
        out.usage = usage
        return out


class _ChatMsg:
    content = "chat reply"


class _ChatResp:
    choices = [type("C", (), {"message": _ChatMsg()})()]
    usage = None


class _Chat:
    def __init__(self, log):
        self._log = log

    def create(self, **kwargs):
        self._log.append(kwargs)
        r = _ChatResp()
        r.usage = type("U", (), {"prompt_tokens": 20, "completion_tokens": 4,
                                 "prompt_tokens_details": None,
                                 "completion_tokens_details": None})()
        return r


class FakeOpenAI:
    def __init__(self, base_url=None, api_key=None):
        self.base_url, self.api_key = base_url, api_key
        self.responses = _Resp(FakeOpenAI.fail_responses)
        self.chat = type("K", (), {"completions": _Chat(FakeOpenAI.chat_log)})()


FakeOpenAI.fail_responses = True
FakeOpenAI.chat_log = []


@pytest.fixture
def fake_sdk(monkeypatch):
    FakeOpenAI.chat_log = []
    import openai

    monkeypatch.setattr(openai, "OpenAI", FakeOpenAI)
    return FakeOpenAI


def test_gateway_responses_fallback_to_chat(tmp_path, fake_sdk):
    gw.set_cache(META)
    s = _settings(tmp_path, "auto")
    from littlemuse.ember_client import Ledger

    client = EmberClient(s, ledger=Ledger(s.db_path))
    with client.turn_scope():
        res = client.chat("chat", [{"role": "user", "content": "hi"}])
    assert res.text == "chat reply"
    assert res.api == "chat_completions"
    assert FakeOpenAI.chat_log and FakeOpenAI.chat_log[0]["model"] == "muse-ember-1.0"
    rows = client.ledger.recent(1)
    assert rows and "chat completions" in (rows[0]["error"] or "")


def test_streaming_fallback(tmp_path, fake_sdk, monkeypatch):
    gw.set_cache(META)
    FakeOpenAI.fail_responses = True
    s = _settings(tmp_path, "auto")
    from littlemuse.ember_client import Ledger

    client = EmberClient(s, ledger=Ledger(s.db_path))

    def _fake_chat_stream(self, model=None, messages=None, max_output_tokens=None,
                          tools=None, **kw):
        yield "chat "
        yield "stream"
        return type("R", (), {"text": "chat stream", "tool_calls": [],
                              "usage": {"input_tokens": 8, "cached_tokens": 0,
                                        "output_tokens": 3,
                                        "reasoning_tokens": 0}})()

    monkeypatch.setattr(EmberProvider, "_chat_stream_create", _fake_chat_stream)
    with client.turn_scope():
        gen = client.chat_stream("chat", [{"role": "user", "content": "hi"}])
        parts, result = [], None
        while True:
            try:
                parts.append(next(gen))
            except StopIteration as stop:
                result = stop.value
                break
    assert "".join(parts) == "chat stream"
    assert result.text == "chat stream"
    assert result.api == "chat_completions"


def test_direct_403_does_not_fallback(tmp_path, fake_sdk):
    gw.set_cache({})
    s = _settings(tmp_path, "real")
    import os

    os.environ["META_API_KEY"] = "k"
    from littlemuse.ember_client import Ledger

    client = EmberClient(s, ledger=Ledger(s.db_path), provider=default_provider(s))
    with pytest.raises(FakeRoutingError):
        client.chat("chat", [{"role": "user", "content": "hi"}])
    assert FakeOpenAI.chat_log == []
