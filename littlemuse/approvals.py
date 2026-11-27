"""Inbox + approvals (M2). Nothing leaves the app or changes data without
approval: the agent proposes actions, a human edits/approves/declines them,
and only approved actions execute (email -> demo outbox unless AgentMail is
explicitly enabled).

Proposal kinds:
- email_draft: {to, subject, body}        -> mailer.send + outbox row
- reminder:    {title, message?, run_at?, schedule_kind?, time_of_day?,
                weekday?, cron?}            -> scheduler reminder
- task:        same shape as reminder      -> scheduler task
- memory_write:{path, content}             -> memory store write
- memory_remember: {fact}                  -> memory store remember
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS inbox_emails (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_addr TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    ts REAL NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'demo',
    agentmail_id TEXT
);
CREATE TABLE IF NOT EXISTS approvals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    note TEXT NOT NULL DEFAULT '',
    created REAL NOT NULL,
    decided REAL
);
CREATE TABLE IF NOT EXISTS outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    to_addr TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    via TEXT NOT NULL,
    ts REAL NOT NULL
);
"""

KINDS = (
    "email_draft", "reminder", "task", "memory_write", "memory_remember",
    "page_share",
    # Outward connector actions (all approval-gated; adapters via Fly gateway).
    "pinecone_create_index", "box_upload_artifact", "browser_fetch",
    "voice_call_token", "browse",
)

# Fictional demo mailbox for the Lin family (seed data only; not real mail).
SEED_EMAILS: list[dict] = [
    {
        "from_addr": "little-lanterns@daycare.example",
        "subject": "Daycare invoice for November",
        "body": "Dear Alex, the November daycare invoice of $220 is due Friday. "
        "Please pay by bank transfer; the receipt link is in the parent portal. "
        "Mia's allergy card is on file — we saw it at lunch today.",
    },
    {
        "from_addr": "orders@corner-market.example",
        "subject": "Your Sunday grocery order is ready",
        "body": "Hi Jordan, your order is ready for pickup: rice, eggs, vegetables, "
        "fruit, and oat milk. We substituted the oat milk with whole milk this "
        "week — let us know if you want us to swap it back.",
    },
    {
        "from_addr": "office@linic-345.example",
        "subject": "School form: emergency contact update",
        "body": "Hello, the school needs an updated emergency-contact form for "
        "Mia before December. Please sign and return it via the parent portal. "
        "Do not list peanut products as safe snacks for Mia.",
    },
    {
        "from_addr": "billing@city-water.example",
        "subject": "Water bill due in 5 days",
        "body": "Your water bill of $41.20 is due in 5 days. Autopay is off. "
        "Pay online or at the service desk with account ending 9021.",
    },
    {
        "from_addr": "pharmacy@happy-pill.example",
        "subject": "Mia's prescription refill",
        "body": "The refill for Mia's prescription is ready. Bring ID; the "
        "pharmacist noted the peanut allergy flag on the profile.",
    },
    {
        "from_addr": "soccer@red-stars.example",
        "subject": "Saturday game cancelled (rain)",
        "body": "Hi Alex, Saturday's soccer game is cancelled due to rain. "
        "The league will reschedule and inform families by email. No action needed.",
    },
]


class ApprovalStore:
    """SQLite-backed demo inbox, approval queue, and outbox."""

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
            self.ensure_columns()

    def _connect(self):
        self.ensure()
        return sqlite3.connect(str(self.db_path))

    def ensure_columns(self) -> None:
        """Idempotent migration: source/agentmail_id for AgentMail polling."""
        con = self._connect()
        try:
            cols = {r[1] for r in con.execute("PRAGMA table_info(inbox_emails)").fetchall()}
            if "source" not in cols:
                con.execute("ALTER TABLE inbox_emails ADD COLUMN source TEXT NOT NULL DEFAULT 'demo'")
            if "agentmail_id" not in cols:
                con.execute("ALTER TABLE inbox_emails ADD COLUMN agentmail_id TEXT")
            con.commit()
        finally:
            con.close()

    def ensure_seed(self) -> None:
        """Seed the fictional Lin-family demo mailbox once. Idempotent."""
        with self._lock:
            con = sqlite3.connect(str(self.db_path))
            try:
                count = con.execute("SELECT COUNT(*) FROM inbox_emails").fetchone()[0]
                if count == 0:
                    now = time.time()
                    con.executemany(
                        "INSERT INTO inbox_emails (from_addr, subject, body, ts, read) "
                        "VALUES (?, ?, ?, ?, 0)",
                        [(e["from_addr"], e["subject"], e["body"], now - i * 3600)
                         for i, e in enumerate(SEED_EMAILS)],
                    )
                    con.commit()
            finally:
                con.close()

    # -- inbox ---------------------------------------------------------------
    @staticmethod
    def _email(r) -> dict:
        # r: id, from_addr, subject, body, ts, read, source, agentmail_id
        return {"id": r[0], "from_addr": r[1], "subject": r[2],
                "body": r[3], "ts": r[4], "read": bool(r[5]),
                "source": r[6] if len(r) > 6 else "demo",
                "agentmail_id": r[7] if len(r) > 7 else None}

    def list_emails(self) -> list:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT id, from_addr, subject, body, ts, read, source, agentmail_id "
                    "FROM inbox_emails ORDER BY ts DESC"
                ).fetchall()
            finally:
                con.close()
        return [self._email(r) for r in rows]

    def has_agentmail_id(self, agentmail_id: str) -> bool:
        if not agentmail_id:
            return False
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT 1 FROM inbox_emails WHERE agentmail_id=? LIMIT 1",
                    (agentmail_id,),
                ).fetchone()
            finally:
                con.close()
        return row is not None

    def add_agentmail_message(self, *, agentmail_id: str, from_addr: str,
                               subject: str, body: str = "", ts: float | None = None) -> dict | None:
        """Store one AgentMail message once (source=agentmail). None if seen."""
        if agentmail_id and self.has_agentmail_id(agentmail_id):
            return None
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO inbox_emails (from_addr, subject, body, ts, read, source, agentmail_id) "
                    "VALUES (?, ?, ?, ?, 0, 'agentmail', ?)",
                    (from_addr, subject, body, ts if ts is not None else time.time(),
                     agentmail_id or None),
                )
                con.commit()
                row_id = cur.lastrowid
            finally:
                con.close()
            return {"id": row_id, "from_addr": from_addr, "subject": subject,
                    "body": body, "source": "agentmail", "agentmail_id": agentmail_id}

    def list_outbox(self) -> list:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT id, to_addr, subject, body, via, ts FROM outbox "
                    "ORDER BY id DESC"
                ).fetchall()
            finally:
                con.close()
        return [
            {"id": r[0], "to": r[1], "subject": r[2], "body": r[3],
             "via": r[4], "ts": r[5]}
            for r in rows
        ]

    def _record_outbox(self, to: str, subject: str, body: str, via: str) -> dict:
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO outbox (to_addr, subject, body, via, ts) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (to, subject, body, via, time.time()),
                )
                con.commit()
                row_id = cur.lastrowid
            finally:
                con.close()
            return {"id": row_id, "to": to, "subject": subject, "body": body,
                    "via": via}

    # -- approvals -----------------------------------------------------------
    @staticmethod
    def _approval(r) -> dict:
        return {"id": r[0], "kind": r[1], "title": r[2], "payload": json.loads(r[3]),
                "status": r[4], "note": r[5], "created": r[6], "decided": r[7]}

    def propose(self, kind: str, title: str, payload: dict) -> dict:
        if kind not in KINDS:
            raise ValueError(f"kind must be one of {KINDS}; got {kind!r}")
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO approvals (kind, title, payload, status, created) "
                    "VALUES (?, ?, ?, 'pending', ?)",
                    (kind, title, json.dumps(payload or {}), time.time()),
                )
                con.commit()
                return self.get(cur.lastrowid)
            finally:
                con.close()

    def get(self, approval_id: int) -> dict | None:
        with self._lock:
            con = self._connect()
            try:
                row = con.execute(
                    "SELECT id, kind, title, payload, status, note, created, decided "
                    "FROM approvals WHERE id=?",
                    (approval_id,),
                ).fetchone()
            finally:
                con.close()
        return self._approval(row) if row else None

    def list_approvals(self, status: str | None = None) -> list:
        sql = (
            "SELECT id, kind, title, payload, status, note, created, decided "
            "FROM approvals WHERE 1=1"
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
        return [self._approval(r) for r in rows]

    def edit(self, approval_id: int, payload: dict | None = None,
             title: str | None = None) -> dict | None:
        current = self.get(approval_id)
        if current is None:
            return None
        if current["status"] != "pending":
            raise ValueError(f"approval {approval_id} is already {current['status']}")
        new_payload = dict(current["payload"])
        if payload:
            new_payload.update(payload)
        new_title = title if title is not None else current["title"]
        with self._lock:
            con = self._connect()
            try:
                con.execute("UPDATE approvals SET payload=?, title=? WHERE id=?",
                            (json.dumps(new_payload), new_title, approval_id))
                con.commit()
            finally:
                con.close()
        return self.get(approval_id)

    def decide(self, approval_id: int, status: str, note: str = "") -> dict | None:
        if status not in ("approved", "declined", "executed"):
            raise ValueError(f"bad decided status {status!r}")
        current = self.get(approval_id)
        if current is None:
            return None
        if current["status"] != "pending":
            raise ValueError(f"approval {approval_id} is already {current['status']}")
        with self._lock:
            con = self._connect()
            try:
                con.execute(
                    "UPDATE approvals SET status=?, note=?, decided=? WHERE id=?",
                    (status, note, time.time(), approval_id),
                )
                con.commit()
            finally:
                con.close()
        return self.get(approval_id)

    # -- execution (approved actions only) ------------------------------------
    def execute(self, approval: dict, scheduler, memory_store, mailer,
                artifacts=None, connectors=None) -> str:
        """Run an approved action; returns a short receipt string."""
        kind = approval["kind"]
        payload = approval["payload"] or {}
        if kind == "email_draft":
            # AgentMail path first: prefer threaded reply when the payload
            # carries a message reference; otherwise send a new message.
            adapter = (connectors or {}).get("agentmail")
            inbox_id = str(payload.get("inbox_id") or "")
            if adapter is not None and inbox_id:
                text = str(payload.get("body", ""))
                message_id = str(payload.get("message_id") or "")
                if message_id and hasattr(adapter, "reply_message"):
                    try:
                        adapter.reply_message(inbox_id, message_id, text)
                        row = self._record_outbox(
                            str(payload.get("to", "")),
                            str(payload.get("subject", "")), text, "agentmail",
                        )
                        return (f"Reply sent via AgentMail (outbox #{row['id']}) "
                                f"to {payload.get('to', '')}")
                    except Exception:
                        pass  # fall through to plain send
                if hasattr(adapter, "send_message"):
                    adapter.send_message(
                        inbox_id, str(payload.get("to", "")),
                        str(payload.get("subject", "")), text,
                    )
                    row = self._record_outbox(
                        str(payload.get("to", "")), str(payload.get("subject", "")),
                        text, "agentmail",
                    )
                    return (f"Email sent via AgentMail (outbox #{row['id']}) "
                            f"to {payload.get('to', '')}")
            receipt = mailer.send(
                str(payload.get("to", "")), str(payload.get("subject", "")),
                str(payload.get("body", "")),
            )
            row = self._record_outbox(
                str(payload.get("to", "")), str(payload.get("subject", "")),
                str(payload.get("body", "")), str(receipt.get("via", "demo")),
            )
            via = receipt.get("via", "demo")
            sent = "sent" if receipt.get("sent") else "queued in demo outbox"
            return f"Email {sent} via {via} (outbox #{row['id']}) to {payload.get('to', '')}"
        if kind in ("reminder", "task"):
            item = scheduler.create(
                "reminder" if kind == "reminder" else "task",
                title=str(payload.get("title", approval["title"])),
                body=str(payload.get("message", "")),
                schedule_kind=str(payload.get("schedule_kind", "once")),
                run_at=payload.get("run_at"),
                time_of_day=payload.get("time_of_day"),
                weekday=payload.get("weekday"),
                cron=payload.get("cron"),
            )
            return f"{kind.capitalize()} #{item['id']} created ({item['schedule_kind']})"
        if kind == "memory_write":
            rel = memory_store.write(
                str(payload.get("path", "")), str(payload.get("content", ""))
            )
            return f"Wrote {rel}."
        if kind == "memory_remember":
            rel = memory_store.remember(str(payload.get("fact", "")))
            return f"Saved fact to {rel}."
        if kind == "page_share":
            # Pages are private by default; only an approved share makes
            # one public.
            if artifacts is None or not hasattr(artifacts, "set_public"):
                raise ValueError("artifact store is not available")
            updated = artifacts.set_public(int(payload.get("id", 0)), True)
            if updated is None:
                raise ValueError("no artifact with that id")
            return f"Page #{updated['id']} is now public."
        if kind == "pinecone_create_index":
            adapter = (connectors or {}).get("pinecone")
            if adapter is None:
                raise ValueError("Pinecone is not connected")
            created = adapter.create_index(str(payload.get("name") or "littlemuse"))
            return f"Pinecone index {created.get('name', '')} created."
        if kind == "box_upload_artifact":
            adapter = (connectors or {}).get("box")
            if adapter is None:
                raise ValueError("Box is not connected")
            if artifacts is None:
                raise ValueError("artifact store is not available")
            artifact = artifacts.get(int(payload.get("artifact_id", 0)))
            if artifact is None:
                raise ValueError("no artifact with that id")
            path = artifacts.file_path(artifact)
            if not path.is_file():
                raise ValueError("artifact file is missing")
            uploaded = adapter.upload(path.name, path.read_bytes())
            return f"Uploaded {uploaded.get('name', path.name)} to Box."
        if kind == "browser_fetch":
            adapter = (connectors or {}).get("browserbase")
            if adapter is None:
                raise ValueError("Browserbase is not connected")
            url = str(payload.get("url") or "").strip()
            if not url:
                raise ValueError("a URL is required")
            page = adapter.fetch_page(url)
            preview = str(page.get("content", ""))[:120].replace("\n", " ")
            return f"Fetched {url}: {preview}"
        if kind == "voice_call_token":
            adapter = (connectors or {}).get("vocal_bridge")
            if adapter is None:
                raise ValueError("Vocal Bridge is not connected")
            token = adapter.request_call_token()
            return f"Call token requested (status {token.get('status', 'ok')})."
        if kind == "browse":
            manager = (connectors or {}).get("browse")
            if manager is None:
                raise ValueError("The browser is not available")
            goal = str(payload.get("goal") or "").strip()
            if not goal:
                raise ValueError("a browse goal is required")
            job = manager.start(goal, payload.get("start_url"))
            snap = manager.wait(job)
            if snap.get("status") == "error":
                raise ValueError(snap.get("error") or "browse failed")
            return f"Browsed for: {goal[:60]} (source {snap.get('current_url') or ''})."
        raise ValueError(f"unknown approval kind {kind!r}")
