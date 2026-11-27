"""reset_demo restores the fictional Lin demo data in a temp dir only."""
from __future__ import annotations

from littlemuse.chats import ChatStore
from littlemuse.ember_client import Ledger
from littlemuse.memory import MemoryStore, ensure_seed
from littlemuse.reset_demo import main, reset_demo


def _seeded(tmp_path):
    data_dir = tmp_path / "data"
    db_path = data_dir / "test.db"
    settings_db = db_path
    ledger = Ledger(settings_db)
    ledger.ensure()
    ledger.record(feature="seed", bucket="sim", model="muse-ember-1.0",
                  input_tokens=10, cached_tokens=0, output_tokens=5,
                  cost_usd=0.5, status="ok")
    chats = ChatStore(settings_db)
    chats.ensure()
    chats.ensure_main()
    main = chats.ensure_main()
    chats.add_message(main["id"], "user", "smoke test hello")
    store = MemoryStore(data_dir / "memory")
    ensure_seed(store)
    return data_dir, db_path, ledger, chats


def test_reset_demo_clears_smoke_and_restores_seed(tmp_path):
    data_dir, db_path, ledger, chats = _seeded(tmp_path)
    result = reset_demo(data_dir=data_dir, db_path=db_path)
    assert result["cleared"]["calls"] == 1
    assert result["cleared"]["messages"] == 1
    # Ledger empty again (fresh-ledger spend only).
    assert ledger.spent_total() == 0
    # Chats recreated with just the main chat.
    remaining = chats.list_chats()
    assert [c["is_main"] for c in remaining] == [True]
    # Memory seed still present.
    store = MemoryStore(data_dir / "memory")
    assert "USER.md" in store.list_files()


def test_reset_demo_inbox_seed_restored(tmp_path):
    from littlemuse.approvals import ApprovalStore
    data_dir, db_path, _ledger, _chats = _seeded(tmp_path)
    approvals = ApprovalStore(db_path)
    approvals.ensure()
    assert len(approvals.list_emails()) == 6  # seeded Lin mailbox
    reset_demo(data_dir=data_dir, db_path=db_path)
    assert len(approvals.list_emails()) == 6


def test_reset_demo_cli_never_touches_default_dir(monkeypatch, capsys):
    monkeypatch.delenv("LITTLEMUSE_DATA_DIR", raising=False)
    monkeypatch.delenv("LITTLEMUSE_DB", raising=False)
    # No explicit dir and no --force: refuses with exit code 2.
    assert main([]) == 2
    err = capsys.readouterr().err
    assert "refusing" in err


def test_reset_demo_cli_tmpdir(tmp_path):
    data_dir, db_path, ledger, _chats = _seeded(tmp_path)
    assert main(["--data-dir", str(data_dir), "--db", str(db_path)]) == 0
    assert ledger.spent_total() == 0
