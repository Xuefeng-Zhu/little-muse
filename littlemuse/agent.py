"""Agent loop with Ember tool calling (M1). Max 6 tool steps per turn.

Tools: memory_search, memory_write, remember_fact. Each model call goes
through EmberClient (caps, ledger, per-turn budget, terse mode). The stable
prefix is first, then retrieved memory snippets, then the user turn — so the
prompt cache sees identical bytes for the prefix on every call.
"""
from __future__ import annotations

import json

from .ember_client import EFFORTS, STABLE_PREFIX

MAX_TOOL_STEPS = 6
AGENT_SYSTEM = (
    STABLE_PREFIX
    + "\nYou may call reminder_create, task_create, automation_create, "
    "reminder_list, reminder_cancel, email_draft, memory_search, memory_write, "
    "or remember_fact. Call a tool before answering questions about the "
    "household. Confirm saves in one short sentence. Email drafts are never "
    "sent directly; they become approval cards."
)

TOOLS = [
    {
        "type": "function",
        "name": "reminder_create",
        "description": "Create a reminder. Once: run_at ISO timestamp. Recurring: schedule_kind daily/weekly/cron with time_of_day, weekday, or cron instead.",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "message": {"type": ["string", "null"]},
                "run_at": {"type": ["string", "null"]},
                "schedule_kind": {
                    "type": ["string", "null"],
                    "enum": ["once", "daily", "weekly", "cron", None],
                },
                "time_of_day": {"type": ["string", "null"]},
                "weekday": {"type": ["integer", "null"]},
                "cron": {"type": ["string", "null"]},
            },
            # strict mode requires every property key to be listed
            "required": [
                "title", "message", "run_at", "schedule_kind",
                "time_of_day", "weekday", "cron",
            ],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "task_create",
        "description": "Create a recurring task (same schedule fields as reminder_create).",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "message": {"type": ["string", "null"]},
                "run_at": {"type": ["string", "null"]},
                "schedule_kind": {
                    "type": ["string", "null"],
                    "enum": ["once", "daily", "weekly", "cron", None],
                },
                "time_of_day": {"type": ["string", "null"]},
                "weekday": {"type": ["integer", "null"]},
                "cron": {"type": ["string", "null"]},
            },
            "required": [
                "title", "message", "run_at", "schedule_kind",
                "time_of_day", "weekday", "cron",
            ],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "automation_create",
        "description": "Create an automation: a saved prompt run on a schedule under the automation budget bucket.",
        "parameters": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "prompt": {"type": "string"},
                "schedule_kind": {
                    "type": ["string", "null"],
                    "enum": ["daily", "weekly", "cron", None],
                },
                "time_of_day": {"type": ["string", "null"]},
                "weekday": {"type": ["integer", "null"]},
                "cron": {"type": ["string", "null"]},
            },
            "required": [
                "title", "prompt", "schedule_kind", "time_of_day", "weekday", "cron",
            ],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "reminder_list",
        "description": "List reminders, tasks, and automations with their next run times.",
        "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        "strict": True,
    },
    {
        "type": "function",
        "name": "reminder_cancel",
        "description": "Cancel a reminder, task, or automation by id.",
        "parameters": {
            "type": "object",
            "properties": {"id": {"type": "integer"}},
            "required": ["id"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "email_draft",
        "description": "Draft an email. It is saved as an approval card and is never sent without the user's approval.",
        "parameters": {
            "type": "object",
            "properties": {
                "to": {"type": "string"},
                "subject": {"type": "string"},
                "body": {"type": "string"},
            },
            "required": ["to", "subject", "body"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "memory_search",
        "description": "Search household Markdown memory (local BM25) for a query.",
        "parameters": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "memory_write",
        "description": "Write a Markdown file under data/memory (relative path).",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string"},
                "content": {"type": "string"},
            },
            "required": ["path", "content"],
            "additionalProperties": False,
        },
        "strict": True,
    },
    {
        "type": "function",
        "name": "remember_fact",
        "description": "Save a durable fact to USER.md under ## Facts.",
        "parameters": {
            "type": "object",
            "properties": {"fact": {"type": "string"}},
            "required": ["fact"],
            "additionalProperties": False,
        },
        "strict": True,
    },
]


def execute_tool(store, name: str, args: dict, *, scheduler=None, approvals=None) -> str:
    """Run one tool. Never raises; returns output text."""
    args = args or {}
    try:
        if name in ("reminder_create", "task_create", "automation_create"):
            if scheduler is None:
                return "Error running scheduler tool: scheduler is not available."
            kind = {"reminder_create": "reminder", "task_create": "task",
                    "automation_create": "automation"}[name]
            if name == "automation_create":
                item = scheduler.create(
                    "automation",
                    title=str(args.get("title") or ""),
                    body=str(args.get("prompt") or ""),
                    schedule_kind=str(args.get("schedule_kind") or "daily"),
                    time_of_day=args.get("time_of_day"),
                    weekday=args.get("weekday"),
                    cron=args.get("cron"),
                )
                return (
                    f"Created automation #{item['id']}: {item['title']} "
                    f"({item['schedule_kind']})."
                )
            item = scheduler.create(
                kind,
                title=str(args.get("title") or ""),
                body=str(args.get("message") or ""),
                schedule_kind=str(args.get("schedule_kind") or "once"),
                run_at=args.get("run_at"),
                time_of_day=args.get("time_of_day"),
                weekday=args.get("weekday"),
                cron=args.get("cron"),
            )
            return (
                f"Created {kind} #{item['id']}: {item['title']} "
                f"(next run {item['next_run']})."
            )
        if name == "reminder_list":
            if scheduler is None:
                return "Error listing reminders: scheduler is not available."
            items = scheduler.list_items()
            if not items:
                return "No reminders, tasks, or automations yet."
            return "\n".join(
                f"#{i['id']} [{i['kind']}/{i['status']}] {i['title']} "
                f"next={i['next_run']}"
                for i in items
            )
        if name == "reminder_cancel":
            if scheduler is None:
                return "Error cancelling: scheduler is not available."
            cancelled = scheduler.cancel(int(args.get("id", 0)))
            if cancelled is None:
                return f"No active item with id {args.get('id')}."
            return f"Cancelled #{cancelled['id']}: {cancelled['title']}."
        if name == "email_draft":
            if approvals is None:
                return "Error drafting email: approvals are not available."
            approval = approvals.propose(
                "email_draft",
                title=str(args.get("subject", "Email draft")),
                payload={
                    "to": str(args.get("to", "")),
                    "subject": str(args.get("subject", "")),
                    "body": str(args.get("body", "")),
                },
            )
            return (
                f"Drafted email. It is approval #{approval['id']} and needs your "
                "approval before it goes to the outbox — nothing was sent."
            )
        if name == "memory_search":
            results = store.search(str(args.get("query", "")), top_k=4)
            if not results:
                return "No matching memory found."
            return "\n".join(f"[{r['path']}] {r['snippet']}" for r in results)
        if name == "memory_write":
            rel = store.write(str(args.get("path", "")), str(args.get("content", "")))
            return f"Wrote {rel}."
        if name == "remember_fact":
            rel = store.remember(str(args.get("fact", "")))
            return f"Saved fact to {rel}."
        return f"Unknown tool: {name}"
    except Exception as exc:  # tool errors are reported to the model, not fatal
        return f"Error running {name}: {exc}"


def _snippets(store, message: str) -> str:
    try:
        results = store.search(message, top_k=4)
    except Exception:
        return ""
    if not results:
        return ""
    return "Memory context (local retrieval):\n" + "\n".join(
        f"[{r['path']}] {r['snippet']}" for r in results
    )


def _effort_for(message: str, decision: dict | None) -> str:
    effort = (decision or {}).get("effort", "low")
    if effort not in EFFORTS:
        effort = "low"
    if (decision or {}).get("needs_tools") and len(message) > 80:
        effort = "medium"  # multi-step tool plans only; never max
    return effort


def _base_messages(store, message: str, history: list | None) -> list:
    messages = [{"role": "system", "content": AGENT_SYSTEM}]
    context = _snippets(store, message)
    if context:
        messages.append({"role": "system", "content": context})
    for item in history or []:
        messages.append({"role": item["role"], "content": item["content"]})
    messages.append({"role": "user", "content": message})
    return messages


def _fold_result(content: str, cost: float, usage: dict, tools_used: list,
                 mode: str) -> dict:
    return {
        "content": content,
        "cost_usd": cost,
        "usage": usage,
        "cache_hit_pct": (100.0 * usage["cached_tokens"] / usage["input_tokens"])
        if usage["input_tokens"]
        else 0.0,
        "steps": len(tools_used),
        "tools_used": tools_used,
        "mode": mode,
    }


def run_turn(message: str, client, store, *, decision: dict | None = None,
             max_steps: int = MAX_TOOL_STEPS, history: list | None = None,
             scheduler=None, approvals=None, bucket: str | None = None) -> dict:
    """Run one chat turn with at most max_steps tool executions."""
    effort = _effort_for(message, decision)
    messages = _base_messages(store, message, history)

    cost = 0.0
    usage = {"input_tokens": 0, "cached_tokens": 0, "output_tokens": 0, "reasoning_tokens": 0}
    steps = 0
    tools_used: list = []
    mode = "full"
    content = ""
    with client.turn_scope():
        while True:
            res = client.chat(
                "chat", messages, effort=effort, max_output_tokens=1024,
                tools=TOOLS, bucket=bucket,
            )
            cost += res.cost_usd
            for key in usage:
                usage[key] += int(res.usage.get(key, 0))
            mode = res.mode
            if not res.tool_calls:
                content = res.text
                break
            steps += 1
            if steps > max_steps:
                content = (
                    "I hit the 6 tool-step limit for this turn, so I stopped "
                    "there to protect the budget. Here's what I can summarize "
                    "from what I already found."
                )
                break
            for call in res.tool_calls:
                messages.append(
                    {
                        "type": "function_call",
                        "call_id": call["call_id"],
                        "name": call["name"],
                        "arguments": json.dumps(call.get("arguments") or {}),
                    }
                )
                output = execute_tool(
                    store, call["name"], call.get("arguments") or {},
                    scheduler=scheduler, approvals=approvals,
                )
                messages.append(
                    {"type": "function_call_output", "call_id": call["call_id"], "output": output}
                )
                tools_used.append(call["name"])
    return _fold_result(content, cost, usage, tools_used, mode)


def run_turn_stream(message: str, client, store, *, decision: dict | None = None,
                    max_steps: int = MAX_TOOL_STEPS, history: list | None = None,
                    scheduler=None, approvals=None, bucket: str | None = None):
    """Streaming twin of run_turn: yields text deltas, returns the result dict.

    Every model call streams through EmberClient.chat_stream (same caps);
    tool calls arrive with each step's final ChatResult."""
    effort = _effort_for(message, decision)
    messages = _base_messages(store, message, history)
    cost = 0.0
    usage = {"input_tokens": 0, "cached_tokens": 0, "output_tokens": 0, "reasoning_tokens": 0}
    steps = 0
    tools_used: list = []
    mode = "full"
    content = ""
    with client.turn_scope():
        while True:
            stream = client.chat_stream(
                "chat", messages, effort=effort, max_output_tokens=1024,
                tools=TOOLS, bucket=bucket,
            )
            res = None
            while True:
                try:
                    delta = next(stream)
                except StopIteration as stop:
                    res = stop.value
                    break
                yield delta
            cost += res.cost_usd
            for key in usage:
                usage[key] += int(res.usage.get(key, 0))
            mode = res.mode
            if not res.tool_calls:
                content = res.text
                break
            steps += 1
            if steps > max_steps:
                content = (
                    "I hit the 6 tool-step limit for this turn, so I stopped "
                    "there to protect the budget. Here's what I can summarize "
                    "from what I already found."
                )
                break
            for call in res.tool_calls:
                messages.append(
                    {
                        "type": "function_call",
                        "call_id": call["call_id"],
                        "name": call["name"],
                        "arguments": json.dumps(call.get("arguments") or {}),
                    }
                )
                output = execute_tool(
                    store, call["name"], call.get("arguments") or {},
                    scheduler=scheduler, approvals=approvals,
                )
                messages.append(
                    {"type": "function_call_output", "call_id": call["call_id"], "output": output}
                )
                tools_used.append(call["name"])
    return _fold_result(content, cost, usage, tools_used, mode)


def handle_chat(message: str, client, store, *, decision: dict | None = None,
                history: list | None = None, scheduler=None, approvals=None,
                bucket: str | None = None) -> dict:
    """Full chat path: route, then agent loop or direct call."""
    from .router import route

    decision = decision or route(message, client)
    if decision["needs_tools"] or decision["intent"] in {"remember", "memory_query"}:
        result = run_turn(
            message, client, store, decision=decision, history=history,
            scheduler=scheduler, approvals=approvals, bucket=bucket,
        )
        result["intent"] = decision["intent"]
        return result
    messages = _base_messages(store, message, history)
    with client.turn_scope():
        res = client.chat(
            "chat", messages, effort=decision.get("effort", "low"),
            max_output_tokens=1024, bucket=bucket,
        )
    return {
        "content": res.text,
        "cost_usd": res.cost_usd,
        "usage": res.usage,
        "cache_hit_pct": res.cache_hit_pct,
        "steps": 0,
        "tools_used": [],
        "mode": res.mode,
        "intent": decision["intent"],
    }
