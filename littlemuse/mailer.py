"""Email sending adapter (M2): demo outbox by default, AgentMail optional.

Demo mode (default): `send` lands in the demo outbox — nothing leaves the
app without approval, and nothing leaves the app at all in demo mode.
Real delivery needs agentmail key from env `AGENTMAIL_API_KEY` plus
`AGENTMAIL_ENABLED=true`; tests never touch this path (no network, no key).
"""
from __future__ import annotations

import os
from typing import Any

AGENTMAIL_BASE_URL = "https://api.agentmail.to/v1"


class Mailer:
    """Interface: send a message and return a receipt dict {via, sent}."""

    via = "demo"

    def send(self, to: str, subject: str, body: str) -> dict[str, Any]:
        raise NotImplementedError


class DemoMailer(Mailer):
    """Fictional/demo mailbox: keeps messages in the outbox, sends nothing."""

    via = "demo"

    def __init__(self):
        self.sent: list[dict] = []

    def send(self, to: str, subject: str, body: str) -> dict[str, Any]:
        receipt = {"via": self.via, "sent": False, "to": to, "subject": subject}
        self.sent.append(receipt)
        return receipt


class AgentMailMailer(Mailer):
    """Live AgentMail adapter. Requires AGENTMAIL_API_KEY; off by default.

    Endpoint is AgentMail's v1 message API (inbox + send). Kept minimal
    and lazy-importing httpx so the demo path needs no network at all.

    Gateway mode (``base_url`` set beyond the default): paths appended to
    the gateway base, no Authorization header.
    """

    via = "agentmail"

    def __init__(self, api_key: str = "", base_url: str = AGENTMAIL_BASE_URL):
        self.via_gateway = bool(base_url and base_url.rstrip("/") != AGENTMAIL_BASE_URL)
        if self.via_gateway:
            self.api_key = ""
            self.base_url = base_url.rstrip("/")
        else:
            if not api_key:
                raise RuntimeError("AGENTMAIL_API_KEY is required for the AgentMail adapter")
            self.api_key = api_key
            self.base_url = base_url.rstrip("/")

    def send(self, to: str, subject: str, body: str) -> dict[str, Any]:
        import httpx  # local: demo/tests never import the HTTP stack here

        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        resp = httpx.post(
            f"{self.base_url}/messages",
            headers=headers,
            json={"to": to, "subject": subject, "body": body},
            timeout=15.0,
        )
        resp.raise_for_status()
        return {"via": self.via, "sent": True, "to": to, "subject": subject,
                "status": resp.status_code}


def mailer_from_env(env=None, gateway_map=None) -> Mailer:
    """Demo unless AgentMail is gateway-discovered or AGENTMAIL_API_KEY is
    set AND AGENTMAIL_ENABLED=true. Sending still requires approval."""
    env = os.environ if env is None else env
    hint = gateway_map
    if hint is None:
        from . import gateway

        hint = gateway.peek()
    gw = hint.get("agentmail") if isinstance(hint, dict) else None
    if gw:
        return AgentMailMailer(base_url=gw)
    key = env.get("AGENTMAIL_API_KEY", "")
    enabled = (env.get("AGENTMAIL_ENABLED", "") or "").lower() in ("1", "true", "yes")
    if key and enabled:
        return AgentMailMailer(api_key=key)
    return DemoMailer()
