#!/usr/bin/env python3
"""30-day Lin-family simulation through the real code paths (M4).

Replays a scripted month — chats, reminders, automations, feed, nightly
consolidation proposals, artifacts, file questions, images — against a
scratch data dir, then prints projected spend per feature, cache hit rate,
and whether the month fits the cap.

  python scripts/simulate.py --days 30 --provider mock --budget 1.00
  python scripts/simulate.py --days 30 --provider real --budget 1.00   # real API spend

Run with provider mock in CI/docs (zero spend). Never run provider real
without intending live spend. The mock's token counts are priced through
the same ledger/rates table as the real provider, so the report is the
projected live cost of the month.
"""
from __future__ import annotations

import argparse
import base64
import json
import sys
import tempfile
from io import BytesIO
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

CHAT_PROMPTS = [
    "What's on this week for Mia?",
    "Anything fun we should cook tonight?",
]


def build_stack(provider: str, root: Path):
    from littlemuse.app import create_app  # noqa: F401  (import check)
    from littlemuse.approvals import ApprovalStore
    from littlemuse.artifacts import ArtifactStore
    from littlemuse.briefing import BriefingStore, get_or_create_briefing, daily_context
    from littlemuse.config import Settings
    from littlemuse.connectors import FakeExaSearch  # noqa: F401
    from littlemuse.consolidation import run_consolidation
    from littlemuse.ember_client import EmberClient, MockEmber, default_provider
    from littlemuse.feed import FeedStore, get_or_generate_feed
    from littlemuse.file_library import FileLibrary
    from littlemuse.goals import GoalsStore
    from littlemuse.ideas import IdeasStore, suggest_ideas
    from littlemuse.memory import MemoryStore, ensure_seed
    from littlemuse.scheduler import SchedulerStore
    from littlemuse.skills import SkillStore
    from littlemuse.agent import handle_chat
    from littlemuse.artifacts import generate_outline
    from littlemuse.images import downscale_data_uri

    data_dir = root / "data"
    settings = Settings(
        data_dir=data_dir,
        db_path=data_dir / "sim.db",
        memory_dir=data_dir / "memory",
        skills_dir=data_dir / "skills",
        files_dir=data_dir / "files",
        artifacts_dir=data_dir / "artifacts",
        provider=provider,
        daily_cap=100.0,
        bucket_caps={"dev": 50.0, "demo": 50.0, "sim": None, "automation": 50.0},
        web_search=False,
    )
    from littlemuse.ember_client import Ledger

    ledger = Ledger(settings.db_path)
    ledger.ensure()
    prov = MockEmber() if provider == "mock" else default_provider(settings)
    client = EmberClient(settings, ledger=ledger, provider=prov)
    memory = MemoryStore(settings.memory_dir)
    ensure_seed(memory)
    scheduler = SchedulerStore(settings.db_path)
    approvals = ApprovalStore(settings.db_path)
    approvals.ensure()
    goals = GoalsStore(settings.db_path)
    goals.ensure()
    ideas = IdeasStore(settings.db_path)
    ideas.ensure()
    feed = FeedStore(settings.db_path)
    feed.ensure()
    briefings = BriefingStore(settings.db_path)
    briefings.ensure()
    skills = SkillStore(settings.skills_dir)
    skills.ensure_seed()
    file_library = FileLibrary(settings.db_path)
    file_library.ensure()
    artifacts = ArtifactStore(settings.db_path, settings.artifacts_dir)
    artifacts.ensure()
    return {
        "settings": settings, "ledger": ledger, "client": client, "memory": memory,
        "scheduler": scheduler, "approvals": approvals, "goals": goals,
        "ideas": ideas, "feed": feed, "briefings": briefings, "skills": skills,
        "file_library": file_library, "artifacts": artifacts, "handle_chat": handle_chat,
        "generate_outline": generate_outline, "run_consolidation": run_consolidation,
        "get_or_generate_feed": get_or_generate_feed,
        "get_or_create_briefing": get_or_create_briefing, "daily_context": daily_context,
        "suggest_ideas": suggest_ideas, "downscale_data_uri": downscale_data_uri,
    }


def tiny_image_data_uri() -> str:
    from PIL import Image

    buf = BytesIO()
    Image.new("RGB", (120, 90), color=(200, 180, 120)).save(buf, format="JPEG")
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def simulate(days: int, provider: str, budget: float) -> dict:
    with tempfile.TemporaryDirectory(prefix="littlemuse-sim-") as td:
        stack = build_stack(provider, Path(td))
        client = stack["client"]
        memory = stack["memory"]
        scheduler = stack["scheduler"]
        # One uploaded file up front for file questions.
        stack["file_library"].add_file(
            "daycare-handbook.txt",
            b"Little Lanterns pickup is 5pm weekdays. Allergy policy: no peanut products.",
        )
        image_uri = tiny_image_data_uri()
        per_day_costs = []
        for day in range(1, days + 1):
            before = stack["ledger"].spent_total()
            sim_day = f"2026-12-{day:02d}" if day <= 31 else f"2027-01-{day-31:02d}"
            # Daily note so consolidation has something to read.
            memory.write(
                f"daily/{sim_day}.md",
                f"# {sim_day} (sim)\n\nAlex asked about Mia's week; reminded about daycare pickup.",
            )
            # 2 chats through the real agent/router path.
            for prompt in CHAT_PROMPTS:
                stack["handle_chat"](
                    prompt, client, memory, scheduler=scheduler,
                    approvals=stack["approvals"], skills=stack["skills"],
                    file_library=stack["file_library"], artifacts=stack["artifacts"],
                    goals=stack["goals"], bucket="sim",
                )
            # 1 reminder + 1 idea accept/dismiss cycle (weekly).
            scheduler.create(
                "reminder", title=f"Sim reminder day {day}",
                body="Pick up the cake", schedule_kind="once",
                run_at=1_800_000_000.0 + day * 3600,
            )
            scheduler.list_items()
            # Daily: one feed digest + one briefing (cached once per day).
            stack["get_or_generate_feed"](
                stack["feed"], day=sim_day, client=client, memory_store=memory,
                scheduler=scheduler, approvals=stack["approvals"],
                emails=stack["approvals"].list_emails()[:2],
            )
            stack["get_or_create_briefing"](
                client, stack["briefings"],
                stack["daily_context"](scheduler, memory),
                day=sim_day, scheduler=scheduler,
            )
            if day % 7 == 0:
                open_titles = [i["title"] for i in stack["ideas"].list_ideas(status="open")]
                for idea in stack["suggest_ideas"](memory, scheduler, stack["approvals"], open_titles):
                    stack["ideas"].create_idea(idea["title"], idea["body"], idea["kind"], idea["payload"])
                # Weekly: consolidation proposals + artifact + file question + image + check-in.
                stack["run_consolidation"](client, memory, stack["approvals"], day_iso=sim_day)
                outline = stack["generate_outline"](
                    client, "Sunday grocery list", bucket="sim"
                )
                stack["artifacts"].create("Sunday grocery list", "pdf", outline)
                stack["file_library"].search("pickup time", top_k=3)
                resized = stack["downscale_data_uri"](image_uri)
                stack["handle_chat"](
                    "Describe this kitchen photo?", client, memory,
                    scheduler=scheduler, approvals=stack["approvals"],
                    skills=stack["skills"], file_library=stack["file_library"],
                    artifacts=stack["artifacts"], goals=stack["goals"],
                    bucket="sim", image_data_uri=resized,
                )
                stack["goals"].check_in_text()
                open_ideas = stack["ideas"].list_ideas(status="open")
                if open_ideas:
                    stack["ideas"].accept(
                        open_ideas[0]["id"], scheduler=scheduler,
                        approvals=stack["approvals"],
                    )
            elif False:
                pass
            per_day_costs.append(stack["ledger"].spent_total() - before)
        totals = stack["ledger"].totals()
        per_feature = stack["ledger"].spent_by_feature()
        per_bucket = stack["ledger"].spent_by_bucket()
        avg_day = sum(per_day_costs) / len(per_day_costs) if per_day_costs else 0.0
        return {
            "days": days, "provider": provider, "budget": budget,
            "total_spent": totals["spent"], "calls": totals["calls"],
            "input_tokens": totals["input_tokens"],
            "cached_tokens": totals["cached_tokens"],
            "cache_hit_pct": totals["cache_hit_pct"],
            "per_feature": per_feature, "per_bucket": per_bucket,
            "avg_cost_per_day": avg_day,
            "fits_budget": totals["spent"] <= budget,
        }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Little Muse 30-day simulation")
    parser.add_argument("--days", type=int, default=30)
    parser.add_argument("--provider", choices=["mock", "real"], default="mock")
    parser.add_argument("--budget", type=float, default=1.00)
    parser.add_argument("--json", action="store_true", help="print JSON report")
    args = parser.parse_args(argv)
    report = simulate(args.days, args.provider, args.budget)
    if args.json:
        print(json.dumps(report, indent=2, sort_keys=True))
    else:
        print(f"Little Muse simulation: {report['days']} days, provider={report['provider']}")
        print(f"Calls: {report['calls']}  (ledger includes every model call)")
        print(f"Tokens: {report['input_tokens']:,} in / {report['cached_tokens']:,} cached "
              f"({report['cache_hit_pct']:.1f}% hit)")
        print("Spend per feature:")
        for feature, row in sorted(report["per_feature"].items(), key=lambda kv: -kv[1]["spent"]):
            print(f"  {feature:>14}: ${row['spent']:.4f} ({row['calls']} calls)")
        print(f"Total projected spend: ${report['total_spent']:.4f}")
        print(f"Average per day: ${report['avg_cost_per_day']:.4f}")
        print(f"Cap for this run: ${report['budget']:.2f}  ->  "
              f"{'FITS' if report['fits_budget'] else 'OVER BUDGET'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
