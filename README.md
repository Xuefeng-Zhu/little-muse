# Little Muse (M2)

A household AI agent that runs entirely on **muse-ember-1.0** (Meta Model API,
OpenAI-compatible Responses API, `base_url https://api.meta.ai/v1`, key from
env `META_API_KEY`; the key is never printed or logged) inside a **$10 budget**.
Every cent is visible: a per-answer cost receipt, a spend ledger, and a hard
cap that degrades gracefully instead of failing.

M2 adds chats with streaming and rolling summaries, reminders/recurring
tasks/automations on a scheduler, an approval-gated inbox with AgentMail
delivery off by default, and a timeline with checkpoints + undo — all still
on the M1 guardrails (the fictional demo Lin family: two adults and toddler
Mia, who is allergic to peanuts — fictional data only). Ask-my-files and
skills arrive in M3.

## Run

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m littlemuse
```

Then open **http://127.0.0.1:8000** in a browser (Chat / Timeline / Reminders /
Inbox / Memory / Budget tabs). Force the zero-spend mock with
`LITTLEMUSE_PROVIDER=mock`.

With no `META_API_KEY`, the app runs on the built-in mock provider (zero
spend). For live replies:

```bash
export META_API_KEY=...        # never commit this; never print it
export LITTLEMUSE_PROVIDER=real
python -m littlemuse
```

## Tests (zero spend, MockEmber only)

```bash
python -m pytest tests -q
```

## Live smoke test (optional, one tiny real call at effort minimal)

```bash
python scripts/smoke_live.py   # prints usage + cost, under $0.0001
```

## How the guardrails work

All model calls pass through `littlemuse/ember_client.py` — the single choke
point for pricing, estimates, caps, and the SQLite ledger. Nothing else in
the product talks to a model.

- **Pricing table** (per 1M tokens): <=200K input is cached $0.004 / input
  $0.10 / output $0.50; a request over 200K input reprices the whole request
  at $0.012 / $0.30 / $1.50. Any single input over **150K tokens is refused**
  before it is sent.
- **Effort is always explicit**: `minimal` / `low` / `medium` (never `max`),
  with `max_output_tokens` on every call. A router uses `minimal`; chat uses
  `low`; only multi-step tool plans use `medium`.
- **Cache-first prompts**: a frozen system prefix is first on every call,
  with a per-feature `prompt_cache_key` and `prompt_cache_retention "24h"`.
- **Pre-flight estimate** before each call refuses (with a friendly message)
  anything that would cross a cap. Under-telling is impossible: the estimate
  assumes uncached input and full output.
- **Caps**: global hard cap **$10**, configurable hard stop (default **$8**),
  **$0.01 per turn**, a per-day soft cap, and sub-caps per bucket
  (dev/demo/sim). At **>=80%** spent the app goes **terse** (effort `minimal`,
  shorter outputs). At **100%** it goes **read-only**: model calls are
  refused with a friendly message, and memory + budget keep working.
- **Ledger**: every call records feature, bucket, input/cached/output/reasoning
  tokens, cost, and latency in SQLite (`data/littlemuse.db`).
- **Agent loop**: max 6 tool steps per turn (`memory_search`, `memory_write`,
  `remember_fact`, plus `reminder_create`, `task_create`,
  `automation_create`, `reminder_list`/`reminder_cancel`, and `email_draft` —
  the last only *proposes*; nothing is sent without approval). Memory is
  Markdown under `data/memory/` retrieved with a local BM25 search (no
  embeddings API), top-k snippets within 3K tokens. The router adds
  zero-cost shortcuts (greetings, `remember …` commands) so trivial intents
  never cost a model call.
- **Streaming** goes through the same choke point: `chat_stream` shares
  `chat`'s pre-flight/caps, streams text deltas (Responses API
  `stream=True`; MockEmber chunks its answer), and writes the ledger **once**
  with full usage at the end, so streaming never costs extra.
- **Chats**: a Main chat plus named side chats, persisted in SQLite. Past
  `LITTLEMUSE_SUMMARY_THRESHOLD_TOKENS` (default 8K) of history, older turns
  collapse into a rolling summary via one `minimal`-effort call (feature
  `summary`); only the summary + recent turns stay in context.
- **Scheduler**: one-off reminders, daily/weekly/cron recurring tasks, and
  automations (saved prompt run on schedule). A simple in-process ticker
  (not APScheduler — SQLite is the source of truth, so a restart is just a
  catch-up) fires overdue items; misses are recorded as **late deliveries**
  at startup. Automations run under the `automation` bucket (own sub-cap)
  with a per-run cost cap (`LITTLEMUSE_AUTOMATION_PER_RUN_CAP`, default
  $0.005) checked before the run; over-cap runs are skipped and recorded,
  never silently spent.
- **Approvals gate**: the agent's `email_draft` (and anything you propose
  from the Inbox view) lands as an approval card — edit, approve, or
  decline. Only approved actions execute: email goes to the demo outbox,
  reminders go to the scheduler, memory changes go to the Markdown store.
  Live delivery needs `AGENTMAIL_API_KEY` + `AGENTMAIL_ENABLED=true`;
  otherwise the AgentMail adapter is off and every send stays in the demo
  outbox. No network is ever used in tests.
- **Timeline + undo**: every agent action, approval, delivery, automation
  run, and summary writes a Timeline event. Before each approved write the
  data dir is snapshotted (SQLite backup + memory tree) into
  `data/checkpoints/`; Undo restores the latest snapshot within
  `LITTLEMUSE_UNDO_WINDOW_SECONDS` (default 1 hour).

## Configuration (env)

`META_API_KEY` (real calls), `LITTLEMUSE_PROVIDER` (`mock`|`real`; default
`real` when a key exists, else `mock`); see `littlemuse/config.py` for the
full list: `LITTLEMUSE_DB`, `LITTLEMUSE_MEMORY_DIR`, `LITTLEMUSE_ABS_CAP`,
`LITTLEMUSE_HARD_STOP`, `LITTLEMUSE_PER_TURN_CAP`, `LITTLEMUSE_DAILY_CAP`,
bucket caps (incl. `LITTLEMUSE_BUCKET_AUTOMATION_CAP`),
`LITTLEMUSE_SUMMARY_THRESHOLD_TOKENS`, `LITTLEMUSE_SUMMARY_KEEP_RECENT`,
`LITTLEMUSE_UNDO_WINDOW_SECONDS`, `LITTLEMUSE_AUTOMATION_PER_RUN_CAP`,
`LITTLEMUSE_SCHEDULER_INTERVAL_SECONDS`, `AGENTMAIL_API_KEY`, `HOST`/`PORT`
(default `127.0.0.1:8000`).

## Layout

- `littlemuse/ember_client.py` — pricing, caps, ledger, providers (+ mock), streaming
- `littlemuse/config.py` — environment-driven budget settings
- `littlemuse/router.py` — cheap router with zero-cost shortcuts
- `littlemuse/agent.py` — tool-calling loop (max 6 steps) + chat path + streaming twin
- `littlemuse/chats.py` — Main/side chats, persistence, rolling summaries
- `littlemuse/scheduler.py` — reminders/tasks/automations, catch-up, in-process ticker
- `littlemuse/approvals.py` — demo inbox, approval queue, outbox, execution
- `littlemuse/mailer.py` — demo outbox sender + optional AgentMail adapter (off by default)
- `littlemuse/timeline.py` — Timeline events, data-dir checkpoints, windowed undo
- `littlemuse/memory.py` — Markdown store, BM25, fictional Lin-family seed
- `littlemuse/app.py` — FastAPI app (`python -m littlemuse`)
- `littlemuse/static/index.html` — single-page UI (chat, timeline, reminders, inbox, memory, budget)
- `tests/` — pytest suite (MockEmber only, zero spend)
- `scripts/smoke_live.py` — one tiny real call (optional)
