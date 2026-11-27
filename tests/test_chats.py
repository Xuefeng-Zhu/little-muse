"""Chats: Main + side chats (CRUD, persistence, isolation) + rolling summaries."""
from littlemuse.chats import maybe_summarize


def test_main_chat_exists(app_client):
    chats = app_client.get("/api/chats").json()["chats"]
    assert chats[0]["name"] == "Main chat"
    assert chats[0]["is_main"] is True


def test_side_chat_crud_and_persistence(app_client):
    created = app_client.post("/api/chats", json={"name": "Weekend"}).json()
    cid = created["id"]
    assert created["is_main"] is False

    renamed = app_client.post(f"/api/chats/{cid}/rename", json={"name": "Weekend plan"}).json()
    assert renamed["name"] == "Weekend plan"
    assert app_client.post(f"/api/chats/{cid}/rename", json={"name": "  "}).status_code == 400

    reply = app_client.post(f"/api/chats/{cid}/messages", json={"message": "What is Mia allergic to?"}).json()
    assert "peanut" in reply["content"].lower()

    detail = app_client.get(f"/api/chats/{cid}").json()
    assert detail["chat"]["name"] == "Weekend plan"
    assert detail["messages"][0]["role"] == "user"
    assert detail["messages"][1]["role"] == "assistant"

    archived = app_client.post(f"/api/chats/{cid}/archive").json()
    assert archived["archived"] is True
    names = [c["name"] for c in app_client.get("/api/chats").json()["chats"]]
    assert "Weekend plan" not in names
    all_names = [c["name"] for c in app_client.get("/api/chats", params={"include_archived": True}).json()["chats"]]
    assert "Weekend plan" in all_names
    assert app_client.post(f"/api/chats/{cid}/unarchive").json()["archived"] is False


def test_chats_are_isolated(app_client):
    a = app_client.post("/api/chats", json={"name": "A"}).json()
    b = app_client.post("/api/chats", json={"name": "B"}).json()
    app_client.post(f"/api/chats/{a['id']}/messages", json={"message": "Remember that I like oat milk"})
    detail_b = app_client.get(f"/api/chats/{b['id']}").json()
    assert detail_b["messages"] == []
    detail_a = app_client.get(f"/api/chats/{a['id']}").json()
    assert detail_a["messages"][0]["content"] == "Remember that I like oat milk"


def test_missing_chat_404(app_client):
    assert app_client.get("/api/chats/999999").status_code == 404
    r = app_client.post("/api/chats/999999/messages", json={"message": "hi"})
    assert r.status_code == 404


def test_rolling_summary_trigger_and_pruning(client, chat_store, mock):
    chat = chat_store.create_chat("Long")
    for i in range(12):
        chat_store.add_message(chat["id"], "user" if i % 2 == 0 else "assistant",
                               f"turn {i} " + "word " * 40)
    assert chat_store.history_tokens(chat["id"]) > 100
    summary = maybe_summarize(chat_store, chat["id"], client, threshold=100, keep_recent=4)
    assert summary, "summary should have been produced"
    assert len(chat_store.messages(chat["id"])) == 4  # only recent turns kept
    assert chat_store.get(chat["id"])["summary"]
    # one minimal-effort Ember call, own cache key
    assert mock.calls == 1
    assert mock.last["prompt_cache_key"] == "littlemuse-summary-v1"
    assert mock.last["effort"] == "minimal"
    # summary shows up in the prompt-ready history
    hist = chat_store.history(chat["id"])
    assert hist[0]["role"] == "system" and "Earlier in this chat" in hist[0]["content"]


def test_no_summary_under_threshold(client, chat_store, mock):
    chat = chat_store.create_chat("Short")
    chat_store.add_message(chat["id"], "user", "brief question")
    chat_store.add_message(chat["id"], "assistant", "brief answer")
    assert maybe_summarize(chat_store, chat["id"], client, threshold=10**9) is None
    assert mock.calls == 0  # no model call when under threshold


def test_summary_via_api(settings, app_client):
    settings.summary_threshold_tokens = 200
    settings.summary_keep_recent = 4
    chat = app_client.post("/api/chats", json={"name": "Long API"}).json()
    for i in range(12):
        app_client.post(f"/api/chats/{chat['id']}/messages",
                        json={"message": f"turn {i} " + "word " * 40})
    detail = app_client.get(f"/api/chats/{chat['id']}").json()
    assert detail["chat"]["summary"] != ""
    assert len(detail["messages"]) <= 8 + 2  # pruned to recent turns


def test_messages_pagination_store(chat_store):
    chat = chat_store.create_chat("Paged")
    ids = [chat_store.add_message(chat["id"], "user", f"m{i}")["id"] for i in range(5)]
    assert [m["id"] for m in chat_store.messages(chat["id"], limit=3)] == ids[-3:]
    assert [m["id"] for m in chat_store.messages(chat["id"], before=ids[-3], limit=2)] == ids[:2]
    assert chat_store.has_older(chat["id"], before=ids[0]) is False
    assert chat_store.has_older(chat["id"], before=ids[-1]) is True
    assert len(chat_store.messages(chat["id"])) == 5


def test_chat_detail_returns_latest_30_and_has_more(app_client):
    chat = app_client.post("/api/chats", json={"name": "Long paged"}).json()
    for i in range(35):
        app_client.post(f"/api/chats/{chat['id']}/messages", json={"message": f"q{i}"})
    detail = app_client.get(f"/api/chats/{chat['id']}").json()
    assert len(detail["messages"]) == 30
    assert detail["has_more"] is True
    assert detail["messages"][-2]["content"] == "q34"


def test_older_messages_endpoint_paging_and_404(app_client):
    chat = app_client.post("/api/chats", json={"name": "Older"}).json()
    for i in range(40):
        app_client.post(f"/api/chats/{chat['id']}/messages", json={"message": f"t{i}"})
    detail = app_client.get(f"/api/chats/{chat['id']}").json()
    assert len(detail["messages"]) == 30 and detail["has_more"] is True
    first = detail["messages"][0]["id"]
    older = app_client.get(f"/api/chats/{chat['id']}/messages", params={"before": first, "limit": 30})
    assert older.status_code == 200
    om = older.json()["messages"]
    assert om and all(m["id"] < first for m in om)
    assert older.json()["has_more"] is True
    oldest = om[0]["id"]
    tail = app_client.get(f"/api/chats/{chat['id']}/messages", params={"before": oldest, "limit": 30})
    assert tail.json()["messages"] and tail.json()["has_more"] is False
    assert app_client.get("/api/chats/999999/messages").status_code == 404
    assert app_client.get(f"/api/chats/{chat['id']}/messages", params={"limit": 2}).json()["messages"]
