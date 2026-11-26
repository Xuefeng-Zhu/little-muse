"""Timeline + checkpoints + undo (M2).

Every agent action and every approval writes a Timeline event. Before
each approved write, the data dir (SQLite + Markdown memory) is snapshotted
to data/checkpoints/<id>/; Undo restores the last checkpoint within the
undo window (env LITTLEMUSE_UNDO_WINDOW_SECONDS, default 1 hour).
"""
from __future__ import annotations

import shutil
import sqlite3
import threading
import time
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS timeline_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    kind TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    ref_id INTEGER
);
CREATE TABLE IF NOT EXISTS checkpoints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    path TEXT NOT NULL
);
"""


class UndoUnavailable(Exception):
    """No checkpoint exists, or the last one is outside the undo window."""

    def __init__(self, reason: str, friendly: str):
        super().__init__(friendly)
        self.reason = reason
        self.friendly = friendly


INTERNAL_MARKERS = (
    "function_call", "call_mock_", "call_id", "You are Little Muse",
    "prompt_cache", "function_call_output", "retrieved memory",
    "Memory context (local retrieval)", "function_call_output",
)

LEGACY_TOOL_VERBS = {
    "memory_search": "Looked in memory",
    "memory_write": "Saved to memory",
    "remember_fact": "Saved to memory",
    "reminder_create": "Set a reminder",
    "task_create": "Set a task",
    "automation_create": "Set up an automation",
    "reminder_list": "Checked reminders",
    "reminder_cancel": "Cancelled a reminder",
    "email_draft": "Drafted an email",
    "skill_list": "Checked skills",
    "skill_load": "Loaded a skill",
    "delegate": "Ran parallel checks",
    "artifact_create": "Made an artifact",
    "goal_update": "Updated a goal",
    "file_search": "Searched your files",
}

KIND_GENERIC = {
    "chat": "Answered in chat",
    "summary": "Summarized a chat",
    "tool": "Did a task",
    "automation": "Ran an automation",
    "delivery": "Delivered a reminder",
    "approval": "Updated an approval",
    "schedule": "Updated a reminder",
    "goal": "Updated a goal",
    "consolidation": "Cleaned up memory",
    "idea": "Updated an idea",
    "feed": "Made the feed",
    "skill": "Updated a skill",
    "artifact": "Made an artifact",
    "file": "Updated files",
    "checkpoint": "Took a checkpoint",
    "undo": "Restored a checkpoint",
}


def humanize_summary(summary: str, kind: str = "") -> str:
    """Short human sentence for activity rows; internals never leak.

    Rewrites legacy verbose drafts (``Tool memory_search in chat #1``,
    ``Chat in 'Main chat': ... — <model dump>``) and any summary carrying
    system-prompt / tool-schema / memory-path fragments, for any provider.
    """
    import re

    text = " ".join(str(summary or "").split()).strip()
    if not text:
        return KIND_GENERIC.get(kind, "Did a task")
    if any(marker in text for marker in INTERNAL_MARKERS):
        return KIND_GENERIC.get(kind, "Did a task")
    m = re.match(r"^Tool (\w+) in chat #\d+$", text)
    if m:
        return LEGACY_TOOL_VERBS.get(m.group(1), "Did a task")
    m = re.match(r"^Chat in '([^']+)':", text)
    if m:
        return f"Answered in {m.group(1)}"
    if re.match(r"^Chat #\d+ summarized:", text):
        return "Summarized a chat"
    if re.match(r"^Chat:", text):
        return "Answered a question"
    # Strip one-line memory-path citations if they slipped through.
    text = re.sub(r"\[(?:[^\]]*\.md)\]\s*[-:]?\s*", "", text)
    if len(text) > 180:
        text = text[:177].rstrip() + "…"
    return text


class TimelineStore:
    """Timeline events + data-dir checkpoints/undo for one data dir."""

    def __init__(self, db_path, data_dir, memory_dir):
        self.db_path = Path(db_path)
        self.data_dir = Path(data_dir)
        self.memory_dir = Path(memory_dir)
        self.checkpoints_dir = self.data_dir / "checkpoints"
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

    # -- events ---------------------------------------------------------------
    def log(self, kind: str, summary: str, ref_id: int | None = None) -> dict:
        summary = humanize_summary(summary, kind)
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO timeline_events (ts, kind, summary, ref_id) "
                    "VALUES (?, ?, ?, ?)",
                    (time.time(), kind, summary[:1000], ref_id),
                )
                con.commit()
                eid = cur.lastrowid
            finally:
                con.close()
            return {"id": eid, "kind": kind, "summary": summary, "ref_id": ref_id}

    def list_events(self, limit: int = 100) -> list:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT id, ts, kind, summary, ref_id FROM timeline_events "
                    "ORDER BY id DESC LIMIT ?",
                    (int(limit),),
                ).fetchall()
            finally:
                con.close()
        return [
            {"id": r[0], "ts": r[1], "kind": r[2],
             "summary": humanize_summary(r[3], r[2]), "ref_id": r[4]}
            for r in rows
        ]

    # -- checkpoints ------------------------------------------------------------
    def checkpoint(self, label: str = "") -> dict:
        """Snapshot the SQLite db (backup API) + memory tree into checkpoints/."""
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO checkpoints (ts, label, path) VALUES (?, ?, '')",
                    (time.time(), label),
                )
                con.commit()
                cid = cur.lastrowid
            finally:
                con.close()
            dest = self.checkpoints_dir / str(cid)
            dest.mkdir(parents=True, exist_ok=True)
            db_dest = dest / "data.db"
            src = sqlite3.connect(str(self.db_path))
            try:
                dst = sqlite3.connect(str(db_dest))
                try:
                    src.backup(dst)
                finally:
                    dst.close()
            finally:
                src.close()
            if self.memory_dir.exists():
                shutil.copytree(self.memory_dir, dest / "memory", dirs_exist_ok=True)
            else:
                (dest / "memory").mkdir(parents=True, exist_ok=True)
            with self._lock:
                con = self._connect()
                try:
                    con.execute("UPDATE checkpoints SET path=? WHERE id=?",
                                (str(dest), cid))
                    con.commit()
                finally:
                    con.close()
            return {"id": cid, "label": label, "path": str(dest), "ts": time.time()}

    def latest_checkpoint(self) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT id, ts, label, path FROM checkpoints ORDER BY id DESC LIMIT 1"
                ).fetchone()
            finally:
                con.close()
        if not row:
            return None
        return {"id": row[0], "ts": row[1], "label": row[2], "path": row[3]}

    # -- undo ------------------------------------------------------------------
    def restore(self, checkpoint_id: int) -> dict:
        """Restore the snapshot: overwrite SQLite + memory dir wholesale."""
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT id, ts, label, path FROM checkpoints WHERE id=?",
                    (checkpoint_id,),
                ).fetchone()
            finally:
                con.close()
            if not row:
                raise UndoUnavailable("none", "No checkpoint with that id exists.")
            source = Path(row[3])
            db_source = source / "data.db"
            if db_source.is_file():
                src = sqlite3.connect(str(db_source))
                try:
                    dst = sqlite3.connect(str(self.db_path))
                    try:
                        src.backup(dst)
                    finally:
                        dst.close()
                finally:
                    src.close()
            mem_source = source / "memory"
            if mem_source.is_dir():
                if self.memory_dir.exists():
                    shutil.rmtree(self.memory_dir)
                shutil.copytree(mem_source, self.memory_dir)
            return {"id": row[0], "ts": row[1], "label": row[2], "path": row[3]}

    def undo(self, window_seconds: float, now: float | None = None) -> dict:
        """Restore the latest checkpoint if it is within the undo window."""
        now = time.time() if now is None else float(now)
        latest = self.latest_checkpoint()
        if latest is None:
            raise UndoUnavailable("none", "Nothing to undo: no checkpoint exists yet.")
        age = now - float(latest["ts"])
        if age > float(window_seconds):
            raise UndoUnavailable(
                "expired",
                f"That checkpoint ({age / 60:.0f} min old) is outside the "
                f"{window_seconds / 60:.0f}-minute undo window.",
            )
        return self.restore(latest["id"])
