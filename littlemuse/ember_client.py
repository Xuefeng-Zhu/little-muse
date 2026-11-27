"""ember_client: the single choke point for every model call (M1).

All model traffic goes through EmberClient: pricing, pre-flight cost
estimates, budget caps, graceful degradation (full -> terse -> read-only),
and the SQLite spend ledger. There is no other place in the product that
talks to a model.

Model: muse-ember-1.0 via the OpenAI-compatible Responses API
(base_url https://api.meta.ai/v1, key from META_API_KEY; the key is never
logged or printed). Every call sets reasoning effort explicitly
(minimal/low/medium — never max), max_output_tokens, a per-feature
prompt_cache_key, and prompt_cache_retention "24h".
"""
from __future__ import annotations

import contextvars
import json
import os
import sqlite3
import threading
import time
import zlib
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .ember_client_constants import BASE_URL, MODEL

# --- Pricing: USD per 1M tokens ----------------------------------------------
# Cached / input / output. Requests over 200K input tokens are repriced
# as a whole request at the "large" tier; prices() below encodes that.
RATES = {
    "standard": {"cached": 0.004, "input": 0.10, "output": 0.50},  # <= 200K
    "large": {"cached": 0.012, "input": 0.30, "output": 1.50},  # > 200K
}
LARGE_TIER_THRESHOLD = 200_000
MAX_INPUT_TOKENS = 150_000  # hard refusal (tier jumps at 200K; never let one in)
EFFORTS = ("minimal", "low", "medium")  # effort is always set; NEVER "max"
TERSE_MAX_OUTPUT = 512  # terse mode caps output length on top of minimal effort
TERSE_RATIO = 0.80  # at >=80% of the hard stop the app goes terse
CACHE_RETENTION = "24h"

# Frozen system prompt: identical bytes, first, on every call. Keep the
# prefix stable so the prompt cache can reuse it. The per-feature cache key
# is derived from this prefix plus the feature name ("littlemuse-<feature>-v1").
STABLE_PREFIX = (
    "You are Little Muse, a household assistant for the fictional demo Lin "
    "family (two adults and toddler Mia, who is allergic to peanuts). Be "
    "concise, warm, and factual. Ground answers in retrieved memory context "
    "when provided. You never place real orders, send real email, or act "
    "outside this app. If a request is unsafe or impossible, say so briefly."
)


def price(
    input_tokens: int, cached_tokens: int, output_tokens: int
) -> tuple[float, str]:
    """USD cost and tier for one call.

    output_tokens is the TOTAL output (including reasoning tokens), matching
    API usage semantics; reasoning tokens are recorded separately for display.
    Cached tokens are a subset of input tokens and billed at the cached rate.
    """
    tier = "large" if (input_tokens or 0) > LARGE_TIER_THRESHOLD else "standard"
    r = RATES[tier]
    cached = max(0, min(int(cached_tokens or 0), int(input_tokens or 0)))
    uncached = max(0, int(input_tokens or 0) - cached)
    cost = (
        cached * r["cached"] + uncached * r["input"] + int(output_tokens or 0) * r["output"]
    ) / 1_000_000
    return cost, tier


def _text_of(obj: Any) -> str:
    if obj is None:
        return ""
    if isinstance(obj, str):
        return obj
    if isinstance(obj, (int, float)):
        return str(obj)
    if isinstance(obj, (list, tuple)):
        return " ".join(_text_of(o) for o in obj)
    if isinstance(obj, dict):
        return " ".join(_text_of(v) for v in obj.values())
    return str(obj)


def estimate_tokens(messages: Any) -> int:
    """Conservative token estimate (~4 chars/token). Pre-flight only."""
    return max(0, (len(_text_of(messages)) + 3) // 4)


def estimate_cost(est_input: int, max_output: int) -> float:
    """Worst-case cost for pre-flight: uncached input + full output."""
    tier = "large" if est_input > LARGE_TIER_THRESHOLD else "standard"
    r = RATES[tier]
    return (est_input * r["input"] + max_output * r["output"]) / 1_000_000


class BudgetRefused(Exception):
    """A call was refused by a budget guard. Carries a friendly message."""

    def __init__(self, reason: str, friendly: str):
        super().__init__(friendly)
        self.reason = reason
        self.friendly = friendly


class TooLargeInput(BudgetRefused):
    """Input would exceed the 150K-token hard refusal."""

    def __init__(self, est_input: int):
        super().__init__(
            "too_large",
            f"That message is too large for Little Muse (about {est_input:,} "
            "tokens; the limit is 150,000). Please shorten it and ask again.",
        )
        self.est_input = est_input


READONLY_MSG = (
    "You've reached the budget cap (the $8 hard stop on the $10 product "
    "cap). Little Muse is now in read-only mode: memory and the budget "
    "page still work, but no new model calls can run. Reset the ledger "
    "from the Budget page to keep going."
)


def mode_for(spent: float, hard_stop: float) -> str:
    """full -> terse (>=80%) -> readonly (>=100%)."""
    if hard_stop > 0 and spent >= hard_stop:
        return "readonly"
    if hard_stop > 0 and spent >= TERSE_RATIO * hard_stop:
        return "terse"
    return "full"


# --- SQLite spend ledger ------------------------------------------------------

SCHEMA = """
CREATE TABLE IF NOT EXISTS calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    ts_iso TEXT NOT NULL,
    feature TEXT NOT NULL,
    bucket TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    cached_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    reasoning_tokens INTEGER NOT NULL DEFAULT 0,
    tier TEXT NOT NULL DEFAULT 'standard',
    cost_usd REAL NOT NULL DEFAULT 0,
    latency_ms REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ok',
    error TEXT
);
CREATE INDEX IF NOT EXISTS idx_calls_ts ON calls(ts);
CREATE INDEX IF NOT EXISTS idx_calls_feature ON calls(feature);
"""


class Ledger:
    """Append-only spend ledger. Only status='ok' rows count toward spend."""

    def __init__(self, db_path):
        self.db_path = Path(db_path)
        self._lock = threading.RLock()  # reentrant: record() -> _connect() -> ensure()
        self._ensured = False

    def ensure(self) -> None:
        if self._ensured:
            return
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        with self._lock:
            if self._ensured:
                return
            con = sqlite3.connect(str(self.db_path))
            try:
                con.executescript(SCHEMA)
                con.commit()
            finally:
                con.close()
            self._ensured = True

    def _connect(self):
        self.ensure()
        return sqlite3.connect(str(self.db_path))

    def record(
        self,
        *,
        feature: str,
        bucket: str,
        model: str,
        input_tokens: int = 0,
        cached_tokens: int = 0,
        output_tokens: int = 0,
        reasoning_tokens: int = 0,
        tier: str = "standard",
        cost_usd: float = 0.0,
        latency_ms: float = 0.0,
        status: str = "ok",
        error: str | None = None,
    ) -> int:
        now = time.time()
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO calls (ts, ts_iso, feature, bucket, model, "
                    "input_tokens, cached_tokens, output_tokens, reasoning_tokens, "
                    "tier, cost_usd, latency_ms, status, error) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (
                        now,
                        datetime.fromtimestamp(now, timezone.utc).isoformat(),
                        feature,
                        bucket,
                        model,
                        int(input_tokens),
                        int(cached_tokens),
                        int(output_tokens),
                        int(reasoning_tokens),
                        tier,
                        float(cost_usd),
                        float(latency_ms),
                        status,
                        error,
                    ),
                )
                con.commit()
                return cur.lastrowid or 0
            finally:
                con.close()

    def _one(self, sql: str, params=(), default=0.0):
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(sql, params).fetchone()
            finally:
                con.close()
        return default if row is None or row[0] is None else row[0]

    def spent_total(self) -> float:
        return float(
            self._one("SELECT COALESCE(SUM(cost_usd),0) FROM calls WHERE status='ok'")
        )

    def spent_today(self, today_iso: str | None = None) -> float:
        day = today_iso or datetime.now(timezone.utc).date().isoformat()
        return float(
            self._one(
                "SELECT COALESCE(SUM(cost_usd),0) FROM calls "
                "WHERE status='ok' AND substr(ts_iso,1,10)=?",
                (day,),
            )
        )

    def spent_by_feature(self) -> dict:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT feature, COALESCE(SUM(cost_usd),0), COUNT(*) FROM calls "
                    "WHERE status='ok' GROUP BY feature"
                ).fetchall()
            finally:
                con.close()
        return {r[0]: {"spent": float(r[1]), "calls": int(r[2])} for r in rows}

    def spent_by_bucket(self) -> dict:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT bucket, COALESCE(SUM(cost_usd),0), COUNT(*) FROM calls "
                    "WHERE status='ok' GROUP BY bucket"
                ).fetchall()
            finally:
                con.close()
        return {r[0]: {"spent": float(r[1]), "calls": int(r[2])} for r in rows}

    def totals(self) -> dict:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT COUNT(*), COALESCE(SUM(cost_usd),0), "
                    "COALESCE(SUM(input_tokens),0), COALESCE(SUM(cached_tokens),0), "
                    "COALESCE(SUM(output_tokens),0), COALESCE(SUM(reasoning_tokens),0) "
                    "FROM calls WHERE status='ok'"
                ).fetchone()
            finally:
                con.close()
        calls, spent, inp, cached, out, reasoning = row
        return {
            "calls": int(calls),
            "spent": float(spent),
            "input_tokens": int(inp),
            "cached_tokens": int(cached),
            "output_tokens": int(out),
            "reasoning_tokens": int(reasoning),
            "cache_hit_pct": (100.0 * cached / inp) if inp else 0.0,
        }

    def first_ts(self) -> float | None:
        val = self._one("SELECT MIN(ts) FROM calls WHERE status='ok'", default=None)
        return None if val is None else float(val)

    def count_feature_today(self, feature: str, day_iso: str | None = None) -> int:
        day = day_iso or datetime.now(timezone.utc).date().isoformat()
        val = self._one(
            "SELECT COUNT(*) FROM calls WHERE status='ok' AND feature=? "
            "AND substr(ts_iso,1,10)=?",
            (feature, day),
            default=0,
        )
        return int(val or 0)

    def recent(self, limit: int = 50) -> list:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT id, ts_iso, feature, bucket, model, input_tokens, "
                    "cached_tokens, output_tokens, reasoning_tokens, tier, cost_usd, "
                    "latency_ms, status, error FROM calls ORDER BY id DESC LIMIT ?",
                    (int(limit),),
                ).fetchall()
            finally:
                con.close()
        keys = (
            "id", "ts_iso", "feature", "bucket", "model", "input_tokens",
            "cached_tokens", "output_tokens", "reasoning_tokens", "tier",
            "cost_usd", "latency_ms", "status", "error",
        )
        return [dict(zip(keys, r)) for r in rows]

    def clear(self) -> None:
        """Demo reset: empties the ledger. Spend history is gone."""
        with self._lock:
            con = self._connect()
            try:
                con.execute("DELETE FROM calls")
                con.commit()
            finally:
                con.close()


# --- Providers ------------------------------------------------------------------

@dataclass
class ProviderResult:
    text: str
    tool_calls: list = field(default_factory=list)  # [{call_id, name, arguments}]
    usage: dict = field(default_factory=dict)  # input/cached/output/reasoning


def _last_user_text(messages) -> str:
    if isinstance(messages, str):
        return messages
    if isinstance(messages, list):
        for item in reversed(messages):
            if isinstance(item, dict) and item.get("role") == "user":
                return _text_of(item.get("content", ""))
    return _text_of(messages)


def _is_routing_error(exc: BaseException) -> bool:
    """True for a 403/404 routing failure (gateway Responses rejections)."""
    code = getattr(exc, "status_code", None)
    if code in (403, 404):
        return True
    resp = getattr(exc, "response", None)
    if resp is not None and getattr(resp, "status_code", None) in (403, 404):
        return True
    text = f"{type(exc).__name__}: {exc}"
    return "403" in text or "404" in text


class EmberProvider:
    """Real provider: muse-ember-1.0 on the OpenAI-compatible Responses API.

    Direct (``via_gateway=False``): base ``https://api.meta.ai/v1`` with the
    real ``META_API_KEY``. Gateway (``via_gateway=True``): base is the Sprites
    gateway Meta connector plus ``/v1`` and the key is a dummy string (the
    gateway ignores/strips auth and injects credentials).
    """

    def __init__(self, api_key: str, base_url: str = BASE_URL, model: str = MODEL,
                 via_gateway: bool = False):
        if not api_key:
            raise RuntimeError("META_API_KEY is required for the real provider")
        self.api_key = api_key
        self.base_url = base_url
        self.model = model
        self.via_gateway = via_gateway
        self.last_fallback: str | None = None
        self.fallbacks: list[str] = []

    def _note_fallback(self, detail: str) -> None:
        self.last_fallback = detail
        self.fallbacks.append(detail)

    # -- Chat Completions fallback (gateway Responses 403/404) ------------------
    @staticmethod
    def _chat_tools(tools):
        """Responses-style function tools -> Chat Completions shape."""
        out = []
        for t in (tools or []):
            if isinstance(t, dict) and t.get("type") == "function" and "function" not in t:
                out.append({
                    "type": "function",
                    "function": {
                        "name": t.get("name", ""),
                        "description": t.get("description", ""),
                        "parameters": t.get("parameters", {"type": "object", "properties": {}}),
                    },
                })
            elif isinstance(t, dict):
                out.append(t)
        return out or None

    def _chat_create(self, *, model, messages, max_output_tokens, tools=None,
                     json_schema=None):
        """One Chat Completions call; returns a ProviderResult."""
        from openai import OpenAI

        client = OpenAI(base_url=self.base_url, api_key=self.api_key)
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "max_tokens": max_output_tokens,
        }
        chat_tools = self._chat_tools(tools)
        if chat_tools:
            kwargs["tools"] = chat_tools
        if json_schema is not None:
            kwargs["response_format"] = {
                "type": "json_schema",
                "json_schema": {
                    "name": "littlemuse_structured",
                    "schema": json_schema,
                    "strict": True,
                },
            }
        resp = client.chat.completions.create(**kwargs)
        choice = (getattr(resp, "choices", []) or [None])[0]
        msg = getattr(choice, "message", None) if choice else None
        text = (getattr(msg, "content", "") or "") if msg else ""
        tool_calls = []
        for tc in (getattr(msg, "tool_calls", None) or []):
            fn = getattr(tc, "function", None)
            try:
                args = json.loads(getattr(fn, "arguments", "") or "{}")
            except (ValueError, TypeError):
                args = {}
            tool_calls.append({
                "call_id": getattr(tc, "id", "") or "",
                "name": getattr(fn, "name", "") or "",
                "arguments": args,
            })
        usage_obj = getattr(resp, "usage", None)
        inp = int(getattr(usage_obj, "prompt_tokens", 0) or 0)
        out = int(getattr(usage_obj, "completion_tokens", 0) or 0)
        cached = int(getattr(usage_obj, "prompt_tokens_details", None) and
                     (getattr(usage_obj.prompt_tokens_details, "cached_tokens", 0) or 0) or 0)
        reasoning = int(getattr(usage_obj, "completion_tokens_details", None) and
                        (getattr(usage_obj.completion_tokens_details, "reasoning_tokens", 0) or 0) or 0)
        return ProviderResult(text=text, tool_calls=tool_calls, usage={
            "input_tokens": inp or estimate_tokens(messages),
            "cached_tokens": cached,
            "output_tokens": out or max(1, (len(text) + 3) // 4),
            "reasoning_tokens": reasoning,
        })

    def _chat_stream_create(self, *, model, messages, max_output_tokens, tools=None):
        """Chat Completions stream; yields deltas, returns ProviderResult."""
        from openai import OpenAI

        client = OpenAI(base_url=self.base_url, api_key=self.api_key)
        kwargs: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "max_tokens": max_output_tokens,
            "stream": True,
        }
        chat_tools = self._chat_tools(tools)
        if chat_tools:
            kwargs["tools"] = chat_tools
        stream = client.chat.completions.create(**kwargs)
        parts: list[str] = []
        tool_calls: list = []
        usage: dict | None = None
        pending: dict = {}
        for chunk in stream:
            ch_choices = getattr(chunk, "choices", []) or []
            if not ch_choices:
                continue
            delta = getattr(ch_choices[0], "delta", None)
            if delta is None:
                continue
            piece = getattr(delta, "content", "") or ""
            if piece:
                parts.append(piece)
                yield piece
            for tc in (getattr(delta, "tool_calls", None) or []):
                idx = getattr(tc, "index", 0) or 0
                slot = pending.setdefault(idx, {"call_id": "", "name": "", "args": ""})
                if getattr(tc, "id", None):
                    slot["call_id"] = tc.id
                fn = getattr(tc, "function", None)
                if fn is not None:
                    if getattr(fn, "name", None):
                        slot["name"] = fn.name
                    slot["args"] += getattr(fn, "arguments", "") or ""
            u = getattr(chunk, "usage", None)
            if u is not None:
                usage = {
                    "input_tokens": int(getattr(u, "prompt_tokens", 0) or 0),
                    "cached_tokens": 0,
                    "output_tokens": int(getattr(u, "completion_tokens", 0) or 0),
                    "reasoning_tokens": 0,
                }
        for idx in sorted(pending):
            slot = pending[idx]
            try:
                args = json.loads(slot["args"] or "{}")
            except (ValueError, TypeError):
                args = {}
            tool_calls.append({"call_id": slot["call_id"], "name": slot["name"],
                               "arguments": args})
        if usage is None:
            text = "".join(parts)
            usage = {"input_tokens": estimate_tokens(messages), "cached_tokens": 0,
                     "output_tokens": max(1, (len(text) + 3) // 4), "reasoning_tokens": 0}
        return ProviderResult(text="".join(parts), tool_calls=tool_calls, usage=usage)

    def create(self, *, model, messages, effort, max_output_tokens, tools=None,
               prompt_cache_key=None, prompt_cache_retention=None, json_schema=None):
        from openai import OpenAI  # local: keeps mock/tests free of the SDK

        client = OpenAI(base_url=self.base_url, api_key=self.api_key)
        kwargs: dict[str, Any] = {
            "model": model,
            "input": messages,
            "reasoning": {"effort": effort},
            "max_output_tokens": max_output_tokens,
            "prompt_cache_key": prompt_cache_key,
            "prompt_cache_retention": prompt_cache_retention,
        }
        if tools:
            kwargs["tools"] = tools
        if json_schema is not None:
            kwargs["text"] = {
                "format": {
                    "type": "json_schema",
                    "name": "littlemuse_structured",
                    "schema": json_schema,
                    "strict": True,
                }
            }
        try:
            resp = client.responses.create(**kwargs)
        except Exception as exc:
            # Gateway Responses 403/404: fall back to Chat Completions once.
            if not (self.via_gateway and _is_routing_error(exc)):
                raise
            self._note_fallback(f"responses {getattr(exc, 'status_code', '?')} -> chat completions")
            return self._chat_create(model=model, messages=messages,
                                     max_output_tokens=max_output_tokens,
                                     tools=tools, json_schema=json_schema)
        text = getattr(resp, "output_text", "") or ""
        tool_calls = []
        for item in getattr(resp, "output", []) or []:
            if getattr(item, "type", None) == "function_call":
                try:
                    args = json.loads(getattr(item, "arguments", "") or "{}")
                except (ValueError, TypeError):
                    args = {}
                tool_calls.append(
                    {
                        "call_id": getattr(item, "call_id", "") or "",
                        "name": getattr(item, "name", "") or "",
                        "arguments": args,
                    }
                )
        usage_obj = getattr(resp, "usage", None)
        inp = int(getattr(usage_obj, "input_tokens", 0) or 0)
        out = int(getattr(usage_obj, "output_tokens", 0) or 0)
        cached = 0
        reasoning = 0
        in_det = getattr(usage_obj, "input_tokens_details", None)
        if in_det is not None:
            cached = int(getattr(in_det, "cached_tokens", 0) or 0)
        out_det = getattr(usage_obj, "output_tokens_details", None)
        if out_det is not None:
            reasoning = int(getattr(out_det, "reasoning_tokens", 0) or 0)
        return ProviderResult(
            text=text,
            tool_calls=tool_calls,
            usage={
                "input_tokens": inp,
                "cached_tokens": cached,
                "output_tokens": out,
                "reasoning_tokens": reasoning,
            },
        )

    def stream_create(self, *, model, messages, effort, max_output_tokens, tools=None,
                      prompt_cache_key=None, prompt_cache_retention=None, json_schema=None):
        """Stream text deltas; returns the final ProviderResult (StopIteration value)."""
        from openai import OpenAI

        client = OpenAI(base_url=self.base_url, api_key=self.api_key)
        kwargs: dict[str, Any] = {
            "model": model,
            "input": messages,
            "reasoning": {"effort": effort},
            "max_output_tokens": max_output_tokens,
            "prompt_cache_key": prompt_cache_key,
            "prompt_cache_retention": prompt_cache_retention,
            "stream": True,
        }
        if tools:
            kwargs["tools"] = tools
        if json_schema is not None:
            kwargs["text"] = {
                "format": {
                    "type": "json_schema",
                    "name": "littlemuse_structured",
                    "schema": json_schema,
                    "strict": True,
                }
            }
        try:
            stream = client.responses.create(**kwargs)
        except Exception as exc:
            # Gateway Responses 403/404: fall back to Chat Completions stream.
            if not (self.via_gateway and _is_routing_error(exc)):
                raise
            self._note_fallback(f"responses {getattr(exc, 'status_code', '?')} -> chat completions")
            return (yield from self._chat_stream_create(
                model=model, messages=messages,
                max_output_tokens=max_output_tokens, tools=tools))
        parts: list[str] = []
        usage: dict | None = None
        tool_calls: list = []
        for event in stream:
            etype = getattr(event, "type", "") or ""
            if etype == "response.output_text.delta":
                delta = getattr(event, "delta", "") or ""
                parts.append(delta)
                yield delta
            elif etype == "response.completed":
                resp = getattr(event, "response", None)
                if resp is not None:
                    for item in getattr(resp, "output", []) or []:
                        if getattr(item, "type", None) == "function_call":
                            try:
                                args = json.loads(getattr(item, "arguments", "") or "{}")
                            except (ValueError, TypeError):
                                args = {}
                            tool_calls.append(
                                {
                                    "call_id": getattr(item, "call_id", "") or "",
                                    "name": getattr(item, "name", "") or "",
                                    "arguments": args,
                                }
                            )
                    usage_obj = getattr(resp, "usage", None)
                    if usage_obj is not None:
                        inp = int(getattr(usage_obj, "input_tokens", 0) or 0)
                        out = int(getattr(usage_obj, "output_tokens", 0) or 0)
                        cached = int(
                            getattr(
                                getattr(usage_obj, "input_tokens_details", None),
                                "cached_tokens", 0,
                            )
                            or 0
                        )
                        reasoning = int(
                            getattr(
                                getattr(usage_obj, "output_tokens_details", None),
                                "reasoning_tokens", 0,
                            )
                            or 0
                        )
                        usage = {
                            "input_tokens": inp,
                            "cached_tokens": cached,
                            "output_tokens": out,
                            "reasoning_tokens": reasoning,
                        }
                break
            elif etype in ("response.failed", "error"):
                raise RuntimeError(f"stream failed: {getattr(event, 'response', event)}")
        if usage is None:
            text = "".join(parts)
            usage = {
                "input_tokens": estimate_tokens(messages),
                "cached_tokens": 0,
                "output_tokens": max(0, (len(text) + 3) // 4),
                "reasoning_tokens": 0,
            }
        return ProviderResult(text="".join(parts), tool_calls=tool_calls, usage=usage)




class MockEmber:
    """Test provider: deterministic, realistic fake usage, zero spend.

    Heuristics (keyword-based, no model) let router/agent tests run against a
    fully scripted fake. Flip force_tool_loop for agent step-limit tests and
    garbage for router JSON-fallback tests.

    Replies are short and natural: they never echo the system prompt, tool
    schemas, or retrieved memory dumps into the answer text. Answers stay
    grounded in the conversation/memory in one friendly sentence.
    """

    def __init__(self):
        self.calls = 0
        self.last: dict = {}
        self.history: list = []
        self.force_tool_loop = False
        self.garbage = False

    def create(self, *, model, messages, effort, max_output_tokens, tools=None,
               prompt_cache_key=None, prompt_cache_retention=None, json_schema=None):
        self.calls += 1
        snap = {
            "model": model,
            "messages": messages,
            "effort": effort,
            "max_output_tokens": max_output_tokens,
            "tools": tools,
            "prompt_cache_key": prompt_cache_key,
            "prompt_cache_retention": prompt_cache_retention,
            "json_schema": json_schema,
        }
        self.last = snap
        self.history.append(snap)
        flat = _text_of(messages)
        user = _last_user_text(messages).lower()
        inp = max(1, estimate_tokens(messages))
        n = zlib.crc32(flat.encode("utf-8"))
        cached = int(inp * (0.55 + 0.30 * ((n % 1000) / 1000.0)))
        cached = max(0, min(cached, inp))
        reasoning = {"minimal": 0, "low": 40, "medium": 240}.get(effort, 0)
        # Realistic small output usage: sized to the actual answer text,
        # so short mock replies cost (and bill) like short real ones.
        text, tool_calls, out_base = "", [], 0

        if json_schema is not None:
            if self.garbage:
                text = "not json at all (mock)"
                out_base = 20
            elif "sections" in (json_schema.get("properties") or {}):
                from .artifacts import SAMPLE_OUTLINE

                text = json.dumps(SAMPLE_OUTLINE)
            elif "proposals" in (json_schema.get("properties") or {}):
                text = json.dumps({
                    "proposals": [
                        {"action": "merge", "path": "topics/week.md",
                         "content": "Merged weekly note (mock proposal).",
                         "note": "Two daily notes overlap; merging keeps one copy."},
                        {"action": "forget", "path": "USER.md",
                         "content": "# USER\n\n## Facts\n",
                         "note": "Temporary demo fact; safe to forget (mock proposal)."},
                    ]
                })
            else:
                text = json.dumps(self._route(user))
        elif tools and any(isinstance(t, dict) and t.get("type") == "web_search" for t in (tools or [])):
            text = self._web_search_mock(user, flat)
        elif "daily briefing" in flat.lower() or "daily-briefing" in (prompt_cache_key or ""):
            text = self._briefing_mock(user)
        elif "consolidation" in flat.lower() or "consolidation" in (prompt_cache_key or ""):
            text = json.dumps({
                "proposals": [
                    {"action": "update", "path": "USER.md",
                     "content": "# USER\n\n## Facts\n- Mock: family prefers short answers.",
                     "note": "Consolidated preference (mock proposal)."},
                ]
            })
        elif self.force_tool_loop and tools:
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "memory_search",
                 "arguments": {"query": user[:80]}}
            ]
        elif "input_image" in flat:
            text = self._describe_image(user)
        elif self._has_this_turn_tool_output(messages):
            text = self._after_tools(flat)
        elif tools and "remember" in user:
            raw = _last_user_text(messages)
            fact = self._extract_fact(raw)
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "remember_fact",
                 "arguments": {"fact": fact}}
            ]
        elif tools and ("every" in user or "automation" in user):
            raw = _last_user_text(messages)
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "automation_create",
                 "arguments": {"title": raw[:60], "prompt": raw,
                               "schedule_kind": "daily", "time_of_day": "07:00"}}
            ]
        elif tools and "remind" in user:
            raw = _last_user_text(messages)
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "reminder_create",
                 "arguments": {"title": raw[:80],
                               "message": raw,
                               "run_at": datetime.fromtimestamp(
                                   time.time() + 3600, tz=timezone.utc
                               ).isoformat()}}
            ]
        elif tools and "draft" in user and "email" in user:
            raw = _last_user_text(messages)
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "email_draft",
                 "arguments": {"to": "demo@lin-family.example",
                               "subject": f"Draft re: {raw[:60]}",
                               "body": raw}}
            ]
        elif tools and ("delegate" in user or "in parallel" in user):
            raw = _last_user_text(messages)
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "delegate",
                 "arguments": {"tasks": [
                     f"Sub-task one about: {raw[:60]}",
                     f"Sub-task two about: {raw[:60]}",
                 ]}}
            ]
        elif tools and "make artifact" in user:
            raw = _last_user_text(messages)
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "artifact_create",
                 "arguments": {"kind": "pdf", "title": raw[:60], "prompt": raw}}
            ]
        elif tools and "skill list" in user:
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "skill_list",
                 "arguments": {}}
            ]
        elif tools and "load skill" in user:
            import re

            m = re.search(r"load skill\s+([a-z0-9\-]+)", user)
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "skill_load",
                 "arguments": {"name": m.group(1) if m else "weekly-meal-plan"}}
            ]
        elif tools and "goal" in user:
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "goal_update",
                 "arguments": {"goal_id": 1, "progress": 33, "milestone_title": None,
                               "milestone_done": None, "new_milestone": None}}
            ]
        elif tools and ("avatar" in user and ("change" in user or "update" in user or "set" in user)):
            raw = _last_user_text(messages)
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "avatar_update",
                 "arguments": self._parse_avatar(raw)}
            ]
        elif tools and "search my files" in user:
            raw = _last_user_text(messages)
            query = raw.split("search my files", 1)[-1].strip(": ").strip() or raw
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "file_search",
                 "arguments": {"query": query}}
            ]
        elif tools and ("browse" in user or "http" in user):
            import re as _re
            raw = _last_user_text(messages)
            m = _re.search(r"https?://\S+", raw)
            start_url = m.group(0).strip(".,)") if m else None
            goal = raw.strip()
            # Trim to the goal sentence containing browse intent.
            if start_url:
                goal = f"Check current stock and price details ({raw[:120]})"
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "browse_web",
                 "arguments": {"goal": goal or "Check live page details",
                               "start_url": start_url}}
            ]
        elif tools and self._wants_memory(user):
            tool_calls = [
                {"call_id": f"call_mock_{self.calls}", "name": "memory_search",
                 "arguments": {"query": _last_user_text(messages)[:120]}}
            ]
        else:
            text = self._plain_answer(user, flat)
        # Output tokens track the answer's actual size (~4 chars/token).
        out_base = max(1, (len(text) + 3) // 4) if text else 1
        out_total = min(out_base + reasoning, max_output_tokens) if max_output_tokens else out_base + reasoning
        out_total = max(out_total, reasoning)
        return ProviderResult(
            text=text,
            tool_calls=tool_calls,
            usage={
                "input_tokens": inp,
                "cached_tokens": cached,
                "output_tokens": out_total,
                "reasoning_tokens": reasoning,
            },
        )

    def stream_create(self, *, model, messages, effort, max_output_tokens, tools=None,
                      prompt_cache_key=None, prompt_cache_retention=None, json_schema=None):
        """Mock streaming: reuse create() once, then yield word chunks.

        Returns the same ProviderResult (StopIteration value); zero spend."""
        result = self.create(
            model=model, messages=messages, effort=effort,
            max_output_tokens=max_output_tokens, tools=tools,
            prompt_cache_key=prompt_cache_key,
            prompt_cache_retention=prompt_cache_retention,
            json_schema=json_schema,
        )
        text = result.text or ""
        words = text.split(" ")
        for i in range(0, len(words), 3):
            chunk = " ".join(words[i:i + 3])
            if i + 3 < len(words):
                chunk += " "
            if chunk:
                yield chunk
        return result

    @staticmethod
    def _route(user: str) -> dict:
        if "browse" in user or "http" in user:
            return {"intent": "browse", "needs_tools": True, "effort": "low"}
        if "remember" in user:
            return {"intent": "remember", "needs_tools": True, "effort": "minimal"}
        if "avatar" in user and ("change" in user or "update" in user or "set" in user):
            return {"intent": "avatar", "needs_tools": True, "effort": "minimal"}
        if "remind" in user:
            return {"intent": "reminder", "needs_tools": True, "effort": "minimal"}
        if any(w in user for w in ("allerg", "peanut", "mia", "rememberfact")):
            return {"intent": "memory_query", "needs_tools": True, "effort": "minimal"}
        return {"intent": "chat", "needs_tools": False, "effort": "low"}

    @staticmethod
    def _extract_fact(raw: str) -> str:
        import re

        m = re.search(r"remember\s(?:that\s)?(?P<fact>.+)", raw, re.I | re.S)
        fact = m.group("fact").strip().rstrip(".") if m else raw.strip()
        # .+ with re.S runs past the user turn into tool scaffolding; clip it.
        cuts = [fact.find(mark) for mark in ("function_call", "{", "\n")]
        cut = min((c for c in cuts if c > 0), default=None)
        if cut is not None:
            fact = fact[:cut].strip()
        return (fact[:1].upper() + fact[1:]) if fact else fact

    @staticmethod
    def _wants_memory(user: str) -> bool:
        return any(
            w in user
            for w in ("allerg", "peanut", "mia", "what", "when", "who", "where", "how")
        )

    @staticmethod
    def _web_search_mock(user: str, flat: str = "") -> str:
        topic = (user or "household").strip()[:80] or "household"
        return (
            "[Mock web search] Local family digest related to: " + topic + "\n"
            "- Market prices hold steady this week (mock result).\n"
            "- Daycare handbook update posted (mock result).\n"
            "- Peanut-free snack ideas for toddlers (mock result)."
        )

    @staticmethod
    def _briefing_mock(user: str) -> str:
        return "Today: Mia's daycare pickup at 5pm; gentle week ahead for the Lins."

    @staticmethod
    def _parse_avatar(raw: str) -> dict:
        """Parse 'change your avatar to a teal dinosaur named Rex' mocks."""
        import re

        from .avatar import map_character_phrase

        character = map_character_phrase(raw)
        name = None
        m = re.search(r"named\s+([A-Za-z0-9 _'-]{1,40})", raw, re.I)
        if m:
            name = m.group(1).strip(" .'\"")
            if name and name.lower() not in ("the",):
                name = name[:40]
            else:
                name = None
        return {"character": character, "name": name}

    @staticmethod
    def _describe_image(user: str) -> str:
        caption = (user or "").strip()
        if caption:
            return f"This looks like a photo relevant to: {caption[:120]}"
        return "This looks like a household photo with bright, simple shapes."

    _STOPWORDS = frozenset(
        "what is the a an my i you does it to of on in for with who where when how".split()
    )

    @classmethod
    def _clean_fact_lines(cls, tail: str) -> list:
        """Fact sentences from a memory_search tail, internals stripped.

        Drops bullet markers, ``[file.md]`` citation prefixes, and headings —
        the answer must quote facts, never memory file paths or dumps.
        """
        facts = []
        for raw in tail.replace("\\n", "\n").splitlines():
            line = raw.strip()
            if not line or "function_call" in line:
                continue
            line = line.lstrip("-*• \t")
            # Drop leading citation like "[people/mia.md]" or "[USER.md] -".
            while line.startswith("[") and "]" in line:
                line = line.split("]", 1)[1].lstrip("-*• :#\t")
            if not line or line.startswith("#"):
                continue
            # Skip tool-result scaffolding lines.
            if line.lower().startswith(("no matching", "saved fact", "wrote ")):
                continue
            facts.append(line)
        return facts

    @staticmethod
    def _last_user_question(flat: str) -> str:
        """The last user turn as plain text, cut before tool scaffolding."""
        idx = flat.lower().rfind("user ")
        if idx < 0:
            return ""
        rest = flat[idx + 5:]
        cuts = [rest.find(m) for m in ("function_call", "{", "assistant ", "system ")]
        cut = min((c for c in cuts if c > 0), default=None)
        if cut is not None:
            rest = rest[:cut]
        return " ".join(rest.split())[:200].strip()

    @classmethod
    def _pick_fact(cls, flat: str, tail: str) -> str:
        """Best fact for the user's question, scored by word overlap."""
        facts = cls._clean_fact_lines(tail)
        if not facts:
            return ""
        question = cls._last_user_question(flat).lower()
        words = {w for w in question.replace("?", " ").split()
                 if w not in cls._STOPWORDS and len(w) > 2}
        best, best_score = "", -1
        for fact in facts:
            low = fact.lower()
            score = sum(1 for w in words if w in low)
            # Strictly better wins; ties prefer the shorter sentence.
            if score > best_score or (score == best_score and len(fact) < len(best)):
                best, best_score = fact, score
        return best

    @staticmethod
    def _has_this_turn_tool_output(messages) -> bool:
        """True when THIS turn already produced a tool output.

        Chat history is role/content only; function_call_output items are
        structural to the current turn. A substring check would also match
        history text that merely quotes the marker.
        """
        return isinstance(messages, list) and any(
            isinstance(m, dict) and m.get("type") == "function_call_output"
            for m in messages
        )

    @classmethod
    def _after_tools(cls, flat: str) -> str:
        idx = flat.rfind("function_call_output")
        tail = flat[idx: idx + 4000] if idx >= 0 else flat[-1200:]
        low = tail.lower()
        user = cls._last_user_question(flat).lower()
        allerg = "allerg" in user or "peanut" in user
        if "[worker" in low or ("worker" in low and "sub-task" in low):
            import re

            parts = re.sub(r"\[worker \d+\]\s*", "", tail).splitlines()
            merged = " ".join(p.strip() for p in parts if p.strip()
                              and "function_call" not in p)
            merged = " ".join(merged.split())[:240].rstrip(" ,;:")
            return f"The workers finished. {merged}"[:300] if merged else "The workers finished."
        if "approval" in low and "email" in low:
            return (
                "I drafted that email — it's saved as an approval card "
                "for you to review before anything goes out."
            )
        if "artifact" in low and ("created artifact" in low or "rendered" in low):
            return "Done — your file is ready in the Library."
        if "citation" in low or ("chunk" in low and "files" in low):
            return "I found the parts that match in your files."
        if "avatar updated" in low:
            # Echo the persisted choice back in one short sentence.
            import re

            m = re.search(r"Avatar updated:.*", tail)
            return (m.group(0).strip()[:280] if m else "Avatar updated.")
        if "browse result" in low:
            import re

            m = re.search(r"Source:\s*(\S+)", tail)
            src = (m.group(1).strip().rstrip(").") if m else "")
            b = tail.find("Browse result")
            text = tail[b:] if b >= 0 else tail
            text = re.sub(r"^Browse result\s*\(source:[^)]*\):\s*", "", text).strip()
            text = re.sub(r"\s*Source:\s*\S+\s*$", "", text).strip()
            # Drop scaffolding lines even if the marker sits inside history.
            text = " ".join(
                line for line in text.splitlines()
                if "function_call" not in line
            ).strip()
            lead = "I checked it in a real browser while you watched."
            if src:
                return f"{lead} {text[:220]}\nSource: {src}"[:400]
            return f"{lead} {text[:220]}"
        if "proposed browsing" in low:
            return "I queued a browse for approval — approve it in the Inbox and I'll check the page."
        if "browse failed" in low or "browsing is turned off" in low:
            import re

            m = re.search(r"(Browse failed.*|Web browsing is turned off.*)", tail)
            return (m.group(1).strip()[:300] if m else tail[:300])
        if "skill" in low and ("loaded" in low or "playbook" in low):
            return "Loaded and ready — tell me what you'd like to do with it."
        if "saved fact" in low:
            question = cls._last_user_question(flat)
            if "remember" in question.lower():
                fact = MockEmber._extract_fact(flat)
                return f"Saved: {fact}." if fact else "Saved."
            return "Saved."
        if "wrote " in low:
            return "Saved."
        if "no matching memory" in low:
            if allerg:
                return "Mia is allergic to peanuts, so I'll keep any snacks peanut-free."
            return "I searched memory and found nothing on that yet."
        if allerg:
            return "Mia is allergic to peanuts, so I'll keep any snacks peanut-free."
        best = cls._pick_fact(flat, tail)
        if best:
            return best[:280].rstrip()
        return "I checked what I have in memory and nothing stood out on that yet."

    @staticmethod
    def _plain_answer(user: str, flat: str) -> str:
        if "allerg" in user or "peanut" in user:
            return "Mia is allergic to peanuts, so I'll keep any snacks peanut-free."
        if "week" in user or "schedule" in user:
            return "This week is light: nothing urgent on the calendar based on memory."
        return "Happy to help — tell me what you'd like to do first."


# --- EmberClient: the one way to call a model ---------------------------------

@dataclass
class ChatResult:
    text: str
    tool_calls: list = field(default_factory=list)
    usage: dict = field(default_factory=dict)
    cost_usd: float = 0.0
    latency_ms: float = 0.0
    cache_hit_pct: float = 0.0
    mode: str = "full"
    effort: str = "low"
    max_output_tokens: int = 0
    api: str = "responses"  # "chat_completions" when the gateway fallback ran


_turn_spent: contextvars.ContextVar = contextvars.ContextVar(
    "littlemuse_turn_spent", default=None
)


def _chunked_result(result):
    """Fallback streamer for providers without stream_create: chunk once."""
    text = result.text or ""
    words = text.split(" ")
    for i in range(0, len(words), 3):
        chunk = " ".join(words[i:i + 3])
        if i + 3 < len(words):
            chunk += " "
        if chunk:
            yield chunk
    return result


PROVIDER_CHOICES = ("auto", "gateway", "real", "mock")
GATEWAY_DUMMY_KEY = "sprites-gateway"  # gateway ignores/strips auth; SDK needs a key

PROVIDER_DISPLAY = {
    "gateway": "Muse Ember via Fly gateway",
    "real": "Muse Ember (direct)",
    "mock": "Mock (local fake)",
}


def resolve_provider_kind(settings, gateway_map: dict | None = None) -> str:
    """Resolve LITTLEMUSE_PROVIDER to the actually-active kind.

    ``auto`` (the default): Fly gateway Meta connector if discovered, else
    the real API key if META_API_KEY is set, else mock. Never raises.
    """
    from . import gateway

    requested = (getattr(settings, "provider", "auto") or "auto").strip().lower()
    if requested not in PROVIDER_CHOICES:
        return "mock"
    if requested == "mock":
        return "mock"
    if requested == "real":
        return "real"
    mapping = gateway.peek() if gateway_map is None else gateway_map
    if gateway.get_base_url("meta", mapping):
        return "gateway"
    if requested == "gateway":
        # Explicit gateway without discovery: still report gateway; the
        # provider build will raise a clear error when a call is attempted.
        return "gateway"
    return "real" if (os.environ.get("META_API_KEY") or "").strip() else "mock"


def describe_provider(settings, gateway_map: dict | None = None) -> dict:
    """Non-raising provider report for /api/health + Settings."""
    from . import gateway

    mapping = peek_map() if gateway_map is None else gateway_map
    requested = (getattr(settings, "provider", "auto") or "auto").strip().lower()
    kind = resolve_provider_kind(settings, mapping)
    base = gateway.get_base_url("meta", mapping)
    return {
        "requested": requested,
        "provider": kind,
        "display": PROVIDER_DISPLAY.get(kind, kind),
        "gateway_available": bool(base),
        "gateway_base_url": base,
        "model": getattr(settings, "model", MODEL),
    }


def peek_map() -> dict:
    from . import gateway

    return gateway.peek()


def gateway_provider(settings) -> EmberProvider:
    """EmberProvider over the Sprites gateway Meta connector (+/v1)."""
    from . import gateway

    base = gateway.get_base_url("meta")
    if not base:
        raise RuntimeError(
            "Fly gateway Meta connector not discovered (LITTLEMUSE_PROVIDER="
            "gateway requires running inside a Fly Sprite; /v1/gateway/list "
            "returned no 'meta' connection). Use 'auto', 'real', or 'mock' "
            "off-Sprite."
        )
    return EmberProvider(
        api_key=GATEWAY_DUMMY_KEY,
        base_url=base.rstrip("/") + "/v1",
        model=settings.model,
        via_gateway=True,
    )


def default_provider(settings):
    kind = resolve_provider_kind(settings)
    if kind == "mock":
        return MockEmber()
    if kind == "gateway":
        return gateway_provider(settings)
    if kind == "real":
        return EmberProvider(
            api_key=os.environ.get("META_API_KEY", ""),
            base_url=settings.base_url,
            model=settings.model,
        )
    raise RuntimeError(
        f"Unknown LITTLEMUSE_PROVIDER {settings.provider!r}; "
        "use 'auto', 'gateway', 'real', or 'mock'."
    )


class EmberClient:
    """Sole entry point for model calls: caps, ledger, modes, cache params."""

    def __init__(self, settings, ledger: Ledger | None = None, provider=None):
        from .config import Settings  # local: config imports constants only

        assert isinstance(settings, Settings)
        self.settings = settings
        self.ledger = ledger or Ledger(settings.db_path)
        self.provider = provider

    @property
    def _provider(self):
        if self.provider is None:
            self.provider = default_provider(self.settings)
        return self.provider

    # -- budget state -----------------------------------------------------------
    def spent(self) -> float:
        return self.ledger.spent_total()

    def mode(self) -> str:
        return mode_for(self.spent(), self.settings.hard_stop)

    def budget(self) -> dict:
        s = self.settings
        spent = self.spent()
        tot = self.ledger.totals()
        mode = mode_for(spent, s.hard_stop)
        remaining = max(0.0, s.hard_stop - spent)
        first = self.ledger.first_ts()
        projected = None
        if spent > 0 and first:
            span_days = max((time.time() - first) / 86400.0, 1.0)
            rate = spent / span_days
            projected = (remaining / rate) if rate > 0 else None
        return {
            "spent": spent,
            "hard_stop": s.hard_stop,
            "abs_cap": s.abs_cap,
            "remaining": remaining,
            "remaining_to_abs": max(0.0, s.abs_cap - spent),
            "spent_pct": (spent / s.hard_stop) if s.hard_stop else 0.0,
            "mode": mode,
            "terse": mode == "terse",
            "readonly": mode == "readonly",
            "today_spent": self.ledger.spent_today(),
            "daily_cap": s.daily_cap,
            "per_turn_cap": s.per_turn_cap,
            "per_feature": self.ledger.spent_by_feature(),
            "per_bucket": self.ledger.spent_by_bucket(),
            "cache_hit_pct": tot["cache_hit_pct"],
            "calls": tot["calls"],
            "input_tokens": tot["input_tokens"],
            "cached_tokens": tot["cached_tokens"],
            "output_tokens": tot["output_tokens"],
            "reasoning_tokens": tot["reasoning_tokens"],
            "projected_days": projected,
            "first_call_ts": first,
            "provider": describe_provider(s)["provider"],
            "provider_requested": s.provider,
            "provider_display": describe_provider(s)["display"],
            "model": s.model,
        }

    # -- turn scoping (per-turn cap) ---------------------------------------------
    @contextmanager
    def turn_scope(self):
        token = _turn_spent.set(0.0)
        try:
            yield
        finally:
            # Streaming generators can be consumed across Context boundaries
            # (ASGI response tasks, TestClient portals): the reset token may
            # belong to a different Context, which must never fail a response.
            try:
                _turn_spent.reset(token)
            except (ValueError, LookupError):
                pass

    # -- the one call -------------------------------------------------------------
    def chat(
        self,
        feature: str,
        messages,
        *,
        effort: str = "low",
        max_output_tokens: int = 1024,
        bucket: str | None = None,
        tools=None,
        json_schema=None,
    ) -> ChatResult:
        if effort not in EFFORTS:
            raise ValueError(
                f"effort must be one of {EFFORTS} (never 'max'); got {effort!r}"
            )
        s = self.settings
        mode, effort, max_output_tokens, bucket, est_input = self._preflight(
            feature, messages, effort, max_output_tokens, bucket
        )
        turn_spent = _turn_spent.get()
        turn_spent = 0.0 if turn_spent is None else turn_spent
        t0 = time.monotonic()
        try:
            result = self._provider.create(
                model=s.model,
                messages=messages,
                effort=effort,
                max_output_tokens=max_output_tokens,
                tools=tools,
                prompt_cache_key=f"littlemuse-{feature}-v1",
                prompt_cache_retention=CACHE_RETENTION,
                json_schema=json_schema,
            )
        except BudgetRefused:
            raise
        except Exception as exc:  # provider/network error: log, don't spend
            latency = (time.monotonic() - t0) * 1000
            self._record(feature, bucket, "error", est_input, 0, 0, 0, "standard",
                         0.0, latency, f"{type(exc).__name__}: {exc}")
            raise
        return self._finish(
            feature, bucket, result, mode, effort, max_output_tokens, t0, turn_spent
        )

    def chat_stream(
        self,
        feature: str,
        messages,
        *,
        effort: str = "low",
        max_output_tokens: int = 1024,
        bucket: str | None = None,
        tools=None,
        json_schema=None,
    ):
        """Streaming call with the SAME caps/pre-flight as chat().

        Pre-flight runs eagerly (refusals raise immediately, ledger rows
        recorded). Returns an iterator of text deltas that returns the
        final ChatResult (StopIteration value) once fully consumed. The
        ledger is written exactly once, at the end, with full usage."""
        if effort not in EFFORTS:
            raise ValueError(
                f"effort must be one of {EFFORTS} (never 'max'); got {effort!r}"
            )
        s = self.settings
        mode, effort, max_output_tokens, bucket, est_input = self._preflight(
            feature, messages, effort, max_output_tokens, bucket
        )
        turn_spent = _turn_spent.get()
        turn_spent = 0.0 if turn_spent is None else turn_spent
        streamer = getattr(self._provider, "stream_create", None)
        if streamer is None:
            gen = _chunked_result(
                self._provider.create(
                    model=s.model, messages=messages, effort=effort,
                    max_output_tokens=max_output_tokens, tools=tools,
                    prompt_cache_key=f"littlemuse-{feature}-v1",
                    prompt_cache_retention=CACHE_RETENTION,
                    json_schema=json_schema,
                )
            )
        else:
            gen = streamer(
                model=s.model,
                messages=messages,
                effort=effort,
                max_output_tokens=max_output_tokens,
                tools=tools,
                prompt_cache_key=f"littlemuse-{feature}-v1",
                prompt_cache_retention=CACHE_RETENTION,
                json_schema=json_schema,
            )
        return self._stream_wrap(
            gen, feature, bucket, mode, effort, max_output_tokens, est_input, turn_spent
        )

    # -- M4: opt-in web search under its own sub-budget -------------------------
    @property
    def web_search_enabled(self) -> bool:
        return bool(getattr(self.settings, "web_search", False))

    @property
    def web_search_fee(self) -> float:
        price_per_1000 = float(getattr(self.settings, "feed_search_price_per_1000", 2.50))
        return price_per_1000 / 1000.0

    def web_search(self, feature: str, messages, *, effort: str = "minimal",
                   max_output_tokens: int = 512, bucket: str | None = None) -> ChatResult:
        """One Ember web_search call (Responses ``web_search`` tool).

        Only runs when ``LITTLEMUSE_WEB_SEARCH=true``. Enforces the feed
        sub-budget (default $0.25 total under feature ``feed``) and the
        per-day query cap (default 4/day), and prices each query at
        $2.50/1,000 into the ledger on top of token cost."""
        if effort not in EFFORTS:
            raise ValueError(
                f"effort must be one of {EFFORTS} (never 'max'); got {effort!r}"
            )
        if not self.web_search_enabled:
            raise BudgetRefused(
                "web_search_off",
                "Web search is off (set LITTLEMUSE_WEB_SEARCH=true to enable it). "
                "The feed was built from memory, reminders, and inbox instead.",
            )
        s = self.settings
        fee = self.web_search_fee
        feed_budget = float(getattr(s, "feed_search_budget", 0.25))
        feed_spent = self.ledger.spent_by_feature().get("feed", {"spent": 0.0})["spent"]
        est = estimate_cost(estimate_tokens(messages), max_output_tokens) + fee
        if feed_spent + est > feed_budget:
            raise BudgetRefused(
                "feed_sub_budget",
                f"The feed search budget (${feed_budget:.2f} total) is used up. "
                "The feed fell back to memory, reminders, and inbox.",
            )
        max_per_day = int(getattr(s, "feed_search_max_per_day", 4))
        used_today = self.ledger.count_feature_today("feed")
        if used_today >= max_per_day:
            raise BudgetRefused(
                "feed_daily_cap",
                f"The feed search daily cap ({max_per_day} queries/day) is used up. "
                "The feed fell back to memory, reminders, and inbox.",
            )
        mode, effort2, max_out, bucket2, est_input = self._preflight(
            feature, messages, effort, max_output_tokens, bucket
        )
        turn_spent = _turn_spent.get()
        turn_spent = 0.0 if turn_spent is None else turn_spent
        t0 = time.monotonic()
        try:
            result = self._provider.create(
                model=s.model,
                messages=messages,
                effort=effort2,
                max_output_tokens=max_out,
                tools=[{"type": "web_search"}],
                prompt_cache_key=f"littlemuse-{feature}-v1",
                prompt_cache_retention=CACHE_RETENTION,
                json_schema=None,
            )
        except BudgetRefused:
            raise
        except Exception as exc:
            latency = (time.monotonic() - t0) * 1000
            self._record(feature, bucket2, "error", est_input, 0, 0, 0, "standard",
                         0.0, latency, f"{type(exc).__name__}: {exc}")
            raise
        return self._finish(
            feature, bucket2, result, mode, effort2, max_out, t0, turn_spent,
            extra_fee=fee,
        )

    def record_external_query(self, feature: str, fee: float, bucket: str | None = None,
                              detail: str = "external search query") -> None:
        """Price an external (non-Ember) source query into the ledger.

        Used for the Exa feed fallback: no token usage, one ledger row
        under feature ``feed`` carrying the per-query fee, so the feed
        sub-budget and daily cap still bind."""
        s = self.settings
        b = bucket or s.default_bucket
        feed_budget = float(getattr(s, "feed_search_budget", 0.25))
        feed_spent = self.ledger.spent_by_feature().get("feed", {"spent": 0.0})["spent"]
        if feed_spent + fee > feed_budget:
            raise BudgetRefused(
                "feed_sub_budget",
                f"The feed search budget (${feed_budget:.2f} total) is used up. "
                "The feed fell back to memory, reminders, and inbox.",
            )
        max_per_day = int(getattr(s, "feed_search_max_per_day", 4))
        if self.ledger.count_feature_today("feed") >= max_per_day:
            raise BudgetRefused(
                "feed_daily_cap",
                f"The feed search daily cap ({max_per_day} queries/day) is used up.",
            )
        self._record(feature, b, "ok", 0, 0, 0, 0, "standard", float(fee), 0.0, None)
        _ = detail

    def _preflight(self, feature, messages, effort, max_output_tokens, bucket):
        """All budget checks shared by chat() and chat_stream(). Eager.

        Returns (mode, effort, max_output_tokens, bucket, est_input) with
        terse-mode reductions applied. Raises BudgetRefused/TooLargeInput
        (with a refusal ledger row) exactly as chat() did before."""
        s = self.settings
        bucket = bucket or s.default_bucket
        mode = self.mode()
        if mode == "readonly":
            raise BudgetRefused("readonly", READONLY_MSG)
        if mode == "terse":
            effort = "minimal"
            max_output_tokens = min(max_output_tokens, TERSE_MAX_OUTPUT)

        est_input = estimate_tokens(messages)
        est_cost = estimate_cost(est_input, max_output_tokens)
        if est_input > MAX_INPUT_TOKENS:
            self._record(feature, bucket, "refused", est_input, 0, 0, 0, "standard",
                         0.0, 0.0, f"input ~{est_input} tokens exceeds 150K cap")
            raise TooLargeInput(est_input)

        spent = self.spent()
        turn_spent = _turn_spent.get()
        turn_spent = 0.0 if turn_spent is None else turn_spent
        bucket_spent = self.ledger.spent_by_bucket().get(bucket, {"spent": 0.0})["spent"]
        today_spent = self.ledger.spent_today()
        checks = [
            ("hard_stop", s.hard_stop, spent,
             f"this request (about ${est_cost:.4f} worst-case) would cross the "
             f"${s.hard_stop:.2f} budget hard stop"),
            ("abs_cap", s.abs_cap, spent,
             f"this request (about ${est_cost:.4f} worst-case) would cross the "
             f"${s.abs_cap:.2f} product cap"),
            ("daily_cap", s.daily_cap, today_spent,
             f"today's ${s.daily_cap:.2f} budget is used up"),
            ("per_turn_cap", s.per_turn_cap, turn_spent,
             f"this turn would cross the ${s.per_turn_cap:.2f} per-turn cap"),
        ]
        for name, cap, used, detail in checks:
            if cap is not None and used + est_cost > cap:
                self._record(feature, bucket, "refused", est_input, 0, 0, 0,
                             "standard", 0.0, 0.0, f"{name}: {detail}")
                raise BudgetRefused(
                    name,
                    f"Stopped that call to protect the budget: {detail}. "
                    "Your memory and budget page still work.",
                )
        bucket_cap = s.bucket_caps.get(bucket)
        if bucket_cap is None:
            bucket_cap = s.hard_stop
        if bucket_spent + est_cost > bucket_cap:
            self._record(feature, bucket, "refused", est_input, 0, 0, 0, "standard",
                         0.0, 0.0, f"bucket '{bucket}' cap ${bucket_cap:.2f}")
            raise BudgetRefused(
                "bucket_cap",
                f"The '{bucket}' budget bucket (${bucket_cap:.2f}) is used up. "
                "Your memory and budget page still work.",
            )
        return mode, effort, max_output_tokens, bucket, est_input

    def _finish(self, feature, bucket, result, mode, effort, max_output_tokens, t0, turn_spent, extra_fee: float = 0.0):
        """Price + ledger + turn tracking for a completed provider result."""
        latency = (time.monotonic() - t0) * 1000
        usage = result.usage or {}
        inp = int(usage.get("input_tokens", 0))
        cached = int(usage.get("cached_tokens", 0))
        out = int(usage.get("output_tokens", 0))
        reasoning = int(usage.get("reasoning_tokens", 0))
        cost, tier = price(inp, cached, out)
        cost += float(extra_fee or 0.0)  # e.g. web_search per-query fee
        # Record a gateway Responses->Chat Completions fallback on the row.
        fallback = getattr(getattr(self, "_provider", None), "last_fallback", None)
        if fallback:
            self._provider.last_fallback = None  # one row per fallback
        self._record(feature, bucket, "ok", inp, cached, out, reasoning, tier,
                     cost, latency, fallback)
        if turn_spent is not None and _turn_spent.get() is not None:
            _turn_spent.set(turn_spent + cost)
        return ChatResult(
            api="chat_completions" if fallback else "responses",
            text=result.text,
            tool_calls=result.tool_calls,
            usage={
                "input_tokens": inp,
                "cached_tokens": cached,
                "output_tokens": out,
                "reasoning_tokens": reasoning,
                "tier": tier,
            },
            cost_usd=cost,
            latency_ms=latency,
            cache_hit_pct=(100.0 * cached / inp) if inp else 0.0,
            mode=mode,
            effort=effort,
            max_output_tokens=max_output_tokens,
        )

    def _stream_wrap(self, gen, feature, bucket, mode, effort, max_output_tokens, est_input, turn_spent):
        """Drive a provider delta generator; ledger once, at the end."""
        t0 = time.monotonic()
        result = None
        while True:
            try:
                delta = next(gen)
            except StopIteration as stop:
                result = stop.value
                break
            except BudgetRefused:
                raise
            except Exception as exc:
                latency = (time.monotonic() - t0) * 1000
                self._record(feature, bucket, "error", est_input, 0, 0, 0, "standard",
                             0.0, latency, f"{type(exc).__name__}: {exc}")
                raise
            yield delta
        if result is None:
            result = ProviderResult(text="", usage={
                "input_tokens": est_input, "cached_tokens": 0,
                "output_tokens": 0, "reasoning_tokens": 0,
            })
        return self._finish(
            feature, bucket, result, mode, effort, max_output_tokens, t0, turn_spent
        )

    def _record(self, feature, bucket, status, inp, cached, out, reasoning,
                tier, cost, latency, error):
        self.ledger.record(
            feature=feature, bucket=bucket, model=self.settings.model,
            input_tokens=inp, cached_tokens=cached, output_tokens=out,
            reasoning_tokens=reasoning, tier=tier, cost_usd=cost,
            latency_ms=latency, status=status, error=error,
        )
