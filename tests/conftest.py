"""Shared fixtures. Everything runs against MockEmber: zero real spend."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from littlemuse.app import create_app
from littlemuse.config import Settings
from littlemuse.ember_client import EmberClient, Ledger, MockEmber
from littlemuse.memory import MemoryStore, ensure_seed


@pytest.fixture
def settings(tmp_path) -> Settings:
    return Settings(
        data_dir=tmp_path / "data",
        db_path=tmp_path / "data" / "test.db",
        memory_dir=tmp_path / "data" / "memory",
        provider="mock",
        # Generous daily cap so seeded hard-stop scenarios are not blocked;
        # test_daily_cap overrides it to prove the cap itself.
        daily_cap=100.0,
        bucket_caps={"dev": 2.0, "demo": 5.0, "sim": None},
    )


@pytest.fixture
def ledger(settings) -> Ledger:
    return Ledger(settings.db_path)


@pytest.fixture
def mock():
    return MockEmber()


@pytest.fixture
def client(settings, ledger, mock) -> EmberClient:
    return EmberClient(settings, ledger=ledger, provider=mock)


@pytest.fixture
def store(settings) -> MemoryStore:
    s = MemoryStore(settings.memory_dir)
    ensure_seed(s)
    return s


@pytest.fixture
def app_client(settings, client, store):
    app = create_app(settings=settings, client=client, store=store)
    with TestClient(app) as tc:
        yield tc


def seed_spend(ledger: Ledger, amount: float, feature: str = "seed",
                bucket: str = "sim") -> None:
    # sim bucket has no sub-cap (defaults to the hard stop), so seeding near
    # the hard stop still lets terse-mode calls through.
    ledger.record(
        feature=feature, bucket=bucket, model="muse-ember-1.0",
        input_tokens=100, cached_tokens=0, output_tokens=0,
        cost_usd=amount, status="ok",
    )
