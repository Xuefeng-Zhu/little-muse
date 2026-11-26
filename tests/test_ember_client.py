"""Tests for pricing, caps, modes, ledger math, and the 150K refusal."""
from __future__ import annotations

import pytest

from conftest import seed_spend
from littlemuse.ember_client import (
    BudgetRefused,
    CACHE_RETENTION,
    MAX_INPUT_TOKENS,
    TooLargeInput,
    price,
)

MESSAGES = [{"role": "user", "content": "Hello household"}]


def test_price_math_standard_tier():
    # Within the <=200K tier: 100K tokens of each class scales to the 1M rate
    assert price(100_000, 0, 0)[0] == pytest.approx(0.01)  # $0.10 per 1M input
    assert price(100_000, 100_000, 0)[0] == pytest.approx(0.0004)  # $0.004 cached
    cost, tier = price(100_000, 0, 100_000)
    assert tier == "standard"
    assert cost == pytest.approx(0.01 + 0.05)  # input $0.10/M + output $0.50/M
    # exact combo: 6000 in (4000 cached), 800 out
    combo, tier = price(6000, 4000, 800)
    assert combo == pytest.approx((4000 * 0.004 + 2000 * 0.10 + 800 * 0.50) / 1e6)


def test_price_large_tier_whole_request():
    # >200K input reprices the WHOLE request at the large tier
    cost, tier = price(200_001, 0, 0)
    assert tier == "large"
    assert cost == pytest.approx(200_001 * 0.30 / 1e6)
    # 200K exactly stays standard
    assert price(200_000, 0, 0)[1] == "standard"


def test_effort_validation_never_max(client):
    with pytest.raises(ValueError):
        client.chat("chat", MESSAGES, effort="max")
    assert client.provider.calls == 0


def test_call_sets_cache_and_effort_params(client, mock):
    client.chat("chat", [
        {"role": "system", "content": "prefix"},
        {"role": "user", "content": "hi"},
    ], effort="low", max_output_tokens=256)
    assert mock.last["prompt_cache_key"] == "littlemuse-chat-v1"
    assert mock.last["prompt_cache_retention"] == CACHE_RETENTION
    assert mock.last["effort"] == "low"
    assert mock.last["max_output_tokens"] == 256
    assert mock.last["model"] == "muse-ember-1.0"


def test_cap_refusal_hard_stop(settings, ledger, mock):
    from littlemuse.ember_client import EmberClient
    settings.hard_stop = 0.001
    c = EmberClient(settings, ledger=ledger, provider=mock)
    seed_spend(ledger, 0.0008)  # just under the stop; estimate (~$0.0005) crosses
    with pytest.raises(BudgetRefused) as exc:
        c.chat("chat", MESSAGES, max_output_tokens=1024)
    assert exc.value.reason == "hard_stop"
    assert ledger.spent_total() == pytest.approx(0.0008)
    rows = ledger.recent(10)
    assert len(rows) == 2 and rows[0]["status"] == "refused"  # seed + refusal


def test_cap_refusal_abs_cap(settings, ledger, mock):
    from littlemuse.ember_client import EmberClient
    settings.abs_cap = 0.0001
    c = EmberClient(settings, ledger=ledger, provider=mock)
    with pytest.raises(BudgetRefused):
        c.chat("chat", MESSAGES, max_output_tokens=1024)


def test_per_turn_cap(client, settings):
    settings.per_turn_cap = 0.0001  # smaller than any single estimate
    with client.turn_scope():
        with pytest.raises(BudgetRefused) as exc:
            client.chat("chat", MESSAGES, max_output_tokens=1024)
    assert "per-turn" in exc.value.friendly
    assert client.provider.calls == 0


def test_daily_cap(settings, ledger, mock):
    from littlemuse.ember_client import EmberClient
    settings.daily_cap = 0.0001
    c = EmberClient(settings, ledger=ledger, provider=mock)
    with pytest.raises(BudgetRefused) as exc:
        c.chat("chat", MESSAGES, max_output_tokens=1024)
    assert exc.value.reason == "daily_cap"


def test_bucket_cap(settings, ledger, mock):
    from littlemuse.ember_client import EmberClient
    settings.bucket_caps = {"dev": 0.0001, "demo": 5.0, "sim": None}
    c = EmberClient(settings, ledger=ledger, provider=mock)
    with pytest.raises(BudgetRefused) as exc:
        c.chat("chat", MESSAGES, bucket="dev")
    assert exc.value.reason == "bucket_cap"
    c.chat("chat", MESSAGES, bucket="demo")  # demo bucket still open


def test_terse_mode(client, ledger, mock):
    seed_spend(ledger, 6.5)  # 81% of the $8 hard stop
    assert client.mode() == "terse"
    result = client.chat("chat", MESSAGES, effort="low", max_output_tokens=1024)
    assert result.mode == "terse"
    assert result.effort == "minimal"
    assert result.max_output_tokens <= 512
    assert mock.last["effort"] == "minimal"


def test_readonly_mode_refuses(client, ledger):
    seed_spend(ledger, 8.05)
    assert client.mode() == "readonly"
    with pytest.raises(BudgetRefused) as exc:
        client.chat("chat", MESSAGES)
    assert "read-only" in exc.value.friendly
    assert client.provider.calls == 0


def test_150k_refusal(client):
    big = "word " * 200_000  # ~1M chars -> ~250K estimated tokens
    with pytest.raises(TooLargeInput):
        client.chat("chat", [{"role": "user", "content": big}], max_output_tokens=64)
    assert client.provider.calls == 0
    assert client.ledger.spent_total() == 0


def test_ledger_math(client, ledger):
    r1 = client.chat("chat", MESSAGES, max_output_tokens=300)
    r2 = client.chat("router", [{"role": "user", "content": "classify: hi"}], max_output_tokens=128)
    r3 = client.chat("chat", MESSAGES, max_output_tokens=500)
    rows = [r for r in ledger.recent(10) if r["status"] == "ok"]
    assert len(rows) == 3
    assert ledger.spent_total() == pytest.approx(r1.cost_usd + r2.cost_usd + r3.cost_usd)
    for res in (r1, r2, r3):
        expected, _ = price(
            res.usage["input_tokens"], res.usage["cached_tokens"], res.usage["output_tokens"]
        )
        assert res.cost_usd == pytest.approx(expected)
        assert 50 <= res.cache_hit_pct <= 86  # mock cache behavior
    totals = ledger.totals()
    assert totals["calls"] == 3
    assert totals["input_tokens"] == sum(r.usage["input_tokens"] for r in (r1, r2, r3))


def test_max_input_constant():
    assert MAX_INPUT_TOKENS == 150_000
