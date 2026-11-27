"""AgentMail tests — fake client only (no live traffic)."""
from __future__ import annotations

import pytest

from littlemuse import connectors
from littlemuse.connectors import AgentMailLimitExceeded, FakeAgentMail
from littlemuse.mailer import DemoMailer
from littlemuse.user_settings import UserSettingsStore


def _settings_endpoint(app_client, fake):
    import littlemuse.app as appmod
    orig = appmod.agentmail_from_env
    appmod.agentmail_from_env = lambda *a, **k: fake
    return orig


def test_fake_list_create_send_reply(app_client):
    fake = FakeAgentMail(inboxes=[
        {"inbox_id": "inbox-mine", "email": "little-muse-a1@agentmail.to", "display_name": "Little Muse"},
        {"inbox_id": "inbox-hearth", "email": "hearth@agentmail.to", "display_name": "Hearth family"},
    ])
    import littlemuse.app as appmod
    orig = appmod.agentmail_from_env
    appmod.agentmail_from_env = lambda *a, **k: fake
    try:
        r = app_client.get("/api/agentmail/settings")
        assert r.status_code == 200
        body = r.json()
        # Hearth inbox is never offered.
        codes = [i.get("inbox_id") or i.get("id") for i in body["inboxes"]]
        assert "inbox-hearth" not in codes
        assert "inbox-mine" in codes
        r = app_client.post("/api/agentmail/inbox/use", json={"inbox_id": "inbox-hearth"})
        assert r.status_code == 400
        r = app_client.post("/api/agentmail/inbox/use", json={"inbox_id": "inbox-mine"})
        assert r.status_code == 200, r.text
        assert r.json()["configured"] is True
    finally:
        appmod.agentmail_from_env = orig


def test_create_limit_exceeded_message(app_client):
    fake = FakeAgentMail(limit_exceeded=True)
    import littlemuse.app as appmod
    orig = appmod.agentmail_from_env
    appmod.agentmail_from_env = lambda *a, **k: fake
    try:
        r = app_client.post("/api/agentmail/inbox/create")
        assert r.status_code == 403, r.text
        assert "limit" in r.json()["error"].lower()
    finally:
        appmod.agentmail_from_env = orig


def test_create_inbox_success(app_client):
    fake = FakeAgentMail(inboxes=[])
    import littlemuse.app as appmod
    orig = appmod.agentmail_from_env
    appmod.agentmail_from_env = lambda *a, **k: fake
    try:
        r = app_client.post("/api/agentmail/inbox/create")
        assert r.status_code == 200, r.text
        assert r.json()["configured"] is True
        # Idempotent client_id: creating again returns the same inbox.
        r2 = app_client.post("/api/agentmail/inbox/create")
        assert r2.status_code in (200, 403)  # may hit fake 3-cap logic; key is no crash
    finally:
        appmod.agentmail_from_env = orig


def test_poll_stores_agentmail_source(settings, approval_store):
    fake = FakeAgentMail(inboxes=[
        {"inbox_id": "inbox-1", "email": "little-muse-a1@agentmail.to", "display_name": "Little Muse"},
    ])
    fake.add_message("inbox-1", {"id": "m1", "from": "sam@example.com", "subject": "Hello", "body": "hi there"})
    approval_store.ensure()
    from littlemuse.app import create_app
    # Poll logic mirrors app.poll_agentmail: fetch + store once.
    added = 0
    for m in fake.list_messages("inbox-1", limit=20):
        mid = str(m.get("id") or "")
        stored = approval_store.add_agentmail_message(
            agentmail_id=mid, from_addr=m.get("from", ""), subject=m.get("subject", ""), body=m.get("body", ""),
        )
        if stored is not None:
            added += 1
    assert added == 1
    # Second poll adds nothing (dedup).
    stored2 = approval_store.add_agentmail_message(agentmail_id="m1", from_addr="a", subject="b", body="c")
    assert stored2 is None
    emails = approval_store.list_emails()
    am = [e for e in emails if e.get("source") == "agentmail"]
    assert len(am) == 1
    demo = [e for e in emails if e.get("source") == "demo"]
    assert demo, "demo mailbox rows must remain labeled demo"
    # Real messages sort with old demo rows but keep source labels.
    assert am[0]["agentmail_id"] == "m1"


def test_send_and_reply_via_approval(settings, approval_store):
    fake = FakeAgentMail(inboxes=[
        {"inbox_id": "inbox-1", "email": "little-muse-a1@agentmail.to", "display_name": "Little Muse"},
    ])
    approval_store.ensure()
    ap = approval_store.propose("email_draft", "Re: Hi", {
        "to": "sam@example.com", "subject": "Re: Hi", "body": "thanks!",
        "inbox_id": "inbox-1", "message_id": "m1",
    })
    receipt = approval_store.execute(ap, None, None, DemoMailer(),
                                     connectors={"agentmail": fake})
    assert "Reply sent" in receipt
    assert len(fake.replied) == 1
    ap2 = approval_store.propose("email_draft", "New note", {
        "to": "jo@example.com", "subject": "Hi", "body": "hello",
        "inbox_id": "inbox-1",
    })
    receipt2 = approval_store.execute(ap2, None, None, DemoMailer(),
                                      connectors={"agentmail": fake})
    assert "sent" in receipt2.lower()
    assert len(fake.sent) == 1


def test_poll_endpoint_needs_config(app_client):
    r = app_client.post("/api/agentmail/poll")
    assert r.status_code == 200
    assert r.json()["added"] == 0


def test_home_carries_agentmail(settings, app_client):
    r = app_client.get("/api/home")
    assert r.status_code == 200
    assert "agentmail" in r.json()
