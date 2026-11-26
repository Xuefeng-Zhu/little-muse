"""Runtime configuration for Little Muse.

Everything is read fresh from the environment on each call (no module-level
caching) so tests and demo resets can reconfigure without monkey-patching
imports. Defaults encode the product budget rule:

- global hard cap (absolute ceiling):        $10
- configurable hard stop (budget guard):     $8   (terse at 80%, read-only at 100%)
- per-turn cap:                              $0.01
- per-day soft cap:                          $1.00
- buckets: dev $2, demo $5, sim = hard stop
- provider: mock unless LITTLEMUSE_PROVIDER is set or a META_API_KEY exists
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from .ember_client_constants import BASE_URL, MODEL


@dataclass
class Settings:
    data_dir: Path = Path("data")
    db_path: Path = Path("data/littlemuse.db")
    memory_dir: Path = Path("data/memory")
    provider: str = "mock"  # "real" | "mock"
    base_url: str = BASE_URL
    model: str = MODEL
    abs_cap: float = 10.0
    hard_stop: float = 8.0
    per_turn_cap: float = 0.01
    daily_cap: float = 1.0
    bucket_caps: dict = field(
        default_factory=lambda: {"dev": 2.0, "demo": 5.0, "sim": None}
    )
    default_bucket: str = "dev"

    @classmethod
    def from_env(cls, env=None) -> "Settings":
        env = os.environ if env is None else env

        def f(name, default):
            val = env.get(name)
            return default if val in (None, "") else float(val)

        def s(name, default):
            val = env.get(name)
            return default if val in (None, "") else val

        data_dir = Path(s("LITTLEMUSE_DATA_DIR", "data"))
        provider = s("LITTLEMUSE_PROVIDER", "")
        if not provider:
            provider = "real" if env.get("META_API_KEY") else "mock"
        bucket_caps = {
            "dev": f("LITTLEMUSE_BUCKET_DEV_CAP", 2.0),
            "demo": f("LITTLEMUSE_BUCKET_DEMO_CAP", 5.0),
            "sim": f("LITTLEMUSE_BUCKET_SIM_CAP", 0.0) or None,
        }
        return cls(
            data_dir=data_dir,
            db_path=Path(s("LITTLEMUSE_DB", str(data_dir / "littlemuse.db"))),
            memory_dir=Path(s("LITTLEMUSE_MEMORY_DIR", str(data_dir / "memory"))),
            provider=provider,
            base_url=s("LITTLEMUSE_BASE_URL", BASE_URL),
            model=s("LITTLEMUSE_MODEL", MODEL),
            abs_cap=f("LITTLEMUSE_ABS_CAP", 10.0),
            hard_stop=f("LITTLEMUSE_HARD_STOP", 8.0),
            per_turn_cap=f("LITTLEMUSE_PER_TURN_CAP", 0.01),
            daily_cap=f("LITTLEMUSE_DAILY_CAP", 1.0),
            bucket_caps=bucket_caps,
            default_bucket=s("LITTLEMUSE_BUCKET", "dev"),
        )


def get_settings(env=None) -> Settings:
    return Settings.from_env(env)
