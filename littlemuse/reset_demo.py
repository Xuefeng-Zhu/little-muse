"""Restore the fictional Lin demo data (data hygiene).

Clears smoke-test residue — chats, timeline events, ledger rows — and
re-seeds the fictional demo stores (memory, goals, ideas, demo inbox) so
the deployed demo looks clean.

    python -m littlemuse.reset_demo [--data-dir DIR] [--db PATH]

Safety: the reset is refused unless the target db is explicitly pointed
at via --db/--data-dir (or LITTLEMUSE_DB / LITTLEMUSE_DATA_DIR) or
--force is passed. Never run it against a real deployment's default data
dir without --force. Tests use a temp dir.
"""
from __future__ import annotations

import argparse
import sqlite3
import sys
from pathlib import Path

from .approvals import ApprovalStore
from .chats import ChatStore
from .config import get_settings
from .ember_client import Ledger
from .goals import GoalsStore
from .ideas import IdeasStore
from .memory import MemoryStore, ensure_seed


def _table_exists(con, name: str) -> bool:
    return con.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)
    ).fetchone() is not None


def clear_smoke_residue(db_path) -> dict:
    """Delete chats/messages, timeline/events checkpoints, ledger rows."""
    counts = {"chats": 0, "messages": 0, "timeline_events": 0,
              "checkpoints": 0, "calls": 0}
    db_path = Path(db_path)
    if not db_path.is_file():
        return counts
    con = sqlite3.connect(str(db_path))
    try:
        for table in ("messages", "timeline_events", "checkpoints", "calls"):
            if _table_exists(con, table):
                counts[table] = con.execute(
                    f"DELETE FROM {table}").rowcount or 0
        # messages first: chats references messages by chat_id.
        if _table_exists(con, "chats"):
            counts["chats"] = con.execute("DELETE FROM chats").rowcount or 0
        # approvals: wipe decided/pending smoke approvals, keep the inbox.
        if _table_exists(con, "approvals"):
            con.execute("DELETE FROM approvals")
        if _table_exists(con, "outbox"):
            con.execute("DELETE FROM outbox")
        con.commit()
    finally:
        con.close()
    return counts


def reset_demo(data_dir=None, db_path=None) -> dict:
    """Clear smoke residue and restore fictional Lin demo data."""
    settings = get_settings()
    data_dir = Path(data_dir) if data_dir else settings.data_dir
    if db_path is not None:
        db_path = Path(db_path)
    elif data_dir != settings.data_dir:
        db_path = Path(data_dir) / "littlemuse.db"
    else:
        db_path = settings.db_path
    memory_dir = data_dir / "memory"

    cleared = clear_smoke_residue(db_path)

    # Restore fictional demo seeds (idempotent, heal-only).
    memory = MemoryStore(memory_dir)
    ensure_seed(memory)
    # Goals/ideas/inbox seed only when their tables are empty.
    goals = GoalsStore(db_path)
    goals.ensure()
    ideas = IdeasStore(db_path)
    ideas.ensure()
    approvals = ApprovalStore(db_path)
    approvals.ensure()
    # Ledger/chat stores must exist and carry seed data kinds only.
    ledger = Ledger(db_path)
    ledger.ensure()
    chats = ChatStore(db_path)
    chats.ensure()
    chats.ensure_main()

    return {"cleared": cleared, "data_dir": str(data_dir),
            "db_path": str(db_path)}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description="Restore the fictional Lin demo data")
    parser.add_argument("--data-dir", default=None)
    parser.add_argument("--db", default=None)
    parser.add_argument("--force", action="store_true",
                        help="Allow resetting the default data dir")
    args = parser.parse_args(argv)

    import os
    settings = get_settings()
    explicit = (
        args.data_dir or args.db
        or os.environ.get("LITTLEMUSE_DATA_DIR")
        or os.environ.get("LITTLEMUSE_DB")
    )
    if not explicit and not args.force:
        print("reset_demo: refusing to touch the default data dir. "
              "Pass --data-dir/--db (temp dir) or --force.",
              file=sys.stderr)
        return 2
    result = reset_demo(data_dir=args.data_dir, db_path=args.db)
    print(f"reset_demo: cleared {result['cleared']}; "
          f"Lin demo data restored at {result['db_path']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
