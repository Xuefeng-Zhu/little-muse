"""User settings persisted as JSON (data/settings.json).

Holds: browse toggle override, approvals policy, AgentMail inbox selection.
``browse_enabled`` is tri-state: None means "auto" (on iff Browserbase is
discovered via the gateway), True/False is the user's explicit override.
"""
from __future__ import annotations

import json
import threading
from pathlib import Path

DEFAULTS = {
    "browse_enabled": None,  # None = auto
    "approval_policy": {"browse": "auto-allow"},
    "agentmail_inbox_id": None,
    "agentmail_email": None,
    "agentmail_display_name": None,
    "voice_max_call_seconds": 600,
    "voice_auto_end": True,
    "dictation_engine": "auto",  # auto | browser | whisper
}


class UserSettingsStore:
    def __init__(self, data_dir):
        self.path = Path(data_dir) / "settings.json"
        self._lock = threading.RLock()

    def _load_raw(self) -> dict:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def get(self) -> dict:
        with self._lock:
            raw = self._load_raw()
            out = dict(DEFAULTS)
            out.update({k: v for k, v in raw.items() if k in DEFAULTS})
            # merge approval_policy subkeys
            try:
                pol = dict(out["approval_policy"])
                if isinstance(raw.get("approval_policy"), dict):
                    pol.update(raw["approval_policy"])
                out["approval_policy"] = {**{"browse": "auto-allow"}, **pol}
            except Exception:
                out["approval_policy"] = {"browse": "auto-allow"}
            return out

    def update(self, patch: dict) -> dict:
        with self._lock:
            raw = self._load_raw()
            for k in DEFAULTS:
                if k in patch:
                    raw[k] = patch[k]
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(raw, indent=2), encoding="utf-8")
            tmp.replace(self.path)
            return self.get()

    def browse_enabled(self, browserbase_discovered: bool) -> bool:
        val = self.get().get("browse_enabled")
        if val is None:
            return bool(browserbase_discovered)
        return bool(val)
