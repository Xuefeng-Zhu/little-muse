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
