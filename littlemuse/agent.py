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
    + "\nYou may call memory_search, memory_write, or remember_fact. Call a "
    "tool before answering questions about the household. Confirm saves in "
    "one short sentence."
)

TOOLS = [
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


def execute_tool(store, name: str, args: dict) -> str:
    """Run one tool against memory. Never raises; returns output text."""
    args = args or {}
    try:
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


def run_turn(message: str, client, store, *, decision: dict | None = None,
             max_steps: int = MAX_TOOL_STEPS) -> dict:
    """Run one chat turn with at most max_steps tool executions."""
    effort = (decision or {}).get("effort", "low")
    if effort not in EFFORTS:
        effort = "low"
    if (decision or {}).get("needs_tools") and len(message) > 80:
        effort = "medium"  # multi-step tool plans only; never max
    messages = [{"role": "system", "content": AGENT_SYSTEM}]
    context = _snippets(store, message)
    if context:
        messages.append({"role": "system", "content": context})
    messages.append({"role": "user", "content": message})

    cost = 0.0
    usage = {"input_tokens": 0, "cached_tokens": 0, "output_tokens": 0, "reasoning_tokens": 0}
    steps = 0
    tools_used: list = []
    mode = "full"
    content = ""
    with client.turn_scope():
        while True:
            res = client.chat(
                "chat", messages, effort=effort, max_output_tokens=1024, tools=TOOLS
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
                output = execute_tool(store, call["name"], call.get("arguments") or {})
                messages.append(
                    {"type": "function_call_output", "call_id": call["call_id"], "output": output}
                )
                tools_used.append(call["name"])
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


def handle_chat(message: str, client, store) -> dict:
    """Full chat path: route, then agent loop or direct call."""
    from .router import route

    decision = route(message, client)
    if decision["needs_tools"] or decision["intent"] in {"remember", "memory_query"}:
        result = run_turn(message, client, store, decision=decision)
        result["intent"] = decision["intent"]
        return result
    messages = [{"role": "system", "content": AGENT_SYSTEM}]
    context = _snippets(store, message)
    if context:
        messages.append({"role": "system", "content": context})
    messages.append({"role": "user", "content": message})
    with client.turn_scope():
        res = client.chat(
            "chat", messages, effort=decision.get("effort", "low"), max_output_tokens=1024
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
