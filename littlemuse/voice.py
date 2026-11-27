"""Real-time voice mode (Vocal Bridge + Muse Ember).

Vocal Bridge only does speech-to-text, text-to-speech, and turn-taking.
Every answer's content comes from Muse Ember via the existing agent loop
(:mod:`littlemuse.agent`); this module only adds the voice phrasing
addendum, a spoken-sentence formatter, and the gateway token proxy.

Tests must never hit the network: fake the token fetch by monkeypatching
:func:`_fetch_token` (or seed the gateway cache with ``gateway.set_cache``).
The token is never logged.
"""
from __future__ import annotations

import json
import re

VOICE_SYSTEM_ADDENDUM = (
    "\nVoice mode: you are speaking aloud. Reply in 1-3 short spoken "
    "sentences. No markdown, no lists, no bullet points, no headings. "
    "Spell numbers naturally as words (for example, write out four). "
    "Tools are still allowed (reminders, memory, browsing). Outward "
    "actions still need approval: when you propose one, say \"I've put "
    "that in your approvals\" so the listener knows it is waiting."
)

MISSING_MESSAGE = (
    "Voice needs the Vocal Bridge connection. Add it in Settings → "
    "Connections, then try again."
)
UNAVAILABLE_MESSAGE = (
    "I couldn't reach the voice service just now. Please try again in "
    "a moment."
)

_SENTENCE_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'])")
_LEADING_MARK = re.compile(r"^\s*(?:[-*•>]|\d+[.)])\s*")
_MD_CHARS = re.compile(r"[*_`#~]")


def format_voice_reply(text: str) -> str:
    """Flatten an agent reply into 1-3 short spoken sentences.

    Strips markdown (bold/italic/code/heading markers), list markers,
    and keeps at most the first three sentences. Never invents words:
    it only removes formatting and trims.
    """
    cleaned: list[str] = []
    for line in (text or "").splitlines():
        stripped = line.strip()
        if stripped.startswith("#"):  # heading: structure, not speech
            continue
        line = _LEADING_MARK.sub("", line).strip()
        if not line:
            continue
        line = _MD_CHARS.sub("", line)
        cleaned.append(re.sub(r"\s+", " ", line).strip())
    flat = " ".join(cleaned).strip()
    if not flat:
        return ""
    parts = _SENTENCE_RE.split(flat)
    return " ".join(parts[:3]).strip()


class VoiceUnavailable(Exception):
    """Vocal Bridge connector missing (friendly 503, never a raw error)."""


class VoiceUpstreamError(Exception):
    """Token upstream failed (friendly 502)."""


def _fetch_token(url: str, participant_name: str, api_key: str = "") -> dict:
    """One token POST. Fake this in tests (no network)."""
    import httpx

    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    resp = httpx.post(url, json={"participant_name": participant_name},
                      headers=headers, timeout=20.0)
    resp.raise_for_status()
    return resp.json()


def request_voice_token(participant_name: str, env=None,
                        gateway_map: dict | None = None) -> dict:
    """Proxy the Vocal Bridge token request through the gateway.

    Gateway mode: ``POST <base>/api/v1/token`` with no auth header (the
    gateway injects credentials). Falls back to ``VOCAL_BRIDGE_API_KEY``
    only when the gateway has no connector. The returned dict is passed
    through untouched to the browser (``livekit_url``, ``token``,
    ``room_name``, ``participant_identity``, ...).
    """
    import os

    env = os.environ if env is None else env
    from . import gateway
    from .connectors import ember_only

    if ember_only():
        raise VoiceUnavailable("voice is off in Ember-only mode")
    base = gateway.get_base_url("vocal-bridge", gateway_map)
    try:
        if base:
            return _fetch_token(f"{base}/api/v1/token", participant_name)
        key = (env.get("VOCAL_BRIDGE_API_KEY") or "").strip()
        if key:
            return _fetch_token(
                "https://api.vocalbridge.io/v1/api/v1/token",
                participant_name, api_key=key)
    except (VoiceUnavailable, VoiceUpstreamError):
        raise
    except Exception as exc:
        raise VoiceUpstreamError(f"token request failed: {exc}") from exc
    raise VoiceUnavailable(MISSING_MESSAGE)


# --- Voice call records (chat card summaries) -------------------------------

VOICE_SCHEMA = """
CREATE TABLE IF NOT EXISTS voice_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL REFERENCES chats(id),
    started_at REAL NOT NULL,
    duration_sec REAL NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0,
    captions TEXT NOT NULL DEFAULT '[]'
);
"""


class VoiceStore:
    """Persists one row per finished voice call (summary card data)."""

    def __init__(self, db_path, chats=None):
        from pathlib import Path

        self.db_path = Path(db_path)

    def ensure(self) -> None:
        import sqlite3

        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        con = sqlite3.connect(str(self.db_path))
        try:
            con.executescript(VOICE_SCHEMA)
            con.commit()
        finally:
            con.close()

    def record(self, chat_id: int, started_at: float, duration_sec: float,
               cost_usd: float, captions: list) -> dict:
        import sqlite3

        self.ensure()
        con = sqlite3.connect(str(self.db_path))
        try:
            cur = con.execute(
                "INSERT INTO voice_calls (chat_id, started_at, duration_sec,"
                " cost_usd, captions) VALUES (?, ?, ?, ?, ?)",
                (chat_id, started_at, duration_sec, cost_usd,
                 json.dumps(captions or [])),
            )
            con.commit()
            return {"id": cur.lastrowid, "chat_id": chat_id,
                    "started_at": started_at, "duration_sec": duration_sec,
                    "cost_usd": cost_usd, "captions": captions or []}
        finally:
            con.close()

    def list_for_chat(self, chat_id: int) -> list:
        import sqlite3

        self.ensure()
        con = sqlite3.connect(str(self.db_path))
        try:
            rows = con.execute(
                "SELECT id, chat_id, started_at, duration_sec, cost_usd,"
                " captions FROM voice_calls WHERE chat_id=? ORDER BY id",
                (chat_id,),
            ).fetchall()
        finally:
            con.close()
        out = []
        for r in rows:
            try:
                captions = json.loads(r[5] or "[]")
            except Exception:
                captions = []
            out.append({"id": r[0], "chat_id": r[1], "started_at": r[2],
                        "duration_sec": r[3], "cost_usd": r[4],
                        "captions": captions})
        return out
