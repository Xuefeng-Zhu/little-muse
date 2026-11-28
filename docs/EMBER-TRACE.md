# Ember usage and spend trace

Proof of Muse Ember usage and total Meta Model API spend for the Muse Ember Hackathon.

## Totals (Meta Model API, Nov 26–27 2026)

| Source | Input tokens | Cached | Output tokens | Spend |
|---|---|---|---|---|
| dev.meta.ai usage console (authoritative) | 464.6M (3.2K requests) | 98.1% | 1.5M | **~$5.4 (under $6 of the $10 cap)** |
| Muse Code build sessions (`trace/muse-code-usage.csv`, 33 runs, 2,719 calls) | 425.5M | 420.0M | 1.32M | $2.90 at the base rate; the rest is the >200K long-context tier |
| Little Muse app at runtime (`trace/app-ledger.json`, since the last demo reset) | 191K | 141K | 21.8K | $0.016 |

The console's Spend panel shows $0.00 for Nov 22–28, 2026 (no billed charges), so the dollar figure above is computed from the console's token counts at list price, an upper bound.

Every call used `muse-ember-1.0` with an explicit reasoning effort. No other Meta model was used.

Pricing used: up to 200K input per request, $0.10/M input, $0.004/M cached, $0.50/M output. Above 200K, 3x for the whole request ($0.30 / $0.012 / $1.50). The console total is higher than the base-rate sum because some long Muse Code sessions crossed 200K.

## Files

- `trace/muse-code-usage.csv`: one row per Muse Code run, from the CLI's `run.usage` events: finish time (PST), model, calls, input, cached, output and reasoning tokens, and base-rate cost.
- `trace/prompts/muse-prompt-N.md`: the prompt given to Muse Code for each build run (run numbers match the CSV).
- `trace/app-ledger.json`: the app's own per-call ledger (`/api/ledger` and `/api/budget`): feature, model, tokens, cost, latency, status. The app enforces a per-turn cap, a daily cap and a hard stop below $10.
- `EMBER-FEEDBACK.md`: build timeline and run-by-run notes.
