# Muse Ember and Muse Code: build log and feedback

Little Muse was built in one afternoon (Nov 26, 2026) by the Muse Code CLI running on `muse-ember-1.0`. The product makes every model call on Muse Ember. This file records what we saw and what we would tell the Meta team. Numbers are taken from the CLI's own `run.usage` events and the app's ledger.

## Setup

- Coding agent: Muse Code CLI v1.4.25, invoked as `muse exec --yolo --json --model muse-ember-1.0 --reasoning-effort high --prompt-file <milestone prompt>`.
- One prompt file per milestone or polish pass, run headless. A human reviewed the output between runs (tests, screenshots of the deployed app) and wrote the next prompt.
- Product runtime: OpenAI-compatible Responses API. Calls go direct to `api.meta.ai/v1` during development and through the Fly.io Sprites gateway's Meta connector in production, so no key lives on the box.

## Build runs

| Run | Scope | Wall time | Model calls | Input tokens (cached) | Output tokens |
|---|---|---|---|---|---|
| 1 | M1: Ember client, caps, ledger, router, agent loop, BM25 memory, UI, 39 tests | 23.8 min* | 33 | 4.83M (97.4%) | 64K |
| 2 | M2: side chats, SSE streaming, rolling summaries, scheduler, approvals, timeline/undo (78 tests) | 6.3 min | 100 | 13.66M (98.4%) | 83K |
| 3 | M3: skills, parallel workers, artifacts (DOCX/PDF/XLSX/PPTX/HTML), ask-my-files, images, voice, connector adapters (129 tests) | 4.1 min | 75 | 9.59M (98.5%) | 53K |
| 4 | M4: Home, Feed, Ideas, Goals, memory consolidation, 30-day simulation, budget doc, Sprite deploy script (143 tests) | 4.9 min | 103 | 15.34M (98.6%) | 62K |
| 6 | Muse-style UI redesign | 3.1 min | 60 | 6.33M (97.7%) | 49K |
| 7 | UI polish pass 1 | 3.0 min | 35 | 3.38M (96.5%) | 36K |
| 8 | UI polish pass 2 + natural mock replies + real status | 9.5 min | 153 | 28.48M (99.1%) | 69K |
| 9 | Fly gateway provider + connectors via gateway (168 tests) | 5.5 min | 101 | 14.53M (98.7%) | 48K |
| 10 | Screen-by-screen alignment + Boone-style status sheet | 3.3 min | 67 | 7.97M (98.0%) | 40K |
| 11 | Bug fixes (stuck status, streamed text duplication, layout; 169 tests) | 6.2 min + 13 min hung* | 70 | 14.89M (97.0%) | 33K |

\* Run 1 includes a second agent turn and time idling with a dev server it started. Run 11 finished its work in about 6 minutes, then hung for 13 minutes on `python -m littlemuse --help`, which started the server instead of printing help. We killed the process by hand.

Run 5 (an earlier UI direction) was stopped by us after one minute and logged no usage.

**Totals through run 11:** 118.5M input tokens, 116.7M of them cached (98.5%), and 536K output tokens (140K of those reasoning). At Ember list prices that was about $0.92 at that point (base tier only). Zero failed model calls and zero retries across about 800 calls.

**Full total through Nov 27 (runs 1–31, all dev and testing):** dev.meta.ai shows about 460.8M input tokens (98.1% cached) and 1.5M output. Part of that ran in the >200K long-context tier (Muse Code sessions that grew past 200K), which bills at 3x. Our estimate is **about $5.4, under $6** of the $10 budget. The app itself costs about $0.0005 per chat turn.

## What worked well

- **Cost.** Prefix caching carried the build. A 15M-token milestone costs about $0.10 because 98–99% of the input is cached at $0.004/M. Without caching, the same build would cost about $12 in input alone. Caching is what makes an agentic coding loop on Ember fit a $10 budget.
- **Speed.** After the first run, a full milestone (several modules plus tests) landed in 4–6 minutes.
- **Reliability.** No failed calls, no retries, no malformed tool calls we noticed.
- **Instruction following on hard constraints.** It kept "never effort max", the 150K input refusal, a single model-call choke point, mock-only tests, and fresh code across runs without being reminded each time.
- **Test discipline.** Each run left the suite green and grew it from 39 to 168 tests. Commits were small and logically split.
- **Product runtime.** The Responses API accepted `prompt_cache_key` and `prompt_cache_retention: "24h"` on the first try. A real chat turn in Little Muse (router call plus a tool-using agent step) costs about $0.0003, with 45–70% cache hits. The Fly gateway Meta connector worked as an OpenAI-compatible base URL with no code changes beyond discovery.

## Friction and feedback

1. **"Don't make live calls" is not fully respected.** Run 2 made a live boot check against the real provider (about $0.00015) before noticing a key was in the environment. Run 1 left a dev server running. Suggestion: a CLI flag or sandbox policy that blocks outbound calls to model APIs for the app under test would make this safe by construction.
2. **Mocks can leak internals into the UI.** The first MockEmber echoed the system prompt and tool schemas into chat bubbles. Ember wrote a technically valid mock but did not consider how it would look on screen. That took a dedicated pass to fix.
3. **Visual judgment needs a screenshot loop.** On a first pass, Ember's UI work was functional but unpolished: misaligned widths, nested cards, developer text on user-facing screens, a hard-coded status line. Quality improved a lot once each prompt carried screenshots of the deployed app plus a concrete defect list. Native support for "render this page and look at it" inside Muse Code would remove the human from this loop.
4. **Streaming plus tools edge case.** With the real model, the text emitted before a tool call was concatenated with the final answer ("…from household memory.Peanuts — Mia has…"). This was caught only on real traffic, not by mock tests. A documented best practice for separating pre-tool text from the final message in Responses streaming would help.
5. **The default reasoning effort is `max`.** That is an expensive surprise for a small model marketed on cost. We set effort explicitly on every call. A cheaper default, or a loud warning in the SDK quickstart, would save newcomers money.
6. **Long runs are opaque.** The JSONL stream is detailed but hard to watch. A one-line progress summary per step (files touched, tests run) would help when running headless.
7. **Context creeps past the 200K price tier.** Late in run 11, each call carried about 240K input tokens. Above 200K, Ember bills the whole request at 3x ($0.30/M input, $1.50/M output). The CLI should compact before crossing 200K, or at least warn.
8. **Hangs on its own processes.** Commands that start long-running servers (even by accident, as with `--help`) block the run with no timeout. A default per-command timeout would prevent this.
9. **Cost reporting.** `run.usage` reports tokens but not dollars. Showing cost per run, with the cached and uncached split, would make budget tracking trivial.

## Later findings (runs 12-24)

- **Mock-only QA misses model-behavior bugs.** The E2E suite (64 checks, two viewports, axe) passed fully on the mock provider, but a live spot check found that a lightweight tool-less prompt let Ember reply "Checking Mia's profile to confirm her allergy." and stop. Ember tends to narrate an intended action when it has no tool to call. Fix: lite prompts must say tools are unavailable, plus an automatic retry through the tool path. A live smoke test belongs in every QA pass.
- **Visual QA is still the human's job.** Ember fixed 6 real bugs once it could run Playwright itself (in run 23: one-off reminders could never be created, a missing goal delete, an overlapping desktop sheet, contrast). Given a runnable browser, it iterates well. Without one, it ships plausible-looking UI that is misaligned on real phones.
- **The `--help` hang happened twice** (runs 11 and 22) until the CLI was fixed. The agent does not learn across runs unless the prompt tells it.


## More findings (evening, runs 18-27)

- **Long runs get lost.** Run 18 was killed mid-way by the sandbox and wrote no exit marker. Run 25 hit its 60-minute timeout during the final video render. Both left good work uncommitted. Muse Code should commit WIP at checkpoints, write a resumable session marker, and offer a "resume" command.
- **No background-job primitive.** The agent ran a 30-minute Remotion render in the foreground of its own session, which burned the session timeout. It needs a way to launch, detach and poll long jobs.
- **The 200K price cliff hits agent sessions.** Late calls in long runs creep past 200K input, which triples the price of the whole request. Muse Code should auto-compact before 200K, and the CLI should show the share of requests above the tier.
- **Dollars aren't visible.** The dev.meta.ai Usage page shows tokens and cache hit rate, but not dollars or a price-tier breakdown. That made it hard to tell whether our input tokens cost about $2.8 or up to about $8.4 (our best estimate now is about $5.4).
- **Ember narrates actions it can't take.** Without tools, it replies "Checking Mia's profile…" and stops (see QA findings).
- **Markdown style.** Ember often uses single asterisks for italics, which shows up as raw `*…*` in UIs that render only bold. Products should handle it, or a style hint should be documented.
- **Strong when it can see and run things.** Given Playwright and screenshots, Ember fixed 43 E2E failures down to 0 in about 40 minutes, and it reviewed its own video stills (it read PNGs) to fix layout. Multimodal self-review is a highlight worth promoting.
- **Effort control works.** `--reasoning-effort medium` was enough for well-specified UI and integration passes, at noticeably lower output.

## Summary

Muse Ember plus Muse Code took a full personal-agent app (about 25 modules, 168 tests, 9 screens, 6 connectors) from an empty repo to a live deployment in one afternoon for under $1 of model spend (the full build, through 31 runs and the demo, came in under $6). The model is fast, cheap, and dependable at code. Where it still needs a human is visual taste and spotting what looks wrong on screen. A built-in render-and-review loop would close most of that gap.
