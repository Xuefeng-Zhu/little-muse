"""Shared fixtures. Everything runs against MockEmber: zero real spend."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from littlemuse import gateway
from littlemuse.app import create_app
from littlemuse.approvals import ApprovalStore
from littlemuse.artifacts import ArtifactStore
from littlemuse.chats import ChatStore
from littlemuse.config import Settings
from littlemuse.connectors import FakeBoxFiles, FakePineconeIndex
from littlemuse.ember_client import EmberClient, Ledger, MockEmber
from littlemuse.file_library import FileLibrary
from littlemuse.memory import MemoryStore, ensure_seed
from littlemuse.scheduler import SchedulerStore
from littlemuse.skills import SkillStore
from littlemuse.timeline import TimelineStore


@pytest.fixture(autouse=True)
def _connectors_enabled(monkeypatch):
    """Existing connector tests exercise the adapters; Ember-only mode is
    covered explicitly in test_ember_only.py."""
    monkeypatch.setenv("LITTLEMUSE_EMBER_ONLY", "0")


@pytest.fixture(autouse=True)
def _offline_gateway():
    """No network in tests: seed the Fly gateway cache empty (fresh)."""
    gateway.set_cache({})
    yield
    gateway.set_cache({})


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
def chat_store(settings) -> ChatStore:
    return ChatStore(settings.db_path)


@pytest.fixture
def scheduler_store(settings) -> SchedulerStore:
    return SchedulerStore(settings.db_path)


@pytest.fixture
def approval_store(settings) -> ApprovalStore:
    s = ApprovalStore(settings.db_path)
    s.ensure()
    return s


@pytest.fixture
def timeline_store(settings) -> TimelineStore:
    return TimelineStore(settings.db_path, settings.data_dir, settings.memory_dir)


@pytest.fixture
def skills(settings) -> SkillStore:
    s = SkillStore(settings.skills_dir)
    s.ensure_seed()
    return s


@pytest.fixture
def file_library(settings) -> FileLibrary:
    lib = FileLibrary(settings.db_path)
    lib.ensure()
    return lib


@pytest.fixture
def artifacts(settings) -> ArtifactStore:
    return ArtifactStore(settings.db_path, settings.artifacts_dir)


@pytest.fixture
def fake_pinecone() -> FakePineconeIndex:
    return FakePineconeIndex()


@pytest.fixture
def fake_box() -> FakeBoxFiles:
    return FakeBoxFiles({"handbook.txt": b"Pickup is at 5pm weekdays."})


@pytest.fixture
def app(settings, client, store):
    return create_app(settings=settings, client=client, store=store)


@pytest.fixture
def app_client(settings, client, store):
    app = create_app(settings=settings, client=client, store=store)
    with TestClient(app) as tc:
        yield tc


def future_iso(now: float, delta: float) -> str:
    import datetime

    return datetime.datetime.fromtimestamp(
        now + delta, tz=datetime.timezone.utc
    ).isoformat()


def seed_spend(ledger: Ledger, amount: float, feature: str = "seed",
                bucket: str = "sim") -> None:
    # sim bucket has no sub-cap (defaults to the hard stop), so seeding near
    # the hard stop still lets terse-mode calls through.
    ledger.record(
        feature=feature, bucket=bucket, model="muse-ember-1.0",
        input_tokens=100, cached_tokens=0, output_tokens=0,
        cost_usd=amount, status="ok",
    )
