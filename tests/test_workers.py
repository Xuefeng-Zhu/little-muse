"""Delegate: parallel fan-out, caps, ledger feature, stream progress."""
import asyncio

from littlemuse.agent import run_turn, run_turn_stream
from littlemuse.workers import MAX_WORKERS, WORKER_PER_TASK_CAP, run_workers


def test_delegate_fanout_and_merge(client, ledger, mock):
    calls_before = mock.calls
    outcome = run_workers(
        client, ["Plan Monday meals", "Plan Tuesday meals"], bucket="dev"
    )
    assert len(outcome["workers"]) == 2
    assert "[worker 0]" in outcome["text"] and "[worker 1]" in outcome["text"]
    assert mock.calls == calls_before + 2
    assert mock.last["effort"] == "low"
    assert mock.last["max_output_tokens"] == 512
    # worker spend recorded under feature "worker"
    per_feature = ledger.spent_by_feature()
    assert "worker" in per_feature
    assert per_feature["worker"]["calls"] == 2
    assert per_feature["worker"]["spent"] == outcome["cost_usd"]


def test_delegate_caps_at_three(client, mock):
    outcome = run_workers(client, [f"task {i}" for i in range(7)])
    assert len(outcome["workers"]) == MAX_WORKERS
    assert "at most 3 workers" in outcome["text"]
    assert mock.calls == MAX_WORKERS


def test_delegate_empty_tasks(client, mock):
    outcome = run_workers(client, [])
    assert outcome["workers"] == [] and outcome["cost_usd"] == 0.0
    assert mock.calls == 0


def test_delegate_over_cap_task_is_skipped_without_model(client, mock):
    huge = "word " * 200_000  # beyond per-task cap and 150K refusal
    calls_before = mock.calls
    outcome = run_workers(client, [huge, "a tiny task"])
    assert outcome["workers"][0]["error"] == "over_cap"
    assert mock.calls == calls_before + 1  # only the tiny task ran
    assert "over per-task cap" in outcome["workers"][0]["text"]


def test_delegate_progress_events(client):
    events = []
    run_workers(client, ["one", "two"], on_progress=events.append)
    started = [e for e in events if e["status"] == "started"]
    done = [e for e in events if e["status"] == "done"]
    assert len(started) == 2 and len(done) == 2
    assert {e["index"] for e in started} == {0, 1}


def test_delegate_tool_via_agent_loop(client, store):
    result = run_turn("delegate meal planning in parallel", client, store)
    assert "delegate" in result["tools_used"]
    assert "workers finished" in result["content"].lower()
    assert "[worker" not in result["content"]  # no worker internals in the bubble
    # ledger holds the worker feature rows alongside the main loop
    assert "worker" in client.ledger.spent_by_feature()


def test_worker_events_streamed_in_sse(app_client):
    chat = app_client.post("/api/chats", json={"name": "Workers"}).json()
    r = app_client.post(
        f"/api/chats/{chat['id']}/stream",
        json={"message": "delegate trip packing in parallel"},
    )
    assert r.status_code == 200
    assert '"worker"' in r.text  # progress events present in the stream
    assert '"started"' in r.text and '"done"' in r.text


def test_stream_yields_worker_dicts(client, store):
    stream = run_turn_stream(
        "delegate meal planning in parallel", client, store,
        decision={"intent": "delegate", "needs_tools": True, "effort": "low"},
    )
    items = []
    try:
        while True:
            items.append(next(stream))
    except StopIteration as stop:
        result = stop.value
    worker_events = [i for i in items if isinstance(i, dict)]
    assert worker_events, "expected worker progress events"
    assert all(e["status"] in ("started", "done", "error") for e in worker_events)
    assert result["tools_used"] == ["delegate"]


def test_run_workers_inside_running_loop(client, mock):
    async def go():
        return await asyncio.to_thread(run_workers, client, ["a", "b"])

    outcome = asyncio.run(go())
    assert len(outcome["workers"]) == 2
