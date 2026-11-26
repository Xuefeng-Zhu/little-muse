"""Parallel Ember workers (M3): the agent's `delegate` tool.

Each sub-task is one independent Ember call at effort `low`, run
concurrently via asyncio (``asyncio.to_thread`` per worker). Every worker:

- goes through the same EmberClient choke point (caps, ledger, 150K
  refusal), under feature ``"worker"`` so spend is visible in the budget;
- gets its own small pre-flight cap (``WORKER_PER_TASK_CAP``) and a small
  ``max_output_tokens`` — one runaway worker can't eat the turn;
- reports progress through ``on_progress`` ({status: started|done,
  task, text}) so the chat stream can show workers' progress live.

Results merge in task order into one summary for the main loop.
"""
from __future__ import annotations

import asyncio

from .ember_client import STABLE_PREFIX, BudgetRefused, estimate_cost, estimate_tokens

MAX_WORKERS = 3
WORKER_SYSTEM = (
    STABLE_PREFIX
    + "\nYou are a focused worker. Answer ONLY the assigned sub-task, briefly "
    "(under 150 words). Return just the result text, no preamble."
)
WORKER_PER_TASK_CAP = 0.002  # worst-case $ per worker, checked before the call
WORKER_MAX_OUTPUT = 512


def _run_one(client, task: str, index: int, on_progress, bucket: str | None) -> dict:
    if on_progress:
        on_progress({"status": "started", "index": index, "task": task})
    est = estimate_cost(estimate_tokens(task) + estimate_tokens(WORKER_SYSTEM),
                        WORKER_MAX_OUTPUT)
    if est > WORKER_PER_TASK_CAP:
        note = f"worker {index} skipped: sub-task estimate ${est:.4f} over per-task cap"
        if on_progress:
            on_progress({"status": "error", "index": index, "task": task, "text": note})
        return {"index": index, "task": task, "text": note, "cost_usd": 0.0,
                "usage": {}, "error": "over_cap"}
    try:
        res = client.chat(
            "worker",
            [
                {"role": "system", "content": WORKER_SYSTEM},
                {"role": "user", "content": task},
            ],
            effort="low",
            max_output_tokens=WORKER_MAX_OUTPUT,
            bucket=bucket,
        )
        if on_progress:
            on_progress({"status": "done", "index": index, "task": task,
                         "text": res.text})
        return {"index": index, "task": task, "text": res.text,
                "cost_usd": res.cost_usd, "usage": res.usage, "error": None}
    except BudgetRefused as exc:
        note = f"worker {index} refused ({exc.reason}); budget protected."
        if on_progress:
            on_progress({"status": "error", "index": index, "task": task, "text": note})
        return {"index": index, "task": task, "text": note, "cost_usd": 0.0,
                "usage": {}, "error": exc.reason}


async def _delegate_async(client, tasks, on_progress, bucket) -> list:
    return await asyncio.gather(
        *(
            asyncio.to_thread(_run_one, client, task, i, on_progress, bucket)
            for i, task in enumerate(tasks)
        )
    )


def run_workers(client, tasks: list, *, on_progress=None,
                bucket: str | None = None) -> dict:
    """Run up to MAX_WORKERS sub-tasks in parallel; merge results in order.

    Never raises for worker failures: a refused/failed worker contributes
    a one-line note, and the merge still returns."""
    clean = [str(t).strip() for t in (tasks or []) if str(t).strip()]
    if not clean:
        return {"text": "No sub-tasks were given to the workers.",
                "workers": [], "cost_usd": 0.0, "usage": {}}
    truncated = len(clean) > MAX_WORKERS
    clean = clean[:MAX_WORKERS]
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        results = asyncio.run(_delegate_async(client, clean, on_progress, bucket))
    else:
        # Inside a running loop (not the case for sync FastAPI endpoints):
        # run in a fresh thread so asyncio.run is legal.
        import threading

        holder: dict = {}

        def _target():
            holder["results"] = asyncio.run(
                _delegate_async(client, clean, on_progress, bucket)
            )

        thread = threading.Thread(target=_target)
        thread.start()
        thread.join()
        results = holder.get("results", [])
    usage = {"input_tokens": 0, "cached_tokens": 0, "output_tokens": 0,
             "reasoning_tokens": 0}
    cost = 0.0
    parts = []
    for r in results:
        for key in usage:
            usage[key] += int((r.get("usage") or {}).get(key, 0))
        cost += float(r.get("cost_usd") or 0.0)
        parts.append(f"[worker {r['index']}] {r.get('text', '')}")
    if truncated:
        parts.append("(Additional sub-tasks were dropped: at most 3 workers at once.)")
    return {"text": "\n".join(parts), "workers": list(results),
            "cost_usd": cost, "usage": usage}
