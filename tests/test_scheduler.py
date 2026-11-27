"""Scheduler: due/recurring/catch-up math + automation cap enforcement."""
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from conftest import future_iso
from littlemuse.scheduler import cron_next, next_run_for

NOW = 1794000000.0  # 2026-11-06T21:20Z (a Friday)


def _dt(ts):
    return datetime.fromtimestamp(ts, tz=timezone.utc)


def test_once_next_run():
    assert next_run_for("once", run_at=NOW + 100, after_ts=NOW) == NOW + 100


def test_daily_next_run_before_and_after_time():
    morning = _dt(next_run_for("daily", time_of_day="07:00", after_ts=NOW))
    assert (morning.hour, morning.minute) == (7, 0) and morning.day == 7
    early = NOW - 12 * 3600  # 09:20 same day -> next day 07:00
    nxt = _dt(next_run_for("daily", time_of_day="07:00", after_ts=early))
    assert nxt.day == _dt(early).day + 1


def test_weekly_next_run():
    friday = _dt(next_run_for("weekly", time_of_day="09:00", weekday=4, after_ts=NOW))
    assert friday.weekday() == 4 and friday.day == 13  # 09:00 Fri already passed
    same_day = _dt(next_run_for("weekly", time_of_day="23:00", weekday=4, after_ts=NOW))
    assert same_day.day == 6  # later Fri still today


def test_cron_next_run():
    mon = _dt(cron_next("0 9 * * 1", NOW))
    assert mon.weekday() == 0 and (mon.hour, mon.minute) == (9, 0)
    q = _dt(cron_next("*/15 * * * *", NOW))
    assert q.minute % 15 == 0
    first = _dt(cron_next("30 8 1 * *", NOW))
    assert first.day == 1 and (first.hour, first.minute) == (8, 30)


def test_fire_once_marks_done(scheduler_store):
    item = scheduler_store.create("reminder", "cake", run_at=NOW - 5, now=NOW - 10)
    fired = scheduler_store.fire_due(lambda i, late: "delivered", now=NOW)
    assert len(fired) == 1 and fired[0]["late"] is False
    assert scheduler_store.get(item["id"])["status"] == "done"
    assert scheduler_store.fire_due(lambda i, late: "x", now=NOW) == []


def test_recurring_reschedules(scheduler_store):
    item = scheduler_store.create("task", "brief", schedule_kind="daily",
                                  time_of_day="07:00", now=NOW)
    first_next = item["next_run"]
    fired = scheduler_store.fire_due(lambda i, late: "brief", now=first_next + 5)
    assert len(fired) == 1 and fired[0]["late"] is False
    after = scheduler_store.get(item["id"])
    assert after["status"] == "active"
    assert after["next_run"] > first_next  # next daily occurrence
    assert after["last_run"] == first_next + 5


def test_catch_up_marks_late_deliveries(scheduler_store):
    # Missed while "off": next_run well in the past at catch-up time.
    item = scheduler_store.create("reminder", "missed", run_at=NOW - 7200, now=NOW - 7200)
    fired = scheduler_store.fire_due(lambda i, late: "late-delivered", now=NOW)
    assert fired[0]["late"] is True
    rows = scheduler_store.recent_deliveries()
    assert rows[0]["late"] is True and rows[0]["item_id"] == item["id"]


def test_cancel_prevents_firing(scheduler_store):
    item = scheduler_store.create("reminder", "nope", run_at=NOW + 10, now=NOW)
    assert scheduler_store.cancel(item["id"])["status"] == "cancelled"
    assert scheduler_store.fire_due(lambda i, late: "x", now=NOW + 100) == []


def test_once_create_defaults_run_at(scheduler_store):
    # The Activity panel sends no run_at: creation must succeed with a
    # future next_run instead of raising "once schedule needs run_at".
    item = scheduler_store.create("reminder", "milk", now=NOW)
    assert item["status"] == "active"
    assert item["next_run"] == NOW + 3600


def test_schedule_api_roundtrip(app_client):
    created = app_client.post("/api/schedule", json={
        "kind": "reminder", "title": "Pick up cake",
        "run_at": future_iso(_dt(NOW).timestamp(), 3600),
    }).json()
    assert created["status"] == "active" and created["kind"] == "reminder"
    reminder_tab = app_client.get("/api/reminders").json()
    assert any(i["id"] == created["id"] for i in reminder_tab["reminders"])
    cancelled = app_client.post(f"/api/schedule/{created['id']}/cancel").json()
    assert cancelled["status"] == "cancelled"
    assert app_client.post("/api/schedule/999999/cancel").status_code == 404


def test_tick_delivers_due_reminder(app_client):
    past = future_iso(NOW, -10)  # already overdue -> tick delivers immediately
    created = app_client.post("/api/schedule", json={
        "kind": "reminder", "title": "Due now", "run_at": past,
    }).json()
    out = app_client.post("/api/schedule/tick").json()
    assert any(d["item_id"] == created["id"] for d in out["deliveries"])
    assert app_client.get("/api/schedule", params={"kind": "reminder"}).json()["items"][0]["status"] == "done"


def test_automation_runs_under_automation_bucket(app, mock, client):
    with TestClient(app) as tc:
        created = tc.post("/api/schedule", json={
            "kind": "automation", "title": "Daily brief", "body": "Summarize today's items",
            "schedule_kind": "daily", "time_of_day": "07:00",
        }).json()
        # force due by ticking the store through the app's own deliver
        item = app.state.scheduler.get(created["id"])
        note = app.state.deliver(item, late=False)
        assert mock.calls > 0  # automation did call the model
        assert any(r["bucket"] == "automation" for r in client.ledger.recent(10))
        events = app.state.timeline.list_events()
        assert any(e["kind"] == "automation" for e in events)
        assert "Ran automation" in note


def test_automation_per_run_cap_skips_model(app, mock, settings):
    settings.automation_per_run_cap = 0.000001  # smaller than any estimate
    from littlemuse.ember_client import estimate_cost, estimate_tokens
    assert estimate_cost(estimate_tokens("a prompt"), 512) > settings.automation_per_run_cap
    with TestClient(app) as tc:
        created = tc.post("/api/schedule", json={
            "kind": "automation", "title": "Too expensive", "body": "do a lot of work here",
            "schedule_kind": "daily", "time_of_day": "07:00",
        }).json()
        note = app.state.run_automation(app.state.scheduler.get(created["id"]))
        assert "skipped" in note and "per-run cap" in note
        assert mock.calls == 0  # no model call happened
        assert app.state.timeline.list_events()[0]["kind"] == "automation"


def test_agent_reminder_tools_via_execute(store, scheduler_store, approval_store, mock, client):
    from littlemuse.agent import run_turn
    result = run_turn(
        "Remind me to pick up the cake", client, store,
        decision={"intent": "reminder", "needs_tools": True, "effort": "minimal"},
        scheduler=scheduler_store, approvals=approval_store,
    )
    assert result["tools_used"] == ["reminder_create"]
    items = scheduler_store.list_items("reminder")
    assert len(items) == 1 and items[0]["status"] == "active"
    assert result["content"], "agent should confirm"
