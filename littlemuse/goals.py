"""Goals (M4): user goals with milestones and progress, stored in SQLite.

A goal has a title, an optional description, and a 0-100 progress. Progress
comes from the stored value, or — when milestones exist — from the share of
done milestones. The agent updates goals through the ``goal_update`` tool
(see agent.py); the weekly check-in automation (see app.py) summarizes
active goals into the Timeline every week.
"""
from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    progress INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    created REAL NOT NULL,
    updated REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS goal_milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id INTEGER NOT NULL REFERENCES goals(id),
    title TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    created REAL NOT NULL
);
"""

DEMO_GOALS = [
    {
        "title": "Save for Mia's birthday",
        "description": "Set aside a little each week for Mia's birthday (fictional demo goal).",
        "progress": 25,
        "milestones": ["Pick a cake flavor (nut-free)", "Buy the gift", "Book the venue"],
        "done": [True, False, False],
    },
    {
        "title": "Meal-prep Sundays",
        "description": "Prep three dinners on Sunday to keep weeknights calm (fictional demo goal).",
        "progress": 10,
        "milestones": ["Write the Sunday menu", "Shop at Corner Market"],
        "done": [False, False],
    },
]

GOAL_CHECKIN_TITLE = "Weekly goal check-in"


def _clamp(n: int) -> int:
    return max(0, min(100, int(n or 0)))


class GoalsStore:
    """SQLite-backed goals + milestones."""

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

    def ensure_seed(self) -> None:
        """Seed two fictional demo goals once. Idempotent."""
        with self._lock:
            con = sqlite3.connect(str(self.db_path))
            try:
                count = con.execute("SELECT COUNT(*) FROM goals").fetchone()[0]
                if count:
                    return
                now = time.time()
                for goal in DEMO_GOALS:
                    cur = con.execute(
                        "INSERT INTO goals (title, description, progress, status, created, updated) "
                        "VALUES (?, ?, ?, 'active', ?, ?)",
                        (goal["title"], goal["description"], _clamp(goal["progress"]), now, now),
                    )
                    gid = cur.lastrowid
                    for title, done in zip(goal["milestones"], goal["done"]):
                        con.execute(
                            "INSERT INTO goal_milestones (goal_id, title, done, created) "
                            "VALUES (?, ?, ?, ?)",
                            (gid, title, 1 if done else 0, now),
                        )
                con.commit()
            finally:
                con.close()

    @staticmethod
    def _goal(r) -> dict:
        return {
            "id": r[0], "title": r[1], "description": r[2],
            "progress": r[3], "status": r[4], "created": r[5], "updated": r[6],
        }

    def _milestones(self, con, goal_id: int) -> list:
        rows = con.execute(
            "SELECT id, goal_id, title, done, created FROM goal_milestones "
            "WHERE goal_id=? ORDER BY id",
            (goal_id,),
        ).fetchall()
        return [
            {"id": r[0], "goal_id": r[1], "title": r[2], "done": bool(r[3]), "created": r[4]}
            for r in rows
        ]

    def _attach(self, goal: dict, con) -> dict:
        ms = self._milestones(con, goal["id"])
        total = len(ms)
        done = sum(1 for m in ms if m["done"])
        goal["milestones"] = ms
        goal["milestones_done"] = done
        goal["milestones_total"] = total
        return goal

    def create_goal(self, title: str, description: str = "",
                    progress: int = 0) -> dict:
        title = (title or "").strip()
        if not title:
            raise ValueError("goal title is empty")
        now = time.time()
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO goals (title, description, progress, status, created, updated) "
                    "VALUES (?, ?, ?, 'active', ?, ?)",
                    (title, description or "", _clamp(progress), now, now),
                )
                con.commit()
                row = con.execute(
                    "SELECT id, title, description, progress, status, created, updated "
                    "FROM goals WHERE id=?",
                    (cur.lastrowid,),
                ).fetchone()
            finally:
                con.close()
            return self._attach(self._goal(row), self._connect())

    def get(self, goal_id: int) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT id, title, description, progress, status, created, updated "
                    "FROM goals WHERE id=?",
                    (goal_id,),
                ).fetchone()
                return self._attach(self._goal(row), con) if row else None
            finally:
                con.close()

    def list_goals(self, status: str | None = None) -> list:
        sql = (
            "SELECT id, title, description, progress, status, created, updated "
            "FROM goals WHERE 1=1"
        )
        params: list = []
        if status:
            sql += " AND status=?"; params.append(status)
        sql += " ORDER BY id"
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(sql, params).fetchall()
                return [self._attach(self._goal(r), con) for r in rows]
            finally:
                con.close()

    def set_status(self, goal_id: int, status: str) -> dict | None:
        if status not in ("active", "done", "archived"):
            raise ValueError(f"bad goal status {status!r}")
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "UPDATE goals SET status=?, updated=? WHERE id=?",
                    (status, time.time(), goal_id),
                )
                con.commit()
                if cur.rowcount == 0:
                    return None
            finally:
                con.close()
        return self.get(goal_id)

    def delete(self, goal_id: int) -> bool:
        with self._lock:
            con = self._connect()
            try:
                con.execute("DELETE FROM goal_milestones WHERE goal_id=?", (goal_id,))
                cur = con.execute("DELETE FROM goals WHERE id=?", (goal_id,))
                con.commit()
                return cur.rowcount > 0
            finally:
                con.close()

    def update_progress(self, goal_id: int, progress: int) -> dict | None:
        progress = _clamp(progress)
        # Reaching 100% completes the goal (moves it to the Goals section);
        # dropping below reopens it. Archived stays untouched.
        status = "done" if progress >= 100 else "active"
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "UPDATE goals SET progress=?, status=CASE WHEN status='archived' "
                    "THEN status ELSE ? END, updated=? WHERE id=?",
                    (progress, status, time.time(), goal_id),
                )
                con.commit()
                if cur.rowcount == 0:
                    return None
            finally:
                con.close()
        return self.get(goal_id)

    def add_milestone(self, goal_id: int, title: str) -> dict | None:
        title = (title or "").strip()
        if not title:
            raise ValueError("milestone title is empty")
        now = time.time()
        with self._lock:
            con = self._connect()
            try:
                exists = con.execute(
                    "SELECT 1 FROM goals WHERE id=?", (goal_id,)
                ).fetchone()
                if not exists:
                    return None
                cur = con.execute(
                    "INSERT INTO goal_milestones (goal_id, title, done, created) "
                    "VALUES (?, ?, 0, ?)",
                    (goal_id, title, now),
                )
                con.commit()
                mid = cur.lastrowid
            finally:
                con.close()
        goal = self.get(goal_id)
        if goal is None:
            return None
        for m in goal["milestones"]:
            if m["id"] == mid:
                return m
        return None

    def set_milestone_done(self, milestone_id: int, done: bool) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "UPDATE goal_milestones SET done=? WHERE id=?",
                    (1 if done else 0, milestone_id),
                )
                con.commit()
                if cur.rowcount == 0:
                    return None
                row = con.execute(
                    "SELECT goal_id FROM goal_milestones WHERE id=?", (milestone_id,)
                ).fetchone()
                gid = row[0] if row else None
                if gid is not None:
                    total = con.execute(
                        "SELECT COUNT(*) FROM goal_milestones WHERE goal_id=?", (gid,)
                    ).fetchone()[0]
                    done_count = con.execute(
                        "SELECT COUNT(*) FROM goal_milestones WHERE goal_id=? AND done=1", (gid,)
                    ).fetchone()[0]
                    if total:
                        pct = _clamp(round(100 * done_count / total))
                        st = "done" if pct >= 100 else "active"
                        con.execute(
                            "UPDATE goals SET progress=?, status=CASE WHEN "
                            "status='archived' THEN status ELSE ? END, updated=? "
                            "WHERE id=?",
                            (pct, st, time.time(), gid),
                        )
                        con.commit()
            finally:
                con.close()
        return self.get(gid) if gid is not None else None

    def check_in_text(self) -> str:
        """Zero-spend weekly check-in summary of active goals."""
        active = [
            g for g in self.list_goals(status="active")
        ]
        if not active:
            return "No active goals this week."
        lines = ["Weekly goal check-in:"]
        for g in active:
            lines.append(
                f"- {g['title']}: {g['progress']}% "
                f"({g['milestones_done']}/{g['milestones_total']} milestones done)"
            )
        return "\n".join(lines)


def ensure_goal_checkin_automation(scheduler) -> dict | None:
    """Ensure a weekly goal check-in automation exists (idempotent)."""
    from .scheduler import next_run_for

    try:
        existing = [
            item for item in scheduler.list_items(kind="automation", status="active")
            if item["title"] == GOAL_CHECKIN_TITLE
        ]
    except Exception:
        return None
    if existing:
        return existing[0]
    try:
        nxt = next_run_for("weekly", time_of_day="09:00", weekday=0)
    except ValueError:
        return None
    import time as _t

    now = _t.time()
    try:
        return scheduler.create(
            "automation",
            title=GOAL_CHECKIN_TITLE,
            body="Summarize progress on my goals and suggest one next step for each.",
            schedule_kind="weekly",
            time_of_day="09:00",
            weekday=0,
            now=now,
        )
    except Exception:
        return None
