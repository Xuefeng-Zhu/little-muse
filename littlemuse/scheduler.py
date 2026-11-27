"""Reminders, recurring tasks, and automations on SQLite (M2).

One-off reminders, recurring tasks (daily/weekly/cron), and automations
(a saved prompt the agent runs on a schedule under the "automation"
budget bucket). In-process ticker: SQLite is the source of truth, so a
restart catches up — overdue items fire once at startup and are recorded
as late deliveries.
"""
from __future__ import annotations

import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS schedule_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    schedule_kind TEXT NOT NULL,
    run_at REAL,
    time_of_day TEXT,
    weekday INTEGER,
    cron TEXT,
    next_run REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created REAL NOT NULL,
    last_run REAL
);
CREATE TABLE IF NOT EXISTS deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL REFERENCES schedule_items(id),
    ts REAL NOT NULL,
    late INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sched_status ON schedule_items(status, next_run);
"""

KINDS = ("reminder", "task", "automation")
SCHEDULE_KINDS = ("once", "daily", "weekly", "cron")
LATE_AFTER_SECONDS = 60  # overdue by more than this counts as a late delivery


# --- schedule math -----------------------------------------------------------

def _parse_iso(ts_text: str) -> float:
    dt = datetime.fromisoformat((ts_text or "").replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.timestamp()


def _today_at(time_of_day: str, after: datetime) -> datetime:
    hh, mm = (int(p) for p in (time_of_day or "07:00").split(":"))
    cand = after.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if cand <= after:
        cand += timedelta(days=1)
    return cand


def _cron_parts(expr: str) -> list:
    fields = (expr or "").split()
    if len(fields) != 5:
        raise ValueError(f"cron needs 5 fields, got {expr!r}")
    return fields


def _cron_match_part(part: str, value: int, lo: int, hi: int) -> bool:
    for chunk in part.split(","):
        chunk = chunk.strip()
        if not chunk:
            continue
        if "/" in chunk:
            base, step_s = chunk.split("/", 1)
            step = int(step_s)
        else:
            base, step = chunk, 1
        if base == "*":
            start, end = lo, hi
        elif "-" in base:
            start_s, end_s = base.split("-", 1)
            start, end = int(start_s), int(end_s)
        else:
            start = end = int(base)
            if "/" in chunk:
                end = hi
        if start <= value <= end and (step == 1 or (value - start) % step == 0):
            return True
    return False


def _cron_matches(fields: list, dt: datetime) -> bool:
    # Python weekday(): Mon=0..Sun=6; cron: Sun=0 (or 7)..Sat=6
    cron_dow = (dt.weekday() + 1) % 7
    minute, hour, dom, month, dow = fields
    # cron accepts 7 as Sunday too; test both spellings of Sunday
    dow_match = _cron_match_part(dow, cron_dow, 0, 6) or (
        cron_dow == 0 and _cron_match_part(dow, 7, 0, 7)
    )
    return (
        _cron_match_part(minute, dt.minute, 0, 59)
        and _cron_match_part(hour, dt.hour, 0, 23)
        and _cron_match_part(dom, dt.day, 1, 31)
        and _cron_match_part(month, dt.month, 1, 12)
        and dow_match
    )


def cron_next(expr: str, after_ts: float) -> float:
    """Next timestamp strictly after `after_ts` matching a 5-field cron expr."""
    fields = _cron_parts(expr)
    start = datetime.fromtimestamp(after_ts, tz=timezone.utc).replace(
        second=0, microsecond=0
    ) + timedelta(minutes=1)
    for _ in range(525_601):  # ~1 year of minutes
        if _cron_matches(fields, start):
            return start.timestamp()
        start += timedelta(minutes=1)
    raise ValueError(f"no next occurrence for cron {expr!r} within a year")


def next_run_for(schedule_kind: str, *, run_at: float | None = None,
                 time_of_day: str | None = None, weekday: int | None = None,
                 cron: str | None = None, after_ts: float | None = None) -> float:
    """Next run timestamp for a schedule spec, strictly after `after_ts`."""
    after = time.time() if after_ts is None else float(after_ts)
    if schedule_kind == "once":
        if run_at is None:
            raise ValueError("once schedule needs run_at")
        return float(run_at)
    after_dt = datetime.fromtimestamp(after, tz=timezone.utc)
    if schedule_kind == "daily":
        return _today_at(time_of_day or "07:00", after_dt).timestamp()
    if schedule_kind == "weekly":
        if weekday is None or not (0 <= int(weekday) <= 6):
            raise ValueError("weekly schedule needs weekday 0-6 (Mon=0)")
        hh, mm = (int(p) for p in (time_of_day or "07:00").split(":"))
        cand = (after_dt + timedelta(days=(int(weekday) - after_dt.weekday()) % 7)).replace(
            hour=hh, minute=mm, second=0, microsecond=0
        )
        if cand <= after_dt:
            cand += timedelta(days=7)
        return cand.timestamp()
    if schedule_kind == "cron":
        if not cron:
            raise ValueError("cron schedule needs a cron expression")
        return cron_next(cron, after)
    raise ValueError(f"unknown schedule_kind {schedule_kind!r}")


# --- store -------------------------------------------------------------------

class SchedulerStore:
    """SQLite-backed schedule items + delivery log."""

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

    @staticmethod
    def _item(r) -> dict:
        return {
            "id": r[0], "kind": r[1], "title": r[2], "body": r[3],
            "schedule_kind": r[4], "run_at": r[5], "time_of_day": r[6],
            "weekday": r[7], "cron": r[8], "next_run": r[9],
            "status": r[10], "created": r[11], "last_run": r[12],
        }

    def create(self, kind: str, title: str, body: str = "",
               schedule_kind: str = "once", run_at: str | float | None = None,
               time_of_day: str | None = None, weekday: int | None = None,
               cron: str | None = None, now: float | None = None) -> dict:
        if kind not in KINDS:
            raise ValueError(f"kind must be one of {KINDS}; got {kind!r}")
        if schedule_kind not in SCHEDULE_KINDS:
            raise ValueError(
                f"schedule_kind must be one of {SCHEDULE_KINDS}; got {schedule_kind!r}"
            )
        now = time.time() if now is None else float(now)
        run_at_ts = None
        if isinstance(run_at, str):
            run_at_ts = _parse_iso(run_at)
        elif run_at is not None:
            run_at_ts = float(run_at)
        if schedule_kind == "once" and run_at_ts is None:
            # No explicit time (e.g. the Activity panel has no time picker):
            # default to one hour out, as idea-accept does, instead of
            # rejecting the create. ``next_run_for`` still validates when
            # given a direct spec.
            run_at_ts = now + 3600
        nxt = next_run_for(
            schedule_kind, run_at=run_at_ts, time_of_day=time_of_day,
            weekday=weekday, cron=cron, after_ts=now,
        )
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO schedule_items (kind, title, body, schedule_kind, "
                    "run_at, time_of_day, weekday, cron, next_run, status, created) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)",
                    (kind, title, body, schedule_kind, run_at_ts, time_of_day,
                     weekday, cron, nxt, now),
                )
                con.commit()
                return self.get(cur.lastrowid)
            finally:
                con.close()

    def get(self, item_id: int) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT id, kind, title, body, schedule_kind, run_at, time_of_day, "
                    "weekday, cron, next_run, status, created, last_run "
                    "FROM schedule_items WHERE id=?",
                    (item_id,),
                ).fetchone()
            finally:
                con.close()
        return self._item(row) if row else None

    def list_items(self, kind: str | None = None, status: str | None = None) -> list:
        sql = (
            "SELECT id, kind, title, body, schedule_kind, run_at, time_of_day, "
            "weekday, cron, next_run, status, created, last_run FROM schedule_items "
            "WHERE 1=1"
        )
        params: list = []
        if kind:
            sql += " AND kind=?"; params.append(kind)
        if status:
            sql += " AND status=?"; params.append(status)
        sql += " ORDER BY next_run"
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(sql, params).fetchall()
            finally:
                con.close()
        return [self._item(r) for r in rows]

    def cancel(self, item_id: int) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "UPDATE schedule_items SET status='cancelled' WHERE id=? AND status='active'",
                    (item_id,),
                )
                con.commit()
                if cur.rowcount == 0:
                    return None
            finally:
                con.close()
        return self.get(item_id)

    def due(self, now: float | None = None) -> list:
        now = time.time() if now is None else float(now)
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT id, kind, title, body, schedule_kind, run_at, time_of_day, "
                    "weekday, cron, next_run, status, created, last_run "
                    "FROM schedule_items WHERE status='active' AND next_run<=? "
                    "ORDER BY next_run",
                    (now,),
                ).fetchall()
            finally:
                con.close()
        return [self._item(r) for r in rows]

    def fire_due(self, deliver, now: float | None = None) -> list:
        """Deliver every overdue item via deliver(item, late) -> note.

        Late = overdue by more than LATE_AFTER_SECONDS (missed runs caught
        up at startup). Recurring items reschedule from `now`; one-off
        items are marked done. Returns the delivery rows."""
        now = time.time() if now is None else float(now)
        deliveries = []
        for item in self.due(now):
            late = (now - float(item["next_run"])) > LATE_AFTER_SECONDS
            note = deliver(item, late) or ""
            with self._lock:
                con = self._connect()
                try:
                    cur = con.execute(
                        "INSERT INTO deliveries (item_id, ts, late, note) VALUES (?, ?, ?, ?)",
                        (item["id"], now, 1 if late else 0, note),
                    )
                    delivery_id = cur.lastrowid
                    if item["schedule_kind"] == "once":
                        con.execute(
                            "UPDATE schedule_items SET status='done', last_run=?, next_run=? "
                            "WHERE id=?",
                            (now, now, item["id"]),
                        )
                    else:
                        nxt = next_run_for(
                            item["schedule_kind"], run_at=item["run_at"],
                            time_of_day=item["time_of_day"], weekday=item["weekday"],
                            cron=item["cron"], after_ts=now,
                        )
                        con.execute(
                            "UPDATE schedule_items SET last_run=?, next_run=? WHERE id=?",
                            (now, nxt, item["id"]),
                        )
                    con.commit()
                finally:
                    con.close()
            deliveries.append({
                "id": delivery_id, "item_id": item["id"], "ts": now,
                "late": bool(late), "note": note, "title": item["title"],
                "kind": item["kind"],
            })
        return deliveries

    def recent_deliveries(self, limit: int = 20) -> list:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT d.id, d.item_id, d.ts, d.late, d.note, s.kind, s.title "
                    "FROM deliveries d JOIN schedule_items s ON s.id=d.item_id "
                    "ORDER BY d.id DESC LIMIT ?",
                    (int(limit),),
                ).fetchall()
            finally:
                con.close()
        return [
            {"id": r[0], "item_id": r[1], "ts": r[2], "late": bool(r[3]),
             "note": r[4], "kind": r[5], "title": r[6]}
            for r in rows
        ]


class SchedulerTicker:
    """Background thread firing due items every `interval` seconds."""

    def __init__(self, store: SchedulerStore, deliver, interval: float = 15.0):
        self.store = store
        self.deliver = deliver
        self.interval = max(1.0, float(interval))
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(
            target=self._loop, name="littlemuse-scheduler", daemon=True
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _loop(self) -> None:
        while not self._stop.wait(self.interval):
            try:
                self.store.fire_due(self.deliver)
            except Exception:
                continue  # ticker must never crash the process
