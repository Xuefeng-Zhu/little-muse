"""API tests: chat with receipts, memory browser, budget, read-only mode."""
from conftest import seed_spend


def test_health(app_client):
    data = app_client.get("/api/health").json()
    assert data["ok"] is True
    assert data["model"] == "muse-ember-1.0"
    assert data["provider"] == "mock"


def test_chat_returns_receipt_fields(app_client):
    data = app_client.post("/api/chat", json={"message": "What is Mia allergic to?"}).json()
    assert "peanut" in data["content"].lower()
    assert data["cost_usd"] > 0
    assert data["usage"]["input_tokens"] > 0
    assert 50 <= data["cache_hit_pct"] <= 86
    assert data["mode"] == "full"
    assert data["readonly"] is False


def test_empty_chat_rejected(app_client):
    assert app_client.post("/api/chat", json={"message": "   "}).status_code == 400


def test_memory_browser_endpoints(app_client):
    files = app_client.get("/api/memory/files").json()["files"]
    assert "people/mia.md" in files
    content = app_client.get("/api/memory/file", params={"path": "people/mia.md"}).json()["content"]
    assert "peanut" in content.lower()
    hits = app_client.get("/api/memory/search", params={"q": "peanut allergy"}).json()["results"]
    assert hits and hits[0]["path"] == "people/mia.md"
    assert app_client.get("/api/memory/file", params={"path": "../x.md"}).status_code == 400


def test_memory_write_endpoints(app_client):
    r = app_client.post("/api/memory/write", json={"path": "topics/check.md", "content": "# Check\n"})
    assert r.status_code == 200 and r.json()["path"] == "topics/check.md"
    assert app_client.post("/api/memory/remember", json={"fact": "The family likes oat milk"}).status_code == 200


def test_budget_shape(app_client):
    app_client.post("/api/chat", json={"message": "What is Mia allergic to?"})
    b = app_client.get("/api/budget").json()
    for key in (
        "spent", "hard_stop", "abs_cap", "remaining", "mode", "per_feature",
        "per_bucket", "cache_hit_pct", "calls", "projected_days", "today_spent",
    ):
        assert key in b, key
    assert b["spent"] > 0
    assert b["mode"] == "full"
    assert "chat" in b["per_feature"]
    ledger = app_client.get("/api/ledger").json()["calls"]
    assert ledger and ledger[0]["status"] == "ok"


def test_readonly_mode_rest_of_app_works(app_client, ledger):
    seed_spend(ledger, 8.05)
    b = app_client.get("/api/budget").json()
    assert b["mode"] == "readonly" and b["readonly"] is True
    chat = app_client.post("/api/chat", json={"message": "hello there"}).json()
    assert chat["readonly"] is True
    assert "read-only" in chat["content"]
    assert app_client.get("/api/memory/files").status_code == 200
    assert app_client.get("/api/ledger").status_code == 200


def test_budget_reset(app_client):
    app_client.post("/api/chat", json={"message": "What is Mia allergic to?"})
    assert app_client.get("/api/budget").json()["spent"] > 0
    assert app_client.post("/api/budget/reset").json() == {"ok": True}
    assert app_client.get("/api/budget").json()["spent"] == 0


def test_root_serves_page(app_client):
    r = app_client.get("/")
    assert r.status_code == 200
    assert "Little Muse" in r.text
