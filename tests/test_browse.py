"""Browse tests — fakes only (no live Browserbase, no network)."""
from __future__ import annotations

import pytest

from littlemuse import browse
from littlemuse.agent import execute_tool
from littlemuse.user_settings import UserSettingsStore


class _FakeEmber:
    def __init__(self, text='{"steps": [{"action": "navigate", "url": "https://example.com", "query": null, "selector": null, "seconds": null}]}'):
        self.text = text

    def chat(self, *a, **k):
        assert k.get("effort") == "low"

        class R:
            text = self_text
        R.text = self.text
        return R()


def test_fake_browser_yields_frames_and_done():
    events = []
    result = browse.FakeBrowser("check LEGO Duplo", "https://target.com/x").run(events.append)
    types = [e["type"] for e in events]
    assert "frame" in types and "step" in types and types[-1] == "done"
    frames = [e for e in events if e["type"] == "frame"]
    assert frames and all(e["data"] for e in frames)
    assert result["source"] == "https://target.com/x"
    assert any("Opening target.com" in e["text"] for e in events if e["type"] == "step")


def test_plan_steps_uses_low_effort_and_filters():
    steps = browse.plan_steps(_FakeEmber(), "check stock", "https://example.com")
    assert steps and steps[0]["action"] == "navigate"
    bad = browse.plan_steps(_FakeEmber('{"steps": [{"action": "submit_form"}, {"action": "read"}]}'), "g", None)
    assert all(s["action"] in browse.ALLOWED_ACTIONS for s in bad)


def test_plan_steps_fallback_when_client_fails():
    class Boom:
        def chat(self, *a, **k):
            raise RuntimeError("down")
    steps = browse.plan_steps(Boom(), "g", "https://example.com")
    assert steps[0]["action"] == "navigate"


def test_same_host_and_sensitive_guard():
    assert browse._same_host("target.com", "target.com")
    assert not browse._same_host("target.com", "evil.com")
    assert browse._looks_sensitive("https://x.com/checkout")
    assert browse._looks_sensitive("/login?next=/")
    assert not browse._looks_sensitive("/products/lego")


def test_manager_fake_run_completes():
    mgr = browse.BrowseManager(gateway_map_fn=lambda: {}, client=_FakeEmber())
    job = mgr.start("check prices", "https://target.com", fake=True)
    snap = mgr.wait(job, timeout=10)
    assert snap["status"] == "done"
    assert snap["summary"]
    assert snap["has_frame"] is True


def test_manager_offline_uses_fake_without_base():
    mgr = browse.BrowseManager(gateway_map_fn=lambda: {}, client=_FakeEmber())
    job = mgr.start("check", "https://target.com", fake=False)
    snap = mgr.wait(job, timeout=10)
    assert snap["status"] == "done"


def test_manager_releases_session_on_real_path():
    released = []
    mgr = browse.BrowseManager(
        gateway_map_fn=lambda: {"browserbase": "https://gw.test"},
        client=_FakeEmber(),
        session_create=lambda base, timeout=300: {"id": "sess-1", "connectUrl": "wss://cdp.test"},
        session_release=lambda base, sid: released.append((base, sid)),
    )
    # Force the offline-safe path: monkeypatch execute_real so no playwright.
    import littlemuse.browse as bmod
    orig = bmod.execute_real
    bmod.execute_real = lambda url, steps, emit: (
        emit({"type": "step", "text": "Reading prices", "url": "https://example.com"}),
        emit({"type": "frame", "data": "AAA", "url": "https://example.com"}),
        {"summary": "saw prices", "url": "https://example.com", "text": "saw prices", "source": "https://example.com"},
    )[2]
    try:
        job = mgr.start("check", "https://example.com")
        snap = mgr.wait(job, timeout=10)
    finally:
        bmod.execute_real = orig
    assert snap["status"] == "done"
    assert released == [("https://gw.test", "sess-1")]


def test_browse_tool_auto_allow_returns_source(settings, store):
    mgr = browse.BrowseManager(gateway_map_fn=lambda: {}, client=_FakeEmber())
    us = UserSettingsStore(settings.data_dir)
    us.update({"browse_enabled": True})  # offline default is off unless discovered
    out = execute_tool(
        store, "browse_web", {"goal": "check stock", "start_url": "https://target.com"},
        browse=mgr, user_settings=us,
    )
    assert "Source: https://target.com" in out


def test_browse_tool_off_respects_toggle(settings, store):
    us = UserSettingsStore(settings.data_dir)
    us.update({"browse_enabled": False})
    mgr = browse.BrowseManager(gateway_map_fn=lambda: {}, client=_FakeEmber())
    out = execute_tool(
        store, "browse_web", {"goal": "check", "start_url": None},
        browse=mgr, user_settings=us,
    )
    assert "turned off" in out.lower()


def test_browse_tool_ask_policy_proposes_approval(settings, store, approval_store):
    us = UserSettingsStore(settings.data_dir)
    us.update({"browse_enabled": True, "approval_policy": {"browse": "ask"}})
    mgr = browse.BrowseManager(gateway_map_fn=lambda: {}, client=_FakeEmber())
    out = execute_tool(
        store, "browse_web", {"goal": "check", "start_url": None},
        approvals=approval_store, browse=mgr, user_settings=us,
    )
    assert "approval #" in out.lower()
    pending = approval_store.list_approvals(status="pending")
    assert any(a["kind"] == "browse" for a in pending)


def test_settings_roundtrip(settings):
    us = UserSettingsStore(settings.data_dir)
    assert us.get()["approval_policy"]["browse"] == "auto-allow"
    us.update({"browse_enabled": True, "approval_policy": {"browse": "ask"}})
    got = us.get()
    assert got["browse_enabled"] is True
    assert got["approval_policy"]["browse"] == "ask"
    assert us.browse_enabled(True) is True
    assert us.browse_enabled(False) is True  # explicit on wins


def test_browse_api_endpoints(app_client):
    r = app_client.post("/api/browse/start", json={"goal": "check test", "start_url": "https://example.com"})
    assert r.status_code == 200, r.text
    job_id = r.json()["job_id"]
    r = app_client.get(f"/api/browse/{job_id}")
    assert r.status_code == 200
    assert r.json()["status"] in ("running", "done")
    r = app_client.get(f"/api/browse/{job_id}/stream")
    assert r.status_code == 200
    assert "frame" in r.text or "done" in r.text or "step" in r.text


def test_user_settings_api(app_client):
    r = app_client.get("/api/user-settings")
    assert r.status_code == 200
    assert r.json()["approval_policy"]["browse"] == "auto-allow"
    r = app_client.put("/api/user-settings", json={"browse_enabled": False})
    assert r.status_code == 200
    assert r.json()["browse_enabled"] is False
    assert r.json()["browse_effective"] is False
