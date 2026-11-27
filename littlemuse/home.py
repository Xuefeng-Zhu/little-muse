"""Home dashboard (M4): everything at a glance, assembled zero/low-spend.

``build_home`` gathers today's reminders/due tasks, pending approvals,
the latest feed items, active goals with progress, the budget gauge
(spent/remaining/runway), and the one-line daily briefing (one cached
minimal-effort call per day via briefing.py). Only the briefing may
spend — everything else is local SQLite/Markdown reads.
"""
from __future__ import annotations

import time
from datetime import datetime, timezone

from .briefing import daily_context, get_or_create_briefing, today_iso


def _today_bounds(now: float | None = None):
    ts = time.time() if now is None else float(now)
    dt = datetime.fromtimestamp(ts, timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    start = dt.timestamp()
    return start, start + 86400


def build_home(*, client, scheduler=None, approvals=None,
               feed_store=None, goals=None, briefings=None,
               memory_store=None, day: str | None = None,
               now: float | None = None, agentmail=None) -> dict:
    day = day or today_iso(now)
    start, end = _today_bounds(now)

    due_today = []
    if scheduler is not None:
        try:
            items = scheduler.list_items(status="active")
        except Exception:
            items = []
        for item in items:
            nxt = float(item.get("next_run") or 0)
            if nxt <= end:
                due_today.append(item)
    due_now = []
    if scheduler is not None:
        try:
            due_now = scheduler.due(now)
        except Exception:
            due_now = []

    pending_approvals = []
    if approvals is not None:
        try:
            pending_approvals = approvals.list_approvals(status="pending")
        except Exception:
            pending_approvals = []

    feed_items: list = []
    if feed_store is not None:
        try:
            feed_items = feed_store.latest(limit=5)
        except Exception:
            feed_items = []

    goals_out: list = []
    if goals is not None:
        try:
            goals_out = [g for g in goals.list_goals(status="active")]
        except Exception:
            goals_out = []

    budget = client.budget()

    briefing = None
    if briefings is not None and client is not None:
        briefing = get_or_create_briefing(
            client, briefings, daily_context(scheduler, memory_store), day=day,
            scheduler=scheduler,
        )

    return {
        "day": day,
        "briefing": briefing,
        "due_today": due_today,
        "due_now": due_now,
        "approvals": {"pending_count": len(pending_approvals),
                      "pending": pending_approvals},
        "agentmail": agentmail or {},
        "feed": feed_items,
        "goals": goals_out,
        "budget": {
            "spent": budget["spent"],
            "remaining": budget["remaining"],
            "hard_stop": budget["hard_stop"],
            "abs_cap": budget["abs_cap"],
            "spent_pct": budget["spent_pct"],
            "mode": budget["mode"],
            "projected_days": budget["projected_days"],
            "cache_hit_pct": budget["cache_hit_pct"],
            "today_spent": budget["today_spent"],
        },
    }
