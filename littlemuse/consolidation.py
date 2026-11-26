"""Memory consolidation review (M4): nightly proposals, nothing auto-applied.

One low-effort Ember call reads the day's daily note and returns structured
proposals (merge / update / forget). Each proposal becomes an approval card;
memory only changes when the user approves and the approval executes.
"""
from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from pathlib import Path

from .ember_client import STABLE_PREFIX

CONSOLIDATION_TITLE = "Memory consolidation (nightly)"

CONSOLIDATION_SYSTEM = (
    STABLE_PREFIX
    + "\nYou review one day of household notes and propose memory edits. "
    "Return ONLY JSON: {\"proposals\": [{\"action\": one of merge/update/forget, "
    "\"path\": memory file path, \"content\": full replacement file content, "
    "\"note\": short reason}]}, or {\"proposals\": []} if nothing should change."
)

CONSOLIDATION_SCHEMA = {
    "type": "object",
    "properties": {
        "proposals": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "action": {"type": "string", "enum": ["merge", "update", "forget"]},
                    "path": {"type": "string"},
                    "content": {"type": "string"},
                    "note": {"type": "string"},
                },
                "required": ["action", "path", "content", "note"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["proposals"],
    "additionalProperties": False,
}


def daily_note_path(day_iso: str) -> str:
    return f"daily/{day_iso}.md"


def find_daily_note(memory_store, day_iso: str | None = None) -> tuple[str, str] | None:
    """(rel, text) for the day's note, or None when there is nothing to review."""
    if memory_store is None:
        return None
    day_iso = day_iso or datetime.now(timezone.utc).date().isoformat()
    candidates = [daily_note_path(day_iso)]
    try:
        candidates += [p for p in memory_store.list_files() if p.startswith("daily/")][-2:]
    except Exception:
        pass
    seen = set()
    for rel in candidates:
        if rel in seen:
            continue
        seen.add(rel)
        try:
            text = memory_store.read(rel)
        except (FileNotFoundError, ValueError, OSError):
            continue
        if text.strip():
            return rel, text
    return None


def parse_proposals(text: str) -> list[dict]:
    try:
        data = json.loads(text or "{}")
    except (ValueError, TypeError):
        return []
    proposals = data.get("proposals") if isinstance(data, dict) else None
    if not isinstance(proposals, list):
        return []
    clean = []
    for p in proposals:
        if not isinstance(p, dict):
            continue
        action = str(p.get("action") or "update")
        if action not in ("merge", "update", "forget"):
            action = "update"
        path = str(p.get("path") or "").strip()
        if not path:
            continue
        clean.append({
            "action": action,
            "path": path,
            "content": str(p.get("content") or ""),
            "note": str(p.get("note") or ""),
        })
    return clean[:8]


def run_consolidation(client, memory_store, approvals, day_iso: str | None = None) -> dict:
    """One low-effort call over the daily note -> approval cards.

    Returns {day, proposals, approval_ids, error}. Memory itself is never
    touched here; only approved cards change it later.
    """
    found = find_daily_note(memory_store, day_iso)
    day = day_iso or datetime.now(timezone.utc).date().isoformat()
    if found is None:
        return {"day": day, "proposals": [], "approval_ids": [], "error": None}
    rel, text = found
    from .ember_client import BudgetRefused

    messages = [
        {"role": "system", "content": CONSOLIDATION_SYSTEM},
        {"role": "user", "content": f"Day note {rel}:\n{text[:4000]}"},
    ]
    try:
        res = client.chat(
            "consolidation", messages, effort="low", max_output_tokens=1024,
            json_schema=CONSOLIDATION_SCHEMA,
        )
    except BudgetRefused as exc:
        return {"day": day, "proposals": [], "approval_ids": [], "error": exc.friendly}
    proposals = parse_proposals(res.text)
    approval_ids = []
    for p in proposals:
        card = approvals.propose(
            "memory_write",
            f"Memory {p['action']}: {p['path']} — {p['note'][:80]}",
            {"path": p["path"], "content": p["content"]},
        )
        approval_ids.append(card["id"])
    return {
        "day": day,
        "proposals": proposals,
        "approval_ids": approval_ids,
        "cost_usd": res.cost_usd,
        "error": None,
    }


def ensure_consolidation_schedule(scheduler, time_of_day: str = "23:00") -> dict | None:
    """Ensure the nightly consolidation automation exists (idempotent)."""
    try:
        existing = [
            item for item in scheduler.list_items(kind="automation", status="active")
            if item["title"] == CONSOLIDATION_TITLE
        ]
    except Exception:
        return None
    if existing:
        return existing[0]
    try:
        return scheduler.create(
            "automation",
            title=CONSOLIDATION_TITLE,
            body="Review today's daily memory note and propose memory edits (merge, update, or forget) as approval cards.",
            schedule_kind="daily",
            time_of_day=time_of_day,
        )
    except Exception:
        return None
