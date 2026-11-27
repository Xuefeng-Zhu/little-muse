"""Cheap router: zero-cost shortcuts + one minimal Ember call (M1).

route() returns {intent, needs_tools, effort, shortcut}. Trivial intents
(greetings, explicit "remember ..." commands, help, empty input) never touch
the model and never touch the ledger. Everything else is one Ember call at
effort minimal with structured JSON output.
"""
from __future__ import annotations

import json
import re

from .ember_client import EFFORTS, STABLE_PREFIX, BudgetRefused

ROUTER_SYSTEM = (
    STABLE_PREFIX
    + "\nYou route a household chat turn. Return ONLY a JSON object with keys "
    "intent (string), needs_tools (boolean), effort (one of minimal, low, medium)."
)

ROUTER_SCHEMA = {
    "type": "object",
    "properties": {
        "intent": {"type": "string"},
        "needs_tools": {"type": "boolean"},
        "effort": {"type": "string", "enum": list(EFFORTS)},
    },
    "required": ["intent", "needs_tools", "effort"],
    "additionalProperties": False,
}

INTENTS = {
    "chat", "smalltalk", "remember", "memory_query", "reminder", "help",
    "skill", "delegate", "artifact", "file_query", "goal", "browse",
}
_GREETING = re.compile(
    r"^(hi|hello|hey|yo|good (morning|afternoon|evening))\b", re.I
)
_REMEMBER = re.compile(r"^(please )?remember\s", re.I)


def _fallback(text: str) -> dict:
    low = text.lower()
    if "remember" in low:
        return {"intent": "remember", "needs_tools": True, "effort": "minimal"}
    if "remind" in low:
        return {"intent": "reminder", "needs_tools": True, "effort": "minimal"}
    if any(w in low for w in ("allerg", "peanut", "mia")):
        return {"intent": "memory_query", "needs_tools": True, "effort": "minimal"}
    return {"intent": "chat", "needs_tools": False, "effort": "low"}


def route(text: str, client, skills=None) -> dict:
    """Classify a user turn. Zero-cost shortcuts skip the model entirely.

    When a skills store is given and a skill's trigger matches the message,
    the router picks that skill directly (zero-cost, no model call)."""
    t = (text or "").strip()
    low = t.lower()
    if not t or (len(low) < 24 and _GREETING.match(low)):
        return {"intent": "smalltalk", "needs_tools": False, "effort": "minimal", "shortcut": True}
    if _REMEMBER.match(low):
        return {"intent": "remember", "needs_tools": True, "effort": "minimal", "shortcut": True}
    if low in ("help", "help me") or low.startswith("help me "):
        return {"intent": "help", "needs_tools": False, "effort": "minimal", "shortcut": True}
    if skills is not None:
        try:
            picked = skills.pick(t)
        except Exception:
            picked = None
        if picked is not None:
            return {
                "intent": "skill",
                "needs_tools": True,
                "effort": "minimal",
                "shortcut": True,
                "skill": picked["name"],
            }
    if "delegate" in low or "in parallel" in low:
        return {"intent": "delegate", "needs_tools": True, "effort": "low", "shortcut": True}
    if "make artifact" in low:
        return {"intent": "artifact", "needs_tools": True, "effort": "low", "shortcut": True}
    if "search my files" in low:
        return {"intent": "file_query", "needs_tools": True, "effort": "low", "shortcut": True}
    if "goal" in low:
        return {"intent": "goal", "needs_tools": True, "effort": "low", "shortcut": True}
    if "browse" in low or "http" in low:
        return {"intent": "browse", "needs_tools": True, "effort": "low", "shortcut": True}

    res = client.chat(
        "router",
        [
            {"role": "system", "content": ROUTER_SYSTEM},
            {"role": "user", "content": f'Message: "{t}"'},
        ],
        effort="minimal",
        max_output_tokens=128,
        json_schema=ROUTER_SCHEMA,
    )
    try:
        parsed = json.loads(res.text)
        intent = parsed.get("intent", "chat")
        if intent not in INTENTS:
            intent = "chat"
        effort = parsed.get("effort", "low")
        if effort not in EFFORTS:
            effort = "low"
        return {
            "intent": intent,
            "needs_tools": bool(parsed.get("needs_tools", False)),
            "effort": effort,
            "shortcut": False,
        }
    except (ValueError, TypeError, AttributeError):
        decided = _fallback(t)
        decided["shortcut"] = False
        return decided
