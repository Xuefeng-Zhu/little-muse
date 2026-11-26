# 30-day simulation report (mock run)

Command: `python scripts/simulate.py --days 30 --provider mock --budget 1.00`

The script replays a scripted month of the Lin family's usage through the
real code paths — agent chats with router, reminders, automations, daily
feed + briefing, weekly ideas/consolidation/artifacts/file questions/
images/check-ins — against a scratch SQLite data dir. Token usage is
MockEmber's deterministic fake usage, priced through the same ledger and
rates table as the real provider, so `$0.0179` is the projected live cost
of this exact call mix at real rates. **Provider `real` was never run in
this environment; only the mock report is committed.**

## Totals

- **Calls:** 196
- **Input tokens:** 52,438, of which **35,489 cached (67.7% hit rate)**
- **Total projected spend:** $0.0179 (average $0.0006/day)
- **Cap for this run:** $1.00 → **FITS** (98.2% headroom)

## Projected spend per feature

| Feature | Calls | Spend |
|---|---|---|
| chat | 94 | $0.0100 |
| router | 64 | $0.0045 |
| briefing | 30 | $0.0026 |
| artifact | 4 | $0.0005 |
| consolidation | 4 | $0.0004 |
| **Total** | **196** | **$0.0179** |

Feed generated locally (`LITTLEMUSE_WEB_SEARCH` off), so it spent $0 — the
$0.25 sub-budget cap is untested spend here; see `docs/BUDGET.md` for the
conservative live-use model (30-day household ≈ $0.80 at real-usage token
assumptions). Either way the month fits the $1.00 sim cap and, scaled to
the whole product (dev + sim + demo/judging), the $10 product cap with
~$8 margin.

Re-run any time (zero spend):

```bash
python scripts/simulate.py --days 30 --provider mock --budget 1.00
```
