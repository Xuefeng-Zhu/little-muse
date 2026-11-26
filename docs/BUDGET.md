# Little Muse — budget model (M4)

Rates (muse-ember-1.0, standard tier, per 1M tokens): **cached $0.004 /
input $0.10 / output $0.50**. Reasoning tokens count as output. Requests
over 200K input tokens would reprice at $0.012 / $0.30 / $1.50 — the code
refuses any single input over **150K** tokens before it is sent. Web search
is priced at **$2.50 per 1,000 queries** ($0.0025/query) into the same
ledger.

## Per-feature cost model (standard tier)

| Feature (ledger name) | Token assumptions | Cost per call | Volume (30 days) | 30-day cost |
|---|---|---|---|---|
| Chat + router (chat, router) | 6K in (4K cached) + 800 out + router minimal | $0.00075 | 20/day | $0.45 |
| Inbox triage (inbox) | 2K in (1K cached) + 200 out | $0.00031 | 30/day | $0.28 |
| Daily briefing (briefing) | 1.5K in (1.2K cached) + 100 out, minimal, 1 call/day cached | $0.000085 | 30 | $0.003 |
| Feed web search (feed) | +$0.0025/query, max 4/day, $0.25 sub-budget | $0.0026/query | capped | ≤ $0.25 |
| Feed local (memory/reminders/inbox) | no model call | $0 | 30/day | $0 |
| Consolidation (consolidation) | 2K in (1.5K cached) + 200 out, low | $0.00020 | 30 (nightly) | $0.006 |
| Artifact outline (artifact) | 2K in (1K cached) + 500 out, low | $0.00045 | ~12 | $0.005 |
| File chunk summary (files) | 5K uncached in + 300 out | $0.0011 | 10/week | $0.05 |
| Workers (worker) | 2K in (1K cached) + 300 out each, max 3/turn | $0.0005 | 20 | $0.01 |
| Automations (automation) | same as chat, per-run cap $0.005 | $0.00075 | 30 | $0.02 |
| Summaries (summary) | 3K uncached in + 150 out, minimal | $0.00038 | ~10 | $0.004 |

Worked example — chat turn:
`(2,000 uncached × $0.10 + 4,000 cached × $0.004 + 800 × $0.50) / 1M`
`= (200 + 16 + 400) / 1M = $0.00062**, plus the `minimal` router call
≈ $0.00013 → **$0.00075 per answer**.

Worst plausible single call (20K uncached, 3K out) = $0.0035, so even
1,000 bad calls = $3.50 — still inside the hard stop.

## Caps (enforced in `ember_client.py` pre-flight, every call)

| Cap | Value | Enforced |
|---|---|---|
| Product hard cap | $10 | refuse anything that would cross it |
| Budget hard stop | $8 | terse at ≥80% ($6.40), read-only at 100% |
| Per-turn | $0.01 | multi-step answers stop, no partial spend |
| Per-day soft | $1.00 | counts ledger `ok` rows today (UTC) |
| Bucket: dev / demo / automation | $2 / $5 / $1 | per-bucket spend check |
| Feed search sub-budget | $0.25 total, 4 queries/day | `feed` feature spend + daily count |
| Automation per-run | $0.005 | estimate checked before the run |

Pre-flight assumes **uncached input + full output** (worst case) and
records a `refused` ledger row, so under-telling is impossible.

## Whole product fits in $10 with margin

| Use | Estimate |
|---|---|
| Live dev testing (500 turns) | $0.37 |
| 30-day household simulation | $0.80 (PRD) / **$0.018 measured on mock tokens** (see SIMULATION.md) |
| Judges' demo use (200 turns) | $0.15 |
| Feed search (worst case, sub-budget) | $0.25 |
| **Total** | **~$1.57 of the $8 hard stop** ($10 product cap) |

That leaves **~$6.43 of headroom to the hard stop (and $8.43 to the
product cap)** — an 84% margin. The simulation's mock-measured run is
deliberately smaller because MockEmber token counts (~300 in / 90 out per
call) are below the real-usage assumptions above; the table here is the
conservative budget for live use.

## What stops a runaway

- Effort is always explicit (`minimal`/`low`/`medium`, never `max`) with
  `max_output_tokens` on every call — no default-max blowouts.
- Agent loop capped at 6 tool steps/turn; delegate capped at 3 workers.
- Over-150K inputs refused (tier jump at 200K).
- Web search off by default; opt-in only under its $0.25/4-per-day cap.
- At ≥80% the app goes terse (chat forced to `minimal`, short outputs);
  at 100% it is read-only — memory, reminders, files, and budget still work.
