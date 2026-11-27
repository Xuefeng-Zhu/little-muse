"""Chats: Main + named side chats with rolling summaries (M2).

Chats and their messages persist in SQLite (same db file as the spend
ledger, separate tables). When a chat's history grows past a token
threshold, maybe_summarize() condenses the older turns into one
summary with a single minimal-effort Ember call (feature "summary")
and keeps only the summary + the most recent turns in context.
"""
from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path

from .ember_client import STABLE_PREFIX, estimate_tokens

SUMMARY_SYSTEM = (
    STABLE_PREFIX
    + "\nSummarize the older chat turns below in 3-5 short bullets, keeping "
    "household facts, decisions, and open items. Return only the summary text."
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    is_main INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    summary TEXT NOT NULL DEFAULT '',
    created REAL NOT NULL,
    updated REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL REFERENCES chats(id),
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    ts REAL NOT NULL,
    via TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, id);
"""


class ChatStore:
    """SQLite-backed chats + messages. Thread-safe via a process lock."""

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
                try:
                    con.execute("ALTER TABLE messages ADD COLUMN via TEXT")
                except sqlite3.OperationalError:
                    pass  # column already exists
                con.commit()
            finally:
                con.close()
            self._ensured = True

    def _connect(self):
        self.ensure()
        return sqlite3.connect(str(self.db_path))

    @staticmethod
    def _row(r) -> dict:
        return {
            "id": r[0], "name": r[1], "is_main": bool(r[2]),
            "archived": bool(r[3]), "summary": r[4],
            "created": r[5], "updated": r[6],
        }

    def ensure_main(self) -> dict:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT id, name, is_main, archived, summary, created, updated "
                    "FROM chats WHERE is_main=1"
                ).fetchone()
                if row is None:
                    now = time.time()
                    cur = con.execute(
                        "INSERT INTO chats (name, is_main, archived, summary, created, updated) "
                        "VALUES (?, 1, 0, '', ?, ?)",
                        ("Main chat", now, now),
                    )
                    con.commit()
                    chat_id = cur.lastrowid
                    row = con.execute(
                        "SELECT id, name, is_main, archived, summary, created, updated "
                        "FROM chats WHERE id=?",
                        (chat_id,),
                    ).fetchone()
                return self._row(row)
            finally:
                con.close()

    def create_chat(self, name: str) -> dict:
        name = (name or "").strip() or "Untitled chat"
        with self._lock:
            con = self._connect()
            try:
                now = time.time()
                cur = con.execute(
                    "INSERT INTO chats (name, is_main, archived, summary, created, updated) "
                    "VALUES (?, 0, 0, '', ?, ?)",
                    (name, now, now),
                )
                con.commit()
                return self.get(cur.lastrowid)
            finally:
                con.close()

    def get(self, chat_id: int) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT id, name, is_main, archived, summary, created, updated "
                    "FROM chats WHERE id=?",
                    (chat_id,),
                ).fetchone()
            finally:
                con.close()
        return self._row(row) if row else None

    def list_chats(self, include_archived: bool = False) -> list:
        with self._lock:
            con = self._connect()
            try:
                sql = (
                    "SELECT id, name, is_main, archived, summary, created, updated "
                    "FROM chats ORDER BY is_main DESC, created ASC"
                )
                rows = con.execute(sql).fetchall()
            finally:
                con.close()
        result = [self._row(r) for r in rows]
        if not include_archived:
            result = [c for c in result if not c["archived"]]
        return result

    def rename(self, chat_id: int, name: str) -> dict | None:
        name = (name or "").strip()
        if not name:
            raise ValueError("chat name is empty")
        with self._lock:
            con = self._connect()
            try:
                con.execute("UPDATE chats SET name=?, updated=? WHERE id=?",
                            (name, time.time(), chat_id))
                con.commit()
            finally:
                con.close()
        return self.get(chat_id)

    def set_archived(self, chat_id: int, archived: bool) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                con.execute("UPDATE chats SET archived=?, updated=? WHERE id=?",
                            (1 if archived else 0, time.time(), chat_id))
                con.commit()
            finally:
                con.close()
        return self.get(chat_id)

    def add_message(self, chat_id: int, role: str, content: str,
                    via: str | None = None) -> dict:
        if role not in ("user", "assistant"):
            raise ValueError(f"bad role {role!r}")
        with self._lock:
            con = self._connect()
            try:
                now = time.time()
                cur = con.execute(
                    "INSERT INTO messages (chat_id, role, content, ts, via)"
                    " VALUES (?, ?, ?, ?, ?)",
                    (chat_id, role, content or "", now, via),
                )
                con.execute("UPDATE chats SET updated=? WHERE id=?", (now, chat_id))
                con.commit()
                return {
                    "id": cur.lastrowid, "chat_id": chat_id, "role": role,
                    "content": content or "", "ts": now, "via": via,
                }
            finally:
                con.close()

    def messages(self, chat_id: int, *, before: int | None = None,
                 limit: int | None = None) -> list:
        """Messages oldest-first. `before` keeps only id < before (the
        cursor); `limit` returns the latest `limit` rows of the filtered
        set.  Without either argument returns the full history."""
        with self._lock:
            con = self._connect()
            try:
                if limit is None and before is None:
                    rows = con.execute(
                        "SELECT id, chat_id, role, content, ts, via FROM messages "
                        "WHERE chat_id=? ORDER BY id",
                        (chat_id,),
                    ).fetchall()
                elif before is not None:
                    n = max(1, int(limit or 30))
                    rows = con.execute(
                        "SELECT id, chat_id, role, content, ts, via FROM messages "
                        "WHERE chat_id=? AND id<? ORDER BY id DESC LIMIT ?",
                        (chat_id, before, n),
                    ).fetchall()
                    rows = list(reversed(rows))
                else:
                    n = max(1, int(limit))
                    rows = con.execute(
                        "SELECT id, chat_id, role, content, ts, via FROM messages "
                        "WHERE chat_id=? ORDER BY id DESC LIMIT ?",
                        (chat_id, n),
                    ).fetchall()
                    rows = list(reversed(rows))
            finally:
                con.close()
        return [
            {"id": r[0], "chat_id": r[1], "role": r[2], "content": r[3],
             "ts": r[4], "via": r[5]}
            for r in rows
        ]

    def has_older(self, chat_id: int, before: int | None = None) -> bool:
        """True when a row older than `before` (or any row) exists."""
        with self._lock:
            con = self._connect()
            try:
                if before is None:
                    row = con.execute(
                        "SELECT 1 FROM messages WHERE chat_id=? LIMIT 1",
                        (chat_id,),
                    ).fetchone()
                else:
                    row = con.execute(
                        "SELECT 1 FROM messages WHERE chat_id=? AND id<? LIMIT 1",
                        (chat_id, before),
                    ).fetchone()
            finally:
                con.close()
        return row is not None

    def history(self, chat_id: int) -> list:
        """Prompt-ready [{role, content}] (summary first, then live turns)."""
        chat = self.get(chat_id)
        msgs = []
        if chat and (chat["summary"] or "").strip():
            msgs.append({"role": "system", "content": f"Earlier in this chat: {chat['summary']}"})
        for m in self.messages(chat_id):
            msgs.append({"role": m["role"], "content": m["content"]})
        return msgs

    def history_tokens(self, chat_id: int) -> int:
        chat = self.get(chat_id)
        total = estimate_tokens(chat["summary"] or "") if chat else 0
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT content FROM messages WHERE chat_id=?", (chat_id,)
                ).fetchall()
            finally:
                con.close()
        return total + sum(estimate_tokens(r[0]) for r in rows)

    def _set_summary_and_drop(self, chat_id: int, summary: str, drop_ids: list) -> None:
        with self._lock:
            con = self._connect()
            try:
                con.execute("UPDATE chats SET summary=?, updated=? WHERE id=?",
                            (summary, time.time(), chat_id))
                if drop_ids:
                    marks = ",".join("?" for _ in drop_ids)
                    con.execute(f"DELETE FROM messages WHERE id IN ({marks})", drop_ids)
                con.commit()
            finally:
                con.close()


def maybe_summarize(store: ChatStore, chat_id: int, client, *, threshold: int,
                    keep_recent: int = 10) -> str | None:
    """Roll past-threshold history into one minimal-effort Ember summary.

    Summarizes every message except the most recent `keep_recent` turns
    (they stay verbatim). Returns the summary text, or None when the
    history is still under the threshold or no older turns exist."""
    msgs = store.messages(chat_id)
    keep = max(1, int(keep_recent))
    older = msgs[:-keep] if len(msgs) > keep else []
    if not older or store.history_tokens(chat_id) <= int(threshold):
        return None
    transcript = "\n".join(f"{m['role']}: {m['content'][:2000]}" for m in older)
    res = client.chat(
        "summary",
        [
            {"role": "system", "content": SUMMARY_SYSTEM},
            {"role": "user", "content": transcript},
        ],
        effort="minimal",
        max_output_tokens=512,
    )
    summary = (res.text or "").strip() or "(no summary)"
    store._set_summary_and_drop(chat_id, summary, [m["id"] for m in older])
    return summary
