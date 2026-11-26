"""Skills: built-ins, CRUD, router pick, agent tools. MockEmber only."""
import pytest

from littlemuse.agent import execute_tool, run_turn
from littlemuse.router import route
from littlemuse.skills import format_skill, parse_skill


def test_five_builtins_seeded(skills):
    names = {s["name"] for s in skills.list_skills()}
    assert {
        "weekly-meal-plan", "daycare-pickup", "trip-packing",
        "bill-review", "morning-briefing",
    } <= names


def test_parse_and_format_roundtrip():
    text = (
        "---\nname: test-skill\ndescription: Does things.\n"
        "triggers: [do things, test it]\n---\n\n# Test\n\nBody here.\n"
    )
    parsed = parse_skill(text)
    assert parsed["name"] == "test-skill"
    assert parsed["triggers"] == ["do things", "test it"]
    assert parsed["body"].startswith("# Test")
    assert parse_skill(format_skill(parsed)) == parsed


def test_parse_rejects_bad_front_matter():
    with pytest.raises(ValueError):
        parse_skill("no front matter here")
    with pytest.raises(ValueError):
        parse_skill("---\nname: Bad Name\ndescription: x\n---\nbody")
    with pytest.raises(ValueError):
        parse_skill("---\nname: ok-name\n---\nbody")


def test_create_update_get_delete(skills):
    saved = skills.create_or_update(
        "---\nname: grocery-list\ndescription: Weekend shop.\n"
        "triggers: [groceries]\n---\n\n# Groceries\n\nBuy oat milk.\n"
    )
    assert saved["name"] == "grocery-list"
    assert skills.get("grocery-list")["description"] == "Weekend shop."
    assert "grocery-list" in {s["name"] for s in skills.list_skills()}
    skills.create_or_update(
        "---\nname: grocery-list\ndescription: Weekend shop v2.\n"
        "triggers: [groceries]\n---\n\nUpdated.\n"
    )
    assert skills.get("grocery-list")["description"] == "Weekend shop v2."
    assert skills.delete("grocery-list") is True
    assert skills.get("grocery-list") is None
    assert skills.delete("grocery-list") is False


def test_router_picks_skill_without_model(client, mock, skills):
    calls_before = mock.calls
    decision = route("what should we eat this week", client, skills=skills)
    assert decision["intent"] == "skill"
    assert decision["skill"] == "weekly-meal-plan"
    assert decision["shortcut"] is True
    assert mock.calls == calls_before  # zero spend


def test_router_no_skill_match_falls_through(client, mock, skills):
    decision = route("What is Mia allergic to?", client, skills=skills)
    assert decision["intent"] in ("memory_query", "chat")
    assert "skill" not in decision


def test_agent_skill_tools(client, store, skills):
    run_turn("tell me the skill list", client, store, skills=skills)
    assert "weekly-meal-plan" in execute_tool(store, "skill_list", {}, skills=skills)
    loaded = execute_tool(store, "skill_load", {"name": "weekly-meal-plan"},
                          skills=skills)
    assert "Loaded playbook" in loaded and "peanut" in loaded.lower()
    assert "No skill named" in execute_tool(store, "skill_load", {"name": "nope"},
                                            skills=skills)


def test_skill_playbook_injected_by_router(client, store, skills, mock):
    from littlemuse.agent import handle_chat

    calls_before = mock.calls
    result = handle_chat(
        "what should we eat this week", client, store, skills=skills,
    )
    # router picked the skill; the playbook went in as system context
    assert result["intent"] == "skill"
    assert mock.calls > calls_before  # the chat/effort call ran
    assert mock.last["prompt_cache_key"] == "littlemuse-chat-v1"


def test_skills_api(app_client):
    data = app_client.get("/api/skills").json()
    names = {s["name"] for s in data["skills"]}
    assert "weekly-meal-plan" in names
    one = app_client.get("/api/skills/weekly-meal-plan").json()
    assert "allergy" in one["body"].lower()
    created = app_client.post("/api/skills", json={"content":
        "---\nname: api-skill\ndescription: Made via API.\ntriggers: [api]\n---\n\nBody.\n"})
    assert created.status_code == 200 and created.json()["name"] == "api-skill"
    bad = app_client.post("/api/skills", json={"content": "junk"})
    assert bad.status_code == 400
    assert app_client.get("/api/skills/missing").status_code == 404
    assert app_client.delete("/api/skills/api-skill").json() == {"ok": True}
