"""Approvals: propose -> edit/approve/decline; nothing runs without approval."""
from littlemuse.mailer import AgentMailMailer, DemoMailer, mailer_from_env


def test_propose_edit_approve_email_goes_to_demo_outbox(app_client):
    proposed = app_client.post("/api/approvals", json={
        "kind": "email_draft", "title": "Reply to school",
        "payload": {"to": "office@school.example", "subject": "Re: form", "body": "Draft one."},
    }).json()
    assert proposed["status"] == "pending"
    # before approval: nothing in the outbox
    assert app_client.get("/api/inbox").json()["outbox"] == []

    edited = app_client.post(f"/api/approvals/{proposed['id']}/edit", json={
        "payload": {"body": "Edited draft."},
    }).json()
    assert edited["payload"]["body"] == "Edited draft."

    approved = app_client.post(f"/api/approvals/{proposed['id']}/approve").json()
    assert approved["approval"]["status"] == "executed"
    assert approved["checkpoint"]["id"]  # snapshot taken before the write
    inbox = app_client.get("/api/inbox").json()
    assert len(inbox["outbox"]) == 1
    assert inbox["outbox"][0]["body"] == "Edited draft."
    assert inbox["outbox"][0]["via"] == "demo"
    # double-approve / approve-after-executed is refused
    again = app_client.post(f"/api/approvals/{proposed['id']}/approve")
    assert again.status_code == 400


def test_decline_runs_nothing(app_client, scheduler_store):
    proposed = app_client.post("/api/approvals", json={
        "kind": "reminder", "title": "Cake",
        "payload": {"title": "Cake", "run_at": "2026-12-01T17:00:00Z"},
    }).json()
    declined = app_client.post(f"/api/approvals/{proposed['id']}/decline").json()
    assert declined["status"] == "declined"
    assert scheduler_store.list_items("reminder") == []
    assert app_client.get("/api/inbox").json()["outbox"] == []


def test_approved_reminder_and_memory_change_execute(app_client, scheduler_store, store):
    r = app_client.post("/api/approvals", json={
        "kind": "reminder", "title": "Cake",
        "payload": {"title": "Pick up cake", "run_at": "2026-12-01T17:00:00Z"},
    }).json()
    app_client.post(f"/api/approvals/{r['id']}/approve")
    items = scheduler_store.list_items("reminder")
    assert items and items[0]["title"] == "Pick up cake"

    before = store.read("USER.md")
    m = app_client.post("/api/approvals", json={
        "kind": "memory_remember", "title": "Fact",
        "payload": {"fact": "The family likes oat milk"},
    }).json()
    app_client.post(f"/api/approvals/{m['id']}/approve")
    assert "oat milk" in store.read("USER.md")
    assert store.read("USER.md") != before

    w = app_client.post("/api/approvals", json={
        "kind": "memory_write", "title": "Note",
        "payload": {"path": "topics/note.md", "content": "# Note\n"},
    }).json()
    app_client.post(f"/api/approvals/{w['id']}/approve")
    assert store.read("topics/note.md") == "# Note\n"


def test_declined_memory_change_does_not_write(app_client, store):
    m = app_client.post("/api/approvals", json={
        "kind": "memory_remember", "title": "Fact",
        "payload": {"fact": "Declined fact xyz"},
    }).json()
    app_client.post(f"/api/approvals/{m['id']}/decline")
    assert "Declined fact xyz" not in store.read("USER.md")


def test_inbox_seed_is_fictional_lin_family(app_client):
    emails = app_client.get("/api/inbox").json()["emails"]
    assert len(emails) == 6
    assert any("daycare" in e["from_addr"].lower() for e in emails)
    assert any("mia" in (e["subject"] + e["body"]).lower() for e in emails)


def test_agent_email_draft_queues_approval_not_sent(client, store, scheduler_store, approval_store):
    from littlemuse.agent import run_turn
    result = run_turn(
        "Draft an email to the school about the form", client, store,
        decision={"intent": "chat", "needs_tools": True, "effort": "minimal"},
        scheduler=scheduler_store, approvals=approval_store,
    )
    assert result["tools_used"] == ["email_draft"]
    assert "approval" in result["content"].lower()
    pending = approval_store.list_approvals("pending")
    assert len(pending) == 1 and pending[0]["kind"] == "email_draft"
    assert approval_store.list_outbox() == []  # nothing left the app


def test_mailer_defaults_to_demo_off_by_default():
    assert isinstance(mailer_from_env({}), DemoMailer)
    assert isinstance(mailer_from_env({"AGENTMAIL_API_KEY": "x"}), DemoMailer)
    assert isinstance(
        mailer_from_env({"AGENTMAIL_API_KEY": "x", "AGENTMAIL_ENABLED": "true"}),
        AgentMailMailer,
    )


def test_bad_proposal_rejected(app_client):
    r = app_client.post("/api/approvals", json={"kind": "bank_transfer", "title": "t", "payload": {}})
    assert r.status_code == 400
    assert app_client.post("/api/approvals/999999/approve").status_code == 404
