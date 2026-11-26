"""Agent loop: remember + recall end to end, and the 6 tool-step limit."""
import pytest

from conftest import seed_spend
from littlemuse.agent import run_turn
from littlemuse.ember_client import BudgetRefused


def test_remember_then_recall(client, store):
    first = run_turn("Remember that I like oat milk", client, store)
    assert first["steps"] == 1
    assert first["tools_used"] == ["remember_fact"]
    assert "oat milk" in store.read("USER.md")
    assert "oat milk" in first["content"].lower()

    second = run_turn("What do I like?", client, store)
    assert "memory_search" in second["tools_used"]
    assert "oat milk" in second["content"].lower()
    # router + two agent calls; everything through the ledger
    assert client.ledger.spent_total() > first["cost_usd"]


def test_tool_step_limit(client, mock, store):
    mock.force_tool_loop = True
    result = run_turn("Do a very long household task for me today", client, store)
    assert result["steps"] == 6
    assert result["tools_used"] == ["memory_search"] * 6
    assert "tool-step limit" in result["content"]
    # 6 tool calls + 1 final model turn that hit the limit
    assert mock.calls == 7


def test_per_turn_cap_propagates(client, settings, store):
    settings.per_turn_cap = 0.0001
    with pytest.raises(BudgetRefused):
        run_turn("Remember that I like oat milk", client, store)
    assert client.provider.calls == 0


def test_readonly_turn_refused(client, ledger, store):
    seed_spend(ledger, 8.05)
    with pytest.raises(BudgetRefused):
        run_turn("What is Mia allergic to?", client, store)
