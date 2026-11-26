"""Router: zero-cost shortcuts skip the model; model path is one minimal call."""
from littlemuse.router import route


def test_shortcut_greeting_no_model(client, mock, ledger):
    decision = route("hi there!", client)
    assert decision["intent"] == "smalltalk"
    assert decision["shortcut"] is True
    assert mock.calls == 0
    assert ledger.spent_total() == 0


def test_shortcut_remember_no_model(client, mock):
    decision = route("Remember that Mia loves bananas", client)
    assert decision == {
        "intent": "remember",
        "needs_tools": True,
        "effort": "minimal",
        "shortcut": True,
    }
    assert mock.calls == 0


def test_model_route_chat(client, mock):
    decision = route("What is on this week?", client)
    assert decision["shortcut"] is False
    assert decision["intent"] == "chat"
    assert decision["effort"] in ("minimal", "low", "medium")
    assert mock.calls == 1
    assert mock.last["effort"] == "minimal"
    assert mock.last["json_schema"] is not None


def test_model_route_remember(client, mock):
    decision = route("Please remind me about the cake", client)
    assert decision["needs_tools"] is True


def test_bad_json_falls_back(client, mock):
    mock.garbage = True
    decision = route("What is on this week?", client)
    assert set(decision) == {"intent", "needs_tools", "effort", "shortcut"}
    assert decision["intent"] == "chat"
