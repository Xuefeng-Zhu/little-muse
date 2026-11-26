"""Optional live smoke test: ONE tiny real call to muse-ember-1.0 at effort minimal.

Costs well under $0.0001. Usage: set META_API_KEY and run
    .venv/bin/python scripts/smoke_live.py
Prints usage + cost. Never prints the API key. Run at most twice.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from littlemuse.config import get_settings
from littlemuse.ember_client import STABLE_PREFIX, EmberClient


def main() -> int:
    if not os.environ.get("META_API_KEY"):
        print("No META_API_KEY set. This script makes one real call and needs a key.")
        return 2
    settings = get_settings()
    settings.provider = "real"
    client = EmberClient(settings)
    res = client.chat(
        "smoke",
        [
            {"role": "system", "content": STABLE_PREFIX},
            {"role": "user", "content": "Reply with exactly: OK"},
        ],
        effort="minimal",
        max_output_tokens=16,
    )
    u = res.usage
    print(f"text: {res.text!r}")
    print(
        f"usage: in={u['input_tokens']} cached={u['cached_tokens']} "
        f"out={u['output_tokens']} reasoning={u['reasoning_tokens']} tier={u['tier']}"
    )
    print(f"cost: ${res.cost_usd:.6f} (cache {res.cache_hit_pct:.0f}%)")
    print(f"latency: {res.latency_ms:.0f}ms, mode: {res.mode}, effort: {res.effort}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
