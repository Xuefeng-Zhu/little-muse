"""Streaming: SSE over MockEmber + Responses API path share caps/ledger."""
import json

import pytest

from littlemuse.agent import run_turn_stream
from littlemuse.ember_client import BudgetRefused

MESSAGES = [{"role": "system", "content": "prefix"},
            {"role": "user", "content": "What is Mia allergic to?"}]


def test_stream_deltas_join_to_full_text(client, mock):
    stream = client.chat_stream("chat", MESSAGES, effort="low", max_output_tokens=256)
    deltas, result = [], None
    try:
        while True:
            deltas.append(next(stream))
    except StopIteration as stop:
        result = stop.value
    assert "".join(deltas) == result.text
    assert result.cost_usd > 0
    # exactly one ledger row for the whole stream
    rows = [r for r in client.ledger.recent(5) if r["status"] == "ok"]
    assert len(rows) == 1
    assert rows[0]["feature"] == "chat"
    # cache params still set per call
    assert mock.last["prompt_cache_key"] == "littlemuse-chat-v1"
    assert mock.last["effort"] == "low"


def test_stream_uses_same_effort_rules(client, mock):
    stream = client.chat_stream("chat", MESSAGES, effort="low", max_output_tokens=256)
    try:
        while True:
            next(stream)
    except StopIteration:
        pass
    assert mock.last["effort"] == "low"


def test_stream_refusal_is_eager_and_free(settings):
    settings.per_turn_cap = 0.0001
    from littlemuse.ember_client import EmberClient, MockEmber
    c = EmberClient(settings, provider=MockEmber())
    with c.turn_scope():
        with pytest.raises(BudgetRefused):
            c.chat_stream("chat", [{"role": "user", "content": "hello"}], max_output_tokens=1024)
    assert c.provider.calls == 0


def test_streaming_agent_turn_with_tool(client, store, scheduler_store, approval_store):
    stream = run_turn_stream(
        "Remember that I like oat milk", client, store,
        decision={"intent": "remember", "needs_tools": True, "effort": "minimal"},
        scheduler=scheduler_store, approvals=approval_store,
    )
    deltas = []
    try:
        while True:
            deltas.append(next(stream))
    except StopIteration as stop:
        result = stop.value
    assert "".join(deltas) == result["content"]
    assert result["tools_used"] == ["remember_fact"]
    assert "oat milk" in store.read("USER.md")


def _parse_sse(body: str) -> list:
    events = []
    for line in body.split("\n"):
        line = line.strip()
        if line.startswith("data:"):
            events.append(json.loads(line[len("data:"):]))
    return events


def test_sse_endpoint(app_client):
    chat = app_client.post("/api/chats", json={"name": "Stream"}).json()
    r = app_client.post(f"/api/chats/{chat['id']}/stream",
                        json={"message": "What is Mia allergic to?"})
    assert r.status_code == 200
    assert "text/event-stream" in (r.headers.get("content-type") or "")
    events = _parse_sse(r.text)
    deltas = [e["text"] for e in events if e.get("type") == "delta"]
    assert deltas, "expected streamed deltas"
    done = [e for e in events if e.get("type") == "done"]
    assert len(done) == 1
    assert "peanut" in done[0]["result"]["content"].lower()
    assert "".join(deltas) == done[0]["result"]["content"]
    # persisted
    detail = app_client.get(f"/api/chats/{chat['id']}").json()
    assert detail["messages"][-1]["role"] == "assistant"
    # timeline got the chat event
    kinds = [e["kind"] for e in app_client.get("/api/timeline").json()["events"]]
    assert "chat" in kinds


def test_interim_text_becomes_thinking_not_duplicated(client, mock, store, scheduler_store, approval_store):
    """Fake provider that mimics the real Responses stream: text before a tool call."""
    from littlemuse.ember_client import ProviderResult, estimate_tokens

    class FakeStreamingProvider:
        def __init__(self):
            self.calls = 0
            self.last = {}

        def create(self, *, model, messages, effort, max_output_tokens, tools=None, **kw):
            self.calls += 1
            raise AssertionError("create should not be called; stream path used")

        def stream_create(self, *, model, messages, effort, max_output_tokens, tools=None, **kw):
            self.calls += 1
            self.last = {"model": model, "effort": effort}
            if self.calls >= 2:
                # Final step: after tool output, answer only.
                final = "Peanuts — Mia has a peanut allergy."
                words = final.split(" ")
                for i in range(0, len(words), 2):
                    chunk = " ".join(words[i:i + 2])
                    if i + 2 < len(words):
                        chunk += " "
                    yield chunk
                inp = estimate_tokens(messages)
                return ProviderResult(
                    text=final,
                    tool_calls=[],
                    usage={"input_tokens": inp, "cached_tokens": 0, "output_tokens": 10, "reasoning_tokens": 0},
                )
            else:
                # First step: interim text streamed before the tool call, mimicking real Responses.
                interim = "Peanuts — I'll confirm that from household memory."
                # Stream it word-by-word like the real provider would.
                for w in interim.split(" "):
                    yield w + " "
                # Then complete with a tool call (stream_create return carries tool_calls).
                # The yielded interim text is already yielded; the tool call arrives at completion.
                return ProviderResult(
                    text=interim,  # interim text is still part of this ProviderResult.text
                    tool_calls=[{"call_id": "call_fake_1", "name": "memory_search", "arguments": {"query": "peanut allergy"}}],
                    usage={"input_tokens": estimate_tokens(messages), "cached_tokens": 0, "output_tokens": 10, "reasoning_tokens": 0},
                )

    from littlemuse.ember_client import EmberClient
    fake = FakeStreamingProvider()
    c2 = EmberClient(client.settings, ledger=client.ledger, provider=fake)
    stream = run_turn_stream(
        "What is Mia allergic to?", c2, store,
        decision={"intent": "memory_query", "needs_tools": True, "effort": "minimal"},
        scheduler=scheduler_store, approvals=approval_store,
    )
    events = []
    result = None
    try:
        while True:
            events.append(next(stream))
    except StopIteration as stop:
        result = stop.value

    thinking = [e["text"] for e in events if isinstance(e, dict) and e.get("type") == "thinking"]
    deltas = [e for e in events if isinstance(e, str)]

    # Interim text must appear as thinking, not as delta.
    assert thinking, "expected at least one thinking event for interim text"
    assert any("I'll confirm" in t for t in thinking)
    # Final deltas joined must be ONLY the final answer (no duplication of interim).
    assert "".join(deltas) == "Peanuts — Mia has a peanut allergy."
    assert "I'll confirm" not in "".join(deltas)
    # Persisted content is only final text.
    assert result["content"] == "Peanuts — Mia has a peanut allergy."
    assert "I'll confirm" not in result["content"]
    assert result["tools_used"] == ["memory_search"]
