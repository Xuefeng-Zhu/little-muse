"""Runtime configuration for Little Muse.

Everything is read fresh from the environment on each call (no module-level
caching) so tests and demo resets can reconfigure without monkey-patching
imports. Defaults encode the product budget rule:

- global hard cap (absolute ceiling):        $10
- configurable hard stop (budget guard):     $8   (terse at 80%, read-only at 100%)
- per-turn cap:                              $0.01
- per-day soft cap:                          $1.00
- buckets: dev $2, demo $5, sim = hard stop
- provider: "auto" (new default) unless LITTLEMUSE_PROVIDER is set; "auto"
  resolves at runtime (Fly gateway Meta connector if discovered, else a real
  META_API_KEY, else mock). Explicit: gateway | real | mock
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
    skills_dir: Path = Path("data/skills")
    files_dir: Path = Path("data/files")
    artifacts_dir: Path = Path("data/artifacts")
    provider: str = "auto"  # "auto" | "gateway" | "real" | "mock"
    base_url: str = BASE_URL
    model: str = MODEL
    abs_cap: float = 10.0
    hard_stop: float = 8.0
    per_turn_cap: float = 0.01
    daily_cap: float = 1.0
    bucket_caps: dict = field(
        default_factory=lambda: {
            "dev": 2.0, "demo": 5.0, "sim": None, "automation": 1.0,
        }
    )
    default_bucket: str = "dev"
    # M2: rolling-summary + scheduler + undo knobs (env-overridable).
    summary_threshold_tokens: int = 8000
    summary_keep_recent: int = 10
    undo_window_seconds: float = 3600.0
    automation_per_run_cap: float = 0.005
    scheduler_interval_seconds: float = 15.0
    # M4: Feed web search (opt-in, own sub-budget) + briefing/consolidation.
    web_search: bool = False
    feed_search_budget: float = 0.25
    feed_search_max_per_day: int = 4
    feed_search_price_per_1000: float = 2.50
    briefing_bucket: str = "demo"
    consolidation_time_of_day: str = "23:00"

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
        provider = (s("LITTLEMUSE_PROVIDER", "") or "auto").strip().lower()
        bucket_caps = {
            "dev": f("LITTLEMUSE_BUCKET_DEV_CAP", 2.0),
            "demo": f("LITTLEMUSE_BUCKET_DEMO_CAP", 5.0),
            "sim": f("LITTLEMUSE_BUCKET_SIM_CAP", 0.0) or None,
            "automation": f("LITTLEMUSE_BUCKET_AUTOMATION_CAP", 1.0),
        }

        def i(name, default):
            val = env.get(name)
            return default if val in (None, "") else int(val)

        def b(name, default):
            val = env.get(name)
            if val in (None, ""):
                return default
            return str(val).lower() in ("1", "true", "yes", "on")

        return cls(
            data_dir=data_dir,
            db_path=Path(s("LITTLEMUSE_DB", str(data_dir / "littlemuse.db"))),
            memory_dir=Path(s("LITTLEMUSE_MEMORY_DIR", str(data_dir / "memory"))),
            skills_dir=Path(s("LITTLEMUSE_SKILLS_DIR", str(data_dir / "skills"))),
            files_dir=Path(s("LITTLEMUSE_FILES_DIR", str(data_dir / "files"))),
            artifacts_dir=Path(s("LITTLEMUSE_ARTIFACTS_DIR", str(data_dir / "artifacts"))),
            provider=provider,
            base_url=s("LITTLEMUSE_BASE_URL", BASE_URL),
            model=s("LITTLEMUSE_MODEL", MODEL),
            abs_cap=f("LITTLEMUSE_ABS_CAP", 10.0),
            hard_stop=f("LITTLEMUSE_HARD_STOP", 8.0),
            per_turn_cap=f("LITTLEMUSE_PER_TURN_CAP", 0.01),
            daily_cap=f("LITTLEMUSE_DAILY_CAP", 1.0),
            bucket_caps=bucket_caps,
            default_bucket=s("LITTLEMUSE_BUCKET", "dev"),
            summary_threshold_tokens=i("LITTLEMUSE_SUMMARY_THRESHOLD_TOKENS", 8000),
            summary_keep_recent=i("LITTLEMUSE_SUMMARY_KEEP_RECENT", 10),
            undo_window_seconds=f("LITTLEMUSE_UNDO_WINDOW_SECONDS", 3600.0),
            automation_per_run_cap=f("LITTLEMUSE_AUTOMATION_PER_RUN_CAP", 0.005),
            scheduler_interval_seconds=f("LITTLEMUSE_SCHEDULER_INTERVAL_SECONDS", 15.0),
            web_search=b("LITTLEMUSE_WEB_SEARCH", False),
            feed_search_budget=f("LITTLEMUSE_FEED_SEARCH_BUDGET", 0.25),
            feed_search_max_per_day=i("LITTLEMUSE_FEED_SEARCH_MAX_PER_DAY", 4),
            feed_search_price_per_1000=f("LITTLEMUSE_FEED_SEARCH_PRICE_PER_1000", 2.50),
            briefing_bucket=s("LITTLEMUSE_BRIEFING_BUCKET", "demo"),
            consolidation_time_of_day=s("LITTLEMUSE_CONSOLIDATION_TIME", "23:00"),
        )


def get_settings(env=None) -> Settings:
    return Settings.from_env(env)
