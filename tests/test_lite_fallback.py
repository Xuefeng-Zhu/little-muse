"""Lite-path announcement bug (live QA): the tool-less chat prompt told the
model to call tools it never received, so the model replied
"Checking Mia's profile to confirm her allergy." and the turn ended.

All tests use fakes only (no live calls): ScriptedProvider reproduces the
announcement reply, and AnnouncementProvider delegates the full path to
MockEmber's scripted memory_search.
"""
from littlemuse.agent import (
    _base_messages, handle_chat, is_announcement, is_household_query,
)
from littlemuse.ember_client import EmberClient, MockEmber, ProviderResult

ANNOUNCEMENT = "Checking Mia's profile to confirm her allergy."
USAGE_354 = {
    "input_tokens": 354, "cached_tokens": 0,
    "output_tokens": 12, "reasoning_tokens": 0,
}


class AnnouncementProvider:
    """Fake Ember: tool-less calls return the live-QA announcement;
    tool calls delegate to MockEmber (memory_search, then a real answer)."""

    def __init__(self):
        self.inner = MockEmber()
        self.calls = 0
        self.history = []

    def create(self, *, model, messages, effort, max_output_tokens,
               tools=None, prompt_cache_key=None, prompt_cache_retention=None,
               json_schema=None):
        self.calls += 1
        self.history.append({"tools": tools, "messages": messages})
        if not tools:
            return ProviderResult(
                text=ANNOUNCEMENT, tool_calls=[], usage=dict(USAGE_354))
        return self.inner.create(
            model=model, messages=messages, effort=effort,
            max_output_tokens=max_output_tokens, tools=tools,
            prompt_cache_key=prompt_cache_key,
            prompt_cache_retention=prompt_cache_retention,
            json_schema=json_schema)


class ScriptedProvider:
    """Fake Ember: tool-less -> lite_text; with tools -> full_text."""

    def __init__(self, lite_text, full_text):
        self.lite_text = lite_text
        self.full_text = full_text
        self.calls = 0
        self.history = []

    def create(self, *, model, messages, effort, max_output_tokens,
               tools=None, prompt_cache_key=None, prompt_cache_retention=None,
               json_schema=None):
        self.calls += 1
        self.history.append({"tools": tools, "messages": messages})
        if tools:
            return ProviderResult(
                text=self.full_text, tool_calls=[],
                usage=dict(USAGE_354))
        return ProviderResult(
            text=self.lite_text, tool_calls=[],
            usage=dict(USAGE_354))


CHAT = {"intent": "chat", "needs_tools": False, "effort": "low"}


def _client(settings, ledger, provider):
    return EmberClient(settings, ledger=ledger, provider=provider)


# -- 1. Household questions go through the full path with tools ---------------

def test_mia_allergy_question_forces_full_despite_bad_router(
        settings, ledger, store):
    """Router said chat/no-tools; handle_chat must still use memory_search."""
    prov = AnnouncementProvider()
    result = handle_chat("What is Mia allergic to?", _client(settings, ledger, prov),
                         store, decision=dict(CHAT))
    assert result["content"] != ANNOUNCEMENT
    assert "peanut" in result["content"].lower()
    assert "memory_search" in result["tools_used"]
    # The announcement was never even produced: the first model call had tools.
    assert prov.calls >= 1
    assert prov.history[0]["tools"]  # truthy: TOOLS passed
    assert result["steps"] == 1


def test_household_signals_trigger_full_path(settings, ledger, store):
    assert is_household_query("What is Mia allergic to?", store, dict(CHAT))
    assert is_household_query(
        "Remind me to pack Mia lunch tomorrow at 7am", store, dict(CHAT))
    assert is_household_query("Where is daycare pickup?", store, dict(CHAT))
    assert is_household_query(
        "Explain quantum tunneling in simple terms", store, dict(CHAT)) is False
    assert is_household_query("What is the weather like?", store, dict(CHAT)) is False
    assert is_household_query("Tell me a joke", store, dict(CHAT)) is False


# -- 2. Lite prompt: explicit no-tools instruction ----------------------------

def test_lite_prompt_forbids_tools_and_lookup_announcements(
        settings, ledger, store):
    prov = ScriptedProvider(
        lite_text="Paris is the capital of France.",
        full_text="unused")
    result = handle_chat(
        "Explain quantum tunneling in simple terms",
        _client(settings, ledger, prov), store, decision=dict(CHAT))
    assert result["content"] == "Paris is the capital of France."
    assert result["tools_used"] == []
    assert result["retried"] is False
    assert prov.calls == 1
    call = prov.history[0]
    assert not call["tools"]  # lite stays tool-less for generic questions
    system = call["messages"][0]["content"]
    assert "cannot call tools" in system.lower()
    assert "no tool access" in system.lower()
    assert "never say you are checking" in system.lower()
    assert "or saying you" not in system.lower()  # exact phrasing below
    assert "Never" in system and "checking, looking up, or" in system


def test_lite_messages_still_inject_memory_context(store):
    """_base_messages (shared by lite and full) injects BM25 snippets."""
    messages = _base_messages(store, "What is Mia allergic to?", None,
                              no_tools=True)
    context = "\n".join(str(m["content"]) for m in messages)
    assert "Memory context" in context
    assert "peanut" in context.lower()


# -- 3. Safety net: announcement retries once via full path --------------------

def test_announcement_retries_once_through_full_path(settings, ledger, store):
    prov = ScriptedProvider(
        lite_text="Let me look that up for you.",
        full_text="Quantum tunneling is how particles pass through barriers.")
    result = handle_chat(
        "Explain quantum tunneling in simple terms",
        _client(settings, ledger, prov), store, decision=dict(CHAT))
    assert result["content"] == (
        "Quantum tunneling is how particles pass through barriers.")
    assert result["retried"] is True
    assert prov.calls == 2
    assert not prov.history[0]["tools"]   # first attempt: tool-less
    assert prov.history[1]["tools"]       # retry: full path with tools
    # Combined cost/usage covers both calls (354 input each).
    assert result["usage"]["input_tokens"] == 708


def test_live_qa_announcement_never_reaches_user(settings, ledger, store):
    """The exact live-QA reply shape. A non-household query in this class
    slips past the upgrade, so the safety net must catch it."""
    prov = ScriptedProvider(
        lite_text="Looking up my favorites for you.",
        full_text="Here is the answer from the full path.")
    result = handle_chat(
        "Explain quantum tunneling in simple terms",
        _client(settings, ledger, prov), store, decision=dict(CHAT))
    assert result["retried"] is True
    assert "Looking up" not in result["content"]


# -- Heuristic unit coverage -----------------------------------------------------

def test_is_announcement_heuristic():
    assert is_announcement("Checking Mia's profile to confirm her allergy.")
    assert is_announcement("Looking up my favorites for you.")
    assert is_announcement("Let me check that.")
    assert is_announcement("I'll check the calendar.")
    assert is_announcement("One moment, please.")
    assert not is_announcement("Mia is allergic to peanuts.")
    assert not is_announcement("Paris is the capital of France.")
    assert not is_announcement("")           # empty is not an announcement
    assert not is_announcement("Checking. Mia is allergic to peanuts.")
    assert not is_announcement("Let me ask: do you mean tomorrow?")
