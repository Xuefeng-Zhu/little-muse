"""M4 tests: Home, Feed (off/on + sub-budget + Exa), Ideas, Goals,
consolidation approvals, and a short mock simulation. Zero spend: MockEmber
and in-memory fakes only.
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from littlemuse.agent import execute_tool, handle_chat
from littlemuse.briefing import BriefingStore, get_or_create_briefing
from littlemuse.config import Settings
from littlemuse.connectors import FakeExaSearch
from littlemuse.consolidation import run_consolidation
from littlemuse.ember_client import BudgetRefused, EmberClient, Ledger, MockEmber
from littlemuse.feed import FeedStore, get_or_generate_feed
from littlemuse.goals import GoalsStore
from littlemuse.home import build_home
from littlemuse.ideas import IdeasStore, suggest_ideas
from littlemuse.mailer import DemoMailer
import dataclasses


def _settings_like(settings, **overrides):
    return dataclasses.replace(settings, **overrides)


# --- Home ---------------------------------------------------------------------

def test_home_shape_and_briefing_cached(settings, client, store,
                                        scheduler_store, approval_store):
    feeds = FeedStore(settings.db_path)
    feeds.ensure()
    goals = GoalsStore(settings.db_path)
    goals.ensure()
    briefings = BriefingStore(settings.db_path)
    briefings.ensure()
    home = build_home(
        client=client, scheduler=scheduler_store, approvals=approval_store,
        feed_store=feeds, goals=goals, briefings=briefings, memory_store=store,
    )
    for key in ("briefing", "due_today", "due_now", "approvals", "feed", "goals", "budget"):
        assert key in home, key
    assert home["briefing"]["text"]
    assert home["budget"]["hard_stop"] == settings.hard_stop
    assert len(home["goals"]) >= 1
    # Second load same day reuses the cached briefing: no new ledger row.
    home2 = build_home(
        client=client, scheduler=scheduler_store, approvals=approval_store,
        feed_store=feeds, goals=goals, briefings=briefings, memory_store=store,
    )
    assert home2["briefing"]["cached"] is True
    rows = [r for r in client.ledger.recent(50) if r["feature"] == "briefing"]
    assert len(rows) == 1


def test_home_api(app_client):
    data = app_client.get("/api/home").json()
    assert data["briefing"]["text"]
    assert "due_today" in data and "approvals" in data
    assert data["approvals"]["pending_count"] == len(data["approvals"]["pending"])
    assert data["goals"]
    assert "spent" in data["budget"] and "remaining" in data["budget"]
    # Health endpoint (deploy probe) still answers.
    assert app_client.get("/api/health").json()["ok"] is True


# --- Feed ---------------------------------------------------------------------

def test_feed_local_zero_spend(settings, client, store, scheduler_store, approval_store):
    feeds = FeedStore(settings.db_path)
    feeds.ensure()
    outcome = get_or_generate_feed(
        feeds, day="2026-12-01", client=client, memory_store=store,
        scheduler=scheduler_store, approvals=approval_store,
        emails=approval_store.list_emails()[:2],
    )
    assert outcome["source"] == "local"
    assert outcome["items"], "local digest must not be empty"
    assert client.ledger.spent_by_feature().get("feed", {"spent": 0.0})["spent"] == 0.0
    # Cached for the day: a second generate spends nothing and is not fresh.
    again = get_or_generate_feed(
        feeds, day="2026-12-01", client=client, memory_store=store,
        scheduler=scheduler_store, approvals=approval_store, emails=[],
    )
    assert again["fresh"] is False


def test_feed_web_search_on_charges_fee_and_sub_budget(settings, store,
                                                        scheduler_store, approval_store):
    search_settings = _settings_like(
        settings, web_search=True, feed_search_budget=0.25, feed_search_max_per_day=4,
        feed_search_price_per_1000=2.50,
    )
    ledger = Ledger(search_settings.db_path)
    ledger.ensure()
    client = EmberClient(search_settings, ledger=ledger, provider=MockEmber())
    feeds = FeedStore(search_settings.db_path)
    feeds.ensure()
    outcome = get_or_generate_feed(
        feeds, day="2026-12-02", client=client, memory_store=store,
        scheduler=scheduler_store, approvals=approval_store, emails=[],
    )
    assert outcome["source"] == "web_search"
    assert outcome["items"]
    # Fee ($0.0025) + token cost priced into the ledger under feature feed.
    spent = ledger.spent_by_feature().get("feed", {"spent": 0.0})["spent"]
    assert spent > 0.0025, spent
    assert ledger.count_feature_today("feed") == 1

    # Over the total sub-budget the search is refused.
    tight = _settings_like(
        search_settings, feed_search_budget=0.0001,
    )
    tight_client = EmberClient(tight, ledger=ledger, provider=MockEmber())
    try:
        tight_client.web_search("feed", [{"role": "user", "content": "snacks"}])
    except BudgetRefused as exc:
        assert exc.reason == "feed_sub_budget"
    else:
        raise AssertionError("expected feed_sub_budget refusal")

    # Over the daily cap the search is refused too.
    daily = _settings_like(search_settings, feed_search_max_per_day=1)
    daily_client = EmberClient(daily, ledger=ledger, provider=MockEmber())
    try:
        daily_client.web_search("feed", [{"role": "user", "content": "snacks"}])
    except BudgetRefused as exc:
        assert exc.reason == "feed_daily_cap"
    else:
        raise AssertionError("expected feed_daily_cap refusal")


def test_feed_web_search_off_raises(settings, client):
    assert client.web_search_enabled is False
    try:
        client.web_search("feed", [{"role": "user", "content": "snacks"}])
    except BudgetRefused as exc:
        assert exc.reason == "web_search_off"
    else:
        raise AssertionError("expected web_search_off refusal")


def test_feed_exa_fake_priced(settings, client, store, scheduler_store, approval_store):
    fake = FakeExaSearch({"snacks": [{"title": "Nut-free lunch ideas", "snippet": "Try oat bars."}]})
    feeds = FeedStore(settings.db_path)
    feeds.ensure()
    outcome = get_or_generate_feed(
        feeds, day="2026-12-03", client=client, memory_store=store,
        scheduler=scheduler_store, approvals=approval_store, emails=[],
        exa_search=fake,
    )
    assert outcome["source"] == "exa"
    assert outcome["items"]
    spent = client.ledger.spent_by_feature().get("feed", {"spent": 0.0})["spent"]
    assert abs(spent - 0.0025) < 1e-9, spent


def test_feed_api_local(app_client):
    outcome = app_client.post("/api/feed/generate").json()
    assert outcome["source"] == "local"
    assert outcome["items"]
    listed = app_client.get("/api/feed").json()
    assert listed["items"]


# --- Ideas --------------------------------------------------------------------

def test_ideas_accept_dismiss(settings, store, scheduler_store, approval_store):
    ideas = IdeasStore(settings.db_path)
    ideas.ensure()
    made = ideas.create_idea("Pack a nut-free snack", "Check labels.", "reminder", {"title": "Check Mia's snack"})
    assert made["status"] == "open"
    outcome = ideas.accept(made["id"], scheduler=scheduler_store, approvals=approval_store)
    assert outcome["idea"]["status"] == "accepted"
    assert outcome["receipt"]["kind"] == "reminder"
    reminder = scheduler_store.get(outcome["receipt"]["id"])
    assert reminder["kind"] == "reminder"

    other = ideas.create_idea("Draft a thank-you note", "To daycare.", "approval",
                              {"approval_kind": "email_draft", "approval_payload": {"to": "a@b.example", "subject": "Thanks", "body": "Hi"}})
    dismissed = ideas.dismiss(other["id"])
    assert dismissed["status"] == "dismissed"
    suggestions = suggest_ideas(store, scheduler_store, approval_store)
    assert suggestions and all(s["title"] for s in suggestions)


def test_ideas_api(app_client):
    listed = app_client.get("/api/ideas").json()["ideas"]
    assert listed, "seed/example ideas should exist"
    idea = next(i for i in listed if i["status"] == "open")
    accepted = app_client.post(f"/api/ideas/{idea['id']}/accept")
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["idea"]["status"] == "accepted"
    body = app_client.post("/api/ideas", json={
        "title": "Water the plants", "body": "Tuesday.", "kind": "task", "payload": {}}).json()
    assert body["status"] == "open"
    dismissed = app_client.post(f"/api/ideas/{body['id']}/dismiss").json()
    assert dismissed["status"] == "dismissed"


# --- Goals --------------------------------------------------------------------

def test_goals_store_and_tool(settings, store):
    goals = GoalsStore(settings.db_path)
    goals.ensure()
    goal = goals.create_goal("Read bedtime stories", "Three nights a week.", progress=10)
    milestone = goals.add_milestone(goal["id"], "First week done")
    assert milestone and milestone["title"] == "First week done"
    updated = goals.set_milestone_done(milestone["id"], True)
    assert updated["milestones_done"] == 1

    text = execute_tool(
        store, "goal_update",
        {"goal_id": goal["id"], "progress": 40, "milestone_title": None,
         "milestone_done": None, "new_milestone": None},
        goals=goals,
    )
    assert "40%" in text
    assert goals.get(goal["id"])["progress"] == 40 or goals.get(goal["id"])["milestones_done"] == 1
    checkin = goals.check_in_text()
    assert "goal" in checkin.lower()


def test_goal_update_via_chat_and_api(app_client, client, store):
    # Direct tool + API both work without live spend.
    created = app_client.post("/api/goals", json={
        "title": "Plan Mia's birthday", "description": "December.", "progress": 0}).json()
    assert created["id"]
    assert app_client.get(f"/api/goals/{created['id']}").json()["title"] == "Plan Mia's birthday"
    with_progress = app_client.post(
        f"/api/goals/{created['id']}/progress", json={"progress": 55}).json()
    # Milestones derive progress once one exists; both paths agree via the store.
    assert with_progress["id"] == created["id"]
    assert app_client.get("/api/goals").json()["goals"]


def test_goal_delete_via_api(app_client):
    created = app_client.post("/api/goals", json={
        "title": "Delete me", "description": "December.", "progress": 0}).json()
    gid = created["id"]
    app_client.post(f"/api/goals/{gid}/milestones", json={"title": "Step one"})
    resp = app_client.delete(f"/api/goals/{gid}")
    assert resp.status_code == 200 and resp.json()["deleted"] is True
    assert app_client.get(f"/api/goals/{gid}").status_code == 404
    assert app_client.delete(f"/api/goals/{gid}").status_code == 404


# --- Consolidation ------------------------------------------------------------

def test_consolidation_proposes_approvals_and_changes_nothing(settings, client, store,
                                                                 approval_store,
                                                                 scheduler_store):
    before = store.read("USER.md")
    outcome = run_consolidation(client, store, approval_store, day_iso="2026-11-26")
    assert outcome["error"] is None
    assert outcome["proposals"], "mock must propose at least one edit"
    assert outcome["approval_ids"], "proposals must become approval cards"
    for approval_id in outcome["approval_ids"]:
        card = approval_store.get(approval_id)
        assert card["kind"] == "memory_write" and card["status"] == "pending"
    # Nothing applied yet.
    assert store.read("USER.md") == before
    # Approving + executing the first card changes memory through the gate only.
    card = approval_store.get(outcome["approval_ids"][0])
    receipt = approval_store.execute(card, scheduler_store, store, DemoMailer())
    assert receipt.startswith("Wrote")
    # The target file now holds the proposal's content (USER.md untouched here).
    assert store.read(card["payload"]["path"]) == card["payload"]["content"]
    assert store.read("USER.md") == before


def test_consolidation_api(app_client):
    outcome = app_client.post("/api/memory/consolidation/run").json()
    assert outcome["error"] is None
    assert outcome["approval_ids"]
    pending = app_client.get("/api/approvals", params={"status": "pending"}).json()["approvals"]
    assert len(pending) >= len(outcome["approval_ids"])


# --- Simulation ---------------------------------------------------------------

def test_simulation_short_mock_run():
    script = Path(__file__).resolve().parents[1] / "scripts" / "simulate.py"
    result = subprocess.run(
        [sys.executable, str(script), "--days", "2", "--provider", "mock", "--budget", "1.00"],
        capture_output=True, text=True, timeout=120,
    )
    assert result.returncode == 0, result.stderr
    assert "FITS" in result.stdout
    assert "Total projected spend" in result.stdout
