"""Ideas (M4): suggestions derived from memory + reminders, stored in SQLite.

The agent (or the daily generator) proposes ideas; each one is accepted
(turning into a task/reminder/approval/memory fact) or dismissed. Accepting
an idea executes the linked action immediately: reminders/tasks go to the
scheduler, approvals become approval cards (never executed without the
user's separate approval), memory facts become approval cards too.
"""
from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS ideas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'reminder',
    payload TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'open',
    created REAL NOT NULL,
    decided REAL
);
"""

KINDS = ("reminder", "task", "approval", "memory")


class IdeasStore:
    """SQLite-backed ideas queue."""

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
            self.ensure_seed()

    def _connect(self):
        self.ensure()
        return sqlite3.connect(str(self.db_path))

    import json as _json

    def _row(self, r) -> dict:
        return {
            "id": r[0], "title": r[1], "body": r[2], "kind": r[3],
            "payload": self._json.loads(r[4] or "{}"),
            "status": r[5], "created": r[6], "decided": r[7],
        }

    def create_idea(self, title: str, body: str = "", kind: str = "reminder",
                    payload: dict | None = None) -> dict:
        title = (title or "").strip()
        if not title:
            raise ValueError("idea title is empty")
        if kind not in KINDS:
            raise ValueError(f"kind must be one of {KINDS}; got {kind!r}")
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO ideas (title, body, kind, payload, status, created) "
                    "VALUES (?, ?, ?, ?, 'open', ?)",
                    (title, body or "", kind, self._json.dumps(payload or {}), time.time()),
                )
                con.commit()
                return self.get(cur.lastrowid)
            finally:
                con.close()

    def get(self, idea_id: int) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT id, title, body, kind, payload, status, created, decided "
                    "FROM ideas WHERE id=?",
                    (idea_id,),
                ).fetchone()
            finally:
                con.close()
        return self._row(row) if row else None

    def list_ideas(self, status: str | None = None) -> list:
        sql = (
            "SELECT id, title, body, kind, payload, status, created, decided "
            "FROM ideas WHERE 1=1"
        )
        params: list = []
        if status:
            sql += " AND status=?"; params.append(status)
        sql += " ORDER BY id"
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(sql, params).fetchall()
            finally:
                con.close()
        return [self._row(r) for r in rows]

    def ensure_seed(self) -> None:
        """Seed two fictional demo ideas once. Idempotent."""
        with self._lock:
            con = sqlite3.connect(str(self.db_path))
            try:
                count = con.execute("SELECT COUNT(*) FROM ideas").fetchone()[0]
                if count:
                    return
                now = time.time()
                seeds = [
                    ("Pack a nut-free lunch for Mia tomorrow",
                     "From Mia's allergy note: pack a peanut-free lunch and label it.",
                     "reminder", {"title": "Pack Mia's nut-free lunch",
                                   "message": "Pack a peanut-free lunch for Mia (see people/mia.md)."}),
                    ("Batch Sunday meal prep",
                     "From the weekly-meal-plan skill: prep three dinners on Sunday.",
                     "task", {"title": "Sunday meal prep",
                              "message": "Prep three weeknight dinners (nut-free for Mia).",
                              "schedule_kind": "weekly", "time_of_day": "10:00", "weekday": 6}),
                ]
                for title, body, kind, payload in seeds:
                    con.execute(
                        "INSERT INTO ideas (title, body, kind, payload, status, created) "
                        "VALUES (?, ?, ?, ?, 'open', ?)",
                        (title, body, kind, self._json.dumps(payload), now - 3600),
                    )
                con.commit()
            finally:
                con.close()

    def dismiss(self, idea_id: int) -> dict | None:
        current = self.get(idea_id)
        if current is None:
            return None
        if current["status"] != "open":
            raise ValueError(f"idea {idea_id} is already {current['status']}")
        with self._lock:
            con = self._connect()
            try:
                con.execute(
                    "UPDATE ideas SET status='dismissed', decided=? WHERE id=?",
                    (time.time(), idea_id),
                )
                con.commit()
            finally:
                con.close()
        return self.get(idea_id)

    def accept(self, idea_id: int, scheduler=None, approvals=None) -> dict:
        """Turn an open idea into a task/reminder/approval. Returns receipt dict."""
        current = self.get(idea_id)
        if current is None:
            raise ValueError("idea not found")
        if current["status"] != "open":
            raise ValueError(f"idea {idea_id} is already {current['status']}")
        kind = current["kind"]
        payload = current["payload"] or {}
        receipt: dict = {}
        if kind in ("reminder", "task"):
            if scheduler is None:
                raise ValueError("scheduler is not available")
            schedule_kind = str(payload.get("schedule_kind", "once"))
            run_at = payload.get("run_at")
            if schedule_kind == "once" and run_at is None:
                run_at = time.time() + 3600
            item = scheduler.create(
                "reminder" if kind == "reminder" else "task",
                title=str(payload.get("title") or current["title"]),
                body=str(payload.get("message", "")),
                schedule_kind=schedule_kind,
                run_at=run_at,
                time_of_day=payload.get("time_of_day"),
                weekday=payload.get("weekday"),
                cron=payload.get("cron"),
            )
            receipt = {"kind": kind, "id": item["id"], "title": item["title"]}
        elif kind == "approval":
            if approvals is None:
                raise ValueError("approvals are not available")
            approval = approvals.propose(
                str(payload.get("approval_kind", "email_draft")),
                str(payload.get("title") or current["title"]),
                dict(payload.get("approval_payload") or {}),
            )
            receipt = {"kind": "approval", "id": approval["id"], "title": approval["title"]}
        elif kind == "memory":
            if approvals is None:
                raise ValueError("approvals are not available")
            approval = approvals.propose(
                "memory_remember",
                str(payload.get("title") or f"Remember: {current['title']}"),
                {"fact": str(payload.get("fact") or current["body"] or current["title"])},
            )
            receipt = {"kind": "memory", "id": approval["id"], "title": approval["title"],
                       "approval_id": approval["id"]}
        else:
            raise ValueError(f"unknown idea kind {kind!r}")
        with self._lock:
            con = self._connect()
            try:
                con.execute(
                    "UPDATE ideas SET status='accepted', decided=? WHERE id=?",
                    (time.time(), idea_id),
                )
                con.commit()
            finally:
                con.close()
        updated = self.get(idea_id)
        return {"idea": updated, "receipt": receipt}


def suggest_ideas(memory_store=None, scheduler=None, approvals=None, existing_titles=None) -> list[dict]:
    """Rule-based idea generator over memory + reminders (zero spend).

    Returns [{title, body, kind, payload}]; skips titles already open.
    """
    seen = set(t.lower() for t in (existing_titles or []))

    def fresh(title: str) -> bool:
        return title.lower() not in seen

    out: list[dict] = []
    memory_text = ""
    if memory_store is not None:
        try:
            for rel in memory_store.list_files():
                if rel.startswith("daily/"):
                    continue
                try:
                    memory_text += memory_store.read(rel).lower() + "\n"
                except (FileNotFoundError, ValueError, OSError):
                    continue
        except Exception:
            memory_text = ""
    if "peanut" in memory_text or "allerg" in memory_text:
        title = "Pack a nut-free snack for Mia"
        if fresh(title):
            out.append({
                "title": title,
                "body": "From Mia's allergy note: double-check any snack is peanut-free before it goes in the bag.",
                "kind": "reminder",
                "payload": {"title": "Check Mia's snack is nut-free",
                            "message": "Verify the snack is peanut-free (see people/mia.md)."},
            })
    if "daycare" in memory_text or "pickup" in memory_text:
        title = "Set a daily 4:45pm pickup nudge"
        if fresh(title):
            out.append({
                "title": title,
                "body": "Daycare pickup is 5pm; a 4:45pm nudge leaves buffer on busy days.",
                "kind": "reminder",
                "payload": {"title": "Daycare pickup nudge",
                            "message": "Leave now for 5pm pickup.",
                            "schedule_kind": "daily", "time_of_day": "16:45"},
            })
    if scheduler is not None:
        try:
            items = scheduler.list_items(status="active")
        except Exception:
            items = []
        recurring = [i for i in items if i.get("schedule_kind") in ("weekly", "daily", "cron")]
        if recurring:
            title = "Review this week's recurring items"
            if fresh(title):
                first = recurring[0].get("title", "your schedule")
                out.append({
                    "title": title,
                    "body": f"You have {len(recurring)} recurring item(s), starting with '{first}'. A quick Sunday review keeps them current.",
                    "kind": "approval",
                    "payload": {"title": "Review recurring items",
                                "approval_kind": "reminder",
                                "approval_payload": {"title": "Review recurring items",
                                                     "message": "Sunday review of recurring reminders."}},
                })
    if not out:
        title = "Plan Sunday groceries"
        if fresh(title):
            out.append({
                "title": title,
                "body": "From Corner Market notes: rice, eggs, vegetables, fruit, oat milk.",
                "kind": "reminder",
                "payload": {"title": "Sunday grocery run",
                            "message": "Rice, eggs, vegetables, fruit, oat milk at Corner Market.",
                            "schedule_kind": "weekly", "time_of_day": "10:00", "weekday": 6},
            })
    return out[:5]
