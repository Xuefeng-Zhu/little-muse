"""Feed (M4): a daily digest relevant to the Lin household.

Preferred source, in order:

1. **Ember web search** — only when ``LITTLEMUSE_WEB_SEARCH=true``; one
   ``web_search`` call through the ember_client choke point under feature
   ``feed``, priced at $2.50 per 1,000 queries into the ledger, capped at
   $0.25 total and 4 queries/day. Over budget -> local fallback.
2. **Exa** — when ``EXA_API_KEY`` is set; one query through the injected
   ``WebSearch`` adapter (live ``ExaSearch`` or the test fake), priced
   the same way via ``record_external_query``.
3. **Local** — memory facts + reminders + inbox + pending approvals.
   Always works, zero spend.

Items persist per calendar day; the first generate of a day is the only
one that may spend a query.
"""
from __future__ import annotations

import os
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from .briefing import today_iso
from .ember_client import BudgetRefused, STABLE_PREFIX

SCHEMA = """
CREATE TABLE IF NOT EXISTS feed_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'local',
    created REAL NOT NULL
);
"""

FEED_SYSTEM = (
    STABLE_PREFIX
    + "\nWrite a short daily household digest as plain bullet lines, one "
    "item per line starting with '- ', relevant to a family with a toddler. "
    "Keep each line under 140 characters."
)


class FeedStore:
    """Daily feed items in SQLite."""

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

    def add_item(self, day: str, title: str, body: str, source: str) -> dict:
        with self._lock:
            con = self._connect()
            try:
                cur = con.execute(
                    "INSERT INTO feed_items (day, title, body, source, created) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (day, title, body or "", source, time.time()),
                )
                con.commit()
                row = con.execute(
                    "SELECT id, day, title, body, source, created FROM feed_items WHERE id=?",
                    (cur.lastrowid,),
                ).fetchone()
            finally:
                con.close()
        return self._row(row)

    def list_for_day(self, day: str) -> list:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT id, day, title, body, source, created FROM feed_items "
                    "WHERE day=? ORDER BY id",
                    (day,),
                ).fetchall()
            finally:
                con.close()
        return [self._row(r) for r in rows]

    def latest(self, limit: int = 20) -> list:
        with self._lock:
            con = self._connect()
            try:
                rows = con.execute(
                    "SELECT id, day, title, body, source, created FROM feed_items "
                    "ORDER BY day DESC, id DESC LIMIT ?",
                    (int(limit),),
                ).fetchall()
            finally:
                con.close()
        return [self._row(r) for r in rows]

    @staticmethod
    def _row(r) -> dict:
        return {"id": r[0], "day": r[1], "title": r[2], "body": r[3],
                "source": r[4], "created": r[5]}


def interests_from_memory(memory_store) -> str:
    """One-line search query derived from memory topics (BM25, zero spend)."""
    if memory_store is None:
        return "household family digest"
    try:
        hits = memory_store.search("daycare market snacks week", top_k=3)
    except Exception:
        hits = []
    terms = []
    for hit in hits or []:
        snippet = (hit.get("snippet") or "").replace("\n", " ")[:60]
        if snippet:
            terms.append(snippet)
    if terms:
        return ("toddler peanut-free snacks daycare market — " + "; ".join(terms))[:200]
    return "toddler peanut-free snacks daycare market"


def local_items(memory_store=None, scheduler=None, approvals=None,
                emails=None) -> list[dict]:
    items: list[dict] = []
    if memory_store is not None:
        try:
            facts = memory_store.search("peanut allergy Mia daycare", top_k=3)
        except Exception:
            facts = []
        for hit in facts or []:
            items.append({
                "title": f"From memory: {hit['path']}",
                "body": hit["snippet"][:280],
            })
    if scheduler is not None:
        try:
            due = scheduler.list_items(status="active")[:3]
        except Exception:
            due = []
        for item in due:
            items.append({
                "title": f"Reminder: {item['title']}",
                "body": item.get("body") or "",
            })
    for mail in (emails or [])[:2]:
        items.append({
            "title": f"Inbox: {mail.get('subject', '')}",
            "body": (mail.get("body") or "")[:200],
        })
    if approvals is not None:
        try:
            pending = [a for a in approvals.list_approvals(status="pending")][:2]
        except Exception:
            pending = []
        for a in pending:
            items.append({
                "title": f"Needs your call: {a['title']}",
                "body": f"Approval #{a['id']} ({a['kind']}) is waiting in the Inbox.",
            })
    if not items:
        items.append({
            "title": "A quiet day",
            "body": "No reminders or inbox items yet — chat with Muse about the week.",
        })
    return items[:7]


def parse_search_text(text: str, query: str) -> list[dict]:
    items = []
    for line in (text or "").splitlines():
        line = line.strip()
        if line.startswith("-"):
            line = line[1:].strip()
        if not line or line.startswith("["):
            continue
        items.append({"title": line[:140], "body": ""})
    if not items:
        items.append({"title": f"Digest for: {query[:100]}", "body": (text or "")[:280]})
    return items[:5]


def exa_search_from_env(env=None):
    """ExaSearch when EXA_API_KEY is set, else None (never a fake here)."""
    env = os.environ if env is None else env
    key = (env.get("EXA_API_KEY") or "").strip()
    if not key:
        return None
    from .connectors import ExaSearch

    return ExaSearch(api_key=key)


def get_or_generate_feed(feed: FeedStore, day: str | None = None, *,
                         client=None, memory_store=None, scheduler=None,
                         approvals=None, emails=None, exa_search=None) -> dict:
    """Return today's digest, generating (and maybe spending one query) once."""
    day = day or today_iso()
    existing = feed.list_for_day(day)
    if existing:
        return {"day": day, "items": existing, "source": existing[0]["source"],
                "fresh": False}

    query = interests_from_memory(memory_store)
    source = None
    parsed: list[dict] = []
    queries_detail = None

    # 1) Ember web_search (only when enabled; sub-budget enforced in client).
    if client is not None and getattr(client, "web_search_enabled", False) and exa_search is None:
        try:
            res = client.web_search(
                "feed",
                [
                    {"role": "system", "content": FEED_SYSTEM},
                    {"role": "user", "content": f"Digest for {day}: {query}"},
                ],
                effort="minimal",
                max_output_tokens=512,
            )
            parsed = parse_search_text(res.text, query)
            source = "web_search"
            queries_detail = {"queries_today": client.ledger.count_feature_today("feed")}
        except BudgetRefused:
            source = None

    # 2) Exa alternative (priced the same, via ledger fee row).
    if source is None and exa_search is not None and client is not None:
        try:
            fee = float(getattr(client.settings, "feed_search_price_per_1000", 2.50)) / 1000.0
            hits = exa_search.search(query, top_k=5) or []
            client.record_external_query("feed", fee)
            parsed = []
            for hit in hits[:5]:
                if isinstance(hit, dict):
                    parsed.append({
                        "title": str(hit.get("title") or hit.get("snippet") or query)[:140],
                        "body": str(hit.get("snippet") or hit.get("url") or "")[:280],
                    })
            if not parsed:
                parsed = [{"title": f"Digest for: {query[:100]}", "body": "No Exa hits today."}]
            source = "exa"
            queries_detail = {"queries_today": client.ledger.count_feature_today("feed")}
        except BudgetRefused:
            source = None

    # 3) Local digest (zero spend, always works).
    if source is None:
        parsed = local_items(memory_store, scheduler, approvals, emails)
        source = "local"

    created = [feed.add_item(day, i["title"], i.get("body", ""), source) for i in parsed]
    result = {"day": day, "items": created, "source": source, "fresh": True}
    if queries_detail:
        result.update(queries_detail)
    return result
