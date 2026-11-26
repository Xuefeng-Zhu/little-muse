"""Daily briefing (M4): one cached minimal-effort Ember call per day.

``BriefingStore`` keeps one row per calendar day (UTC). The first Home load
of a day spends one ``briefing`` call at effort ``minimal``; every later
load that day reuses the cached text with zero spend. When the model is
blocked (read-only/terse cap), the briefing degrades to a local one-liner
from reminders — never a refusal.
"""
from __future__ import annotations

import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from .ember_client import STABLE_PREFIX

SCHEMA = """
CREATE TABLE IF NOT EXISTS briefings (
    day TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'model',
    created REAL NOT NULL,
    cost_usd REAL NOT NULL DEFAULT 0
);
"""

BRIEFING_SYSTEM = (
    STABLE_PREFIX
    + "\nWrite a one-line daily briefing for the Lin household: today's "
    "reminders and tone only, no greeting preamble. Keep it under 30 words."
)


def today_iso(now: float | None = None) -> str:
    ts = time.time() if now is None else float(now)
    return datetime.fromtimestamp(ts, timezone.utc).date().isoformat()


class BriefingStore:
    """One briefing per day, cached after a single minimal-effort call."""

    def __init__(self, db_path):
        self.db_path = Path(db_path)
        self._lock = threading.RLock()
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

    def get(self, day: str | None = None) -> dict | None:
        day = day or today_iso()
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT day, text, source, created, cost_usd FROM briefings WHERE day=?",
                    (day,),
                ).fetchone()
            finally:
                con.close()
        if not row:
            return None
        return {"day": row[0], "text": row[1], "source": row[2],
                "created": row[3], "cost_usd": row[4], "cached": True}

    def put(self, text: str, day: str | None = None, source: str = "model",
            cost_usd: float = 0.0) -> dict:
        day = day or today_iso()
        with self._lock:
            con = self._connect()
            try:
                con.execute(
                    "INSERT OR REPLACE INTO briefings (day, text, source, created, cost_usd) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (day, (text or "").strip(), source, time.time(), float(cost_usd)),
                )
                con.commit()
            finally:
                con.close()
        row = self.get(day)
        if row is not None:
            row["cached"] = False
        return row


def daily_context(scheduler=None, memory_store=None, parts_limit: int = 6) -> str:
    lines = []
    if scheduler is not None:
        try:
            for item in scheduler.list_items(status="active")[:parts_limit]:
                lines.append(f"- {item['kind']}: {item['title']}")
        except Exception:
            pass
    if memory_store is not None:
        try:
            hits = memory_store.search("daycare pickup week", top_k=3)
        except Exception:
            hits = []
        for hit in hits or []:
            lines.append(f"- [{hit['path']}] {hit['snippet'][:120]}")
    return "\n".join(lines) if lines else "A quiet household day."


def fallback_briefing(scheduler=None) -> str:
    if scheduler is None:
        return "Today is a quiet household day (briefing unavailable — budget is on pause)."
    try:
        items = scheduler.list_items(status="active")[:3]
    except Exception:
        items = []
    if not items:
        return "Today is a quiet household day."
    titles = ", ".join(i["title"] for i in items)
    return f"Today: {titles}."


def get_or_create_briefing(client, briefings: BriefingStore, context_text: str,
                             day: str | None = None, scheduler=None) -> dict:
    """Cached briefing: one minimal-effort Ember call per day, reused all day."""
    day = day or today_iso()
    cached = briefings.get(day)
    if cached is not None:
        return cached
    from .ember_client import BudgetRefused

    messages = [
        {"role": "system", "content": BRIEFING_SYSTEM},
        {"role": "user", "content": "Today's notes:\n" + (context_text or "")},
    ]
    try:
        res = client.chat(
            "briefing", messages, effort="minimal", max_output_tokens=256,
            bucket=getattr(client.settings, "briefing_bucket", "demo"),
        )
    except BudgetRefused:
        text = fallback_briefing(scheduler)
        return briefings.put(text, day=day, source="fallback", cost_usd=0.0)
    text = (res.text or "").strip() or fallback_briefing(scheduler)
    return briefings.put(text, day=day, source="model", cost_usd=res.cost_usd)
