# Muse Ember and Muse Code: build log and feedback

Little Muse is a family helper app built from an empty repo over Nov 26–27, 2026. All of its code was written by the Muse Code CLI running on `muse-ember-1.0`, and every model call the product makes goes to Muse Ember. This document records how the build went, what it cost, and what we would tell the Meta team.

Numbers come from three places: the CLI's own `run.usage` events, the app's per-call ledger, and the dev.meta.ai Usage page.

## At a glance

| | |
|---|---|
| Build runs | 31 Muse Code runs, about 120 commits |
| Result | About 25 Python modules, a React UI with 9 screens, 6 illustrated characters, live deployment on a Fly.io Sprite |
| Tests | 267 pytest, 54 frontend (vitest + axe), 72 end-to-end checks (Playwright, two viewports) |
| Total Ember usage (dev + test) | About 464.6M input tokens (98.1% cached), 1.5M output (dev.meta.ai console) |
| Total Ember spend | **About $5.4, under $6** of the $10 budget |
| Cost per chat turn in the app | About $0.0003–0.0005 |
| Failed calls | None seen across the build |

## Setup

- **Coding agent:** Muse Code CLI v1.4.25, run headless as `muse exec --yolo --json --model muse-ember-1.0 --reasoning-effort <high|medium> --prompt-file <prompt>`.
- **Loop:** one prompt file per milestone or polish pass. Between runs, a human reviewed the result (tests, screenshots of the deployed app) and wrote the next prompt with a concrete defect list.
- **Product runtime:** the OpenAI-compatible Responses API. Calls go to `api.meta.ai/v1` in development and through the Fly.io Sprites gateway's Meta connector in production, so no API key lives on the server.
- **Guardrails we set:** `muse-ember-1.0` only, reasoning effort always explicit (never the `max` default), a hard refusal above 150K input tokens, one model-call choke point, `prompt_cache_key` on every call, a ledger of every call's tokens and cost, and mock-only tests.

## Build timeline

| Runs | What was built |
|---|---|
| 1–4 | Core: Ember client, caps, ledger, router, agent loop, memory search, side chats, streaming, summaries, scheduler, approvals, undo, skills, parallel workers, documents (DOCX, PDF, XLSX, PPTX, HTML), Home, Feed, Ideas, Goals |
| 6–11 | Muse-style UI, two polish passes, gateway provider and connectors, bug fixes |
| 12–24 | React rewrite, list-first layout, illustrated avatar that reacts to real status, accessibility pass, end-to-end QA suite |
| 25–30 | Live web browsing you can watch (Browserbase), its own email inbox (AgentMail), voice, chat attachments, paged history, demo video |
| 31 + fixes | Eight UI fixes from user review: buttons, message actions, link chips, sliders, delete confirm, app icon |

### Detailed usage, runs 1–11

| Run | Scope | Wall time | Model calls | Input tokens (cached) | Output tokens |
|---|---|---|---|---|---|
| 1 | M1: Ember client, caps, ledger, router, agent loop, memory search, UI, 39 tests | 23.8 min* | 33 | 4.83M (97.4%) | 64K |
| 2 | M2: side chats, streaming, summaries, scheduler, approvals, undo (78 tests) | 6.3 min | 100 | 13.66M (98.4%) | 83K |
| 3 | M3: skills, parallel workers, artifacts, files, images, voice, connectors (129 tests) | 4.1 min | 75 | 9.59M (98.5%) | 53K |
| 4 | M4: Home, Feed, Ideas, Goals, memory consolidation, 30-day simulation, deploy script (143 tests) | 4.9 min | 103 | 15.34M (98.6%) | 62K |
| 6 | Muse-style UI redesign | 3.1 min | 60 | 6.33M (97.7%) | 49K |
| 7 | UI polish pass 1 | 3.0 min | 35 | 3.38M (96.5%) | 36K |
| 8 | UI polish pass 2, natural mock replies, real status | 9.5 min | 153 | 28.48M (99.1%) | 69K |
| 9 | Gateway provider and connectors (168 tests) | 5.5 min | 101 | 14.53M (98.7%) | 48K |
| 10 | Screen-by-screen alignment, status sheet | 3.3 min | 67 | 7.97M (98.0%) | 40K |
| 11 | Bug fixes (stuck status, duplicated streamed text, layout) | 6.2 min + 13 min hung* | 70 | 14.89M (97.0%) | 33K |

\* Run 1 includes a second agent turn and idle time with a dev server it started. Run 11 finished its work in about 6 minutes, then hung on `python -m littlemuse --help`, which started the server instead of printing help. Run 5 (an abandoned UI direction) was stopped after one minute and logged no usage.

Runs 1–11 together: 118.5M input tokens (98.5% cached) and 536K output, about $0.92 at base-tier prices.

## Cost

- **Prices used:** up to 200K input per request, cached input $0.004/M, input $0.10/M, output $0.50/M. Above 200K, the whole request bills at 3x ($0.012 / $0.30 / $1.50).
- **Where the money went:** about $2.4 at the base tier and about $2.9 in the long-context tier. The long-context share came from late Muse Code calls in long sessions that grew past 200K input. The base-tier work did most of the building; the 3x tier cost more than it should have.
- **Caching carried the build.** A 15M-token milestone cost about $0.10 because 98–99% of input was cached. Without caching, input alone would have cost many times the budget.
- **The app is cheap to run.** A real chat turn (router plus a tool-using agent step) costs about $0.0003–0.0005, with 45–70% cache hits.
- **Estimate, not a bill.** dev.meta.ai shows tokens but not dollars or a tier split, so the total is our estimate from tokens and list prices. The token trace ships with the submission.

## What worked well

- **Cost and speed.** After the first run, a full milestone (several modules plus tests) landed in 4–6 minutes for about $0.10.
- **Reliability.** No failed calls, no retries, no malformed tool calls we noticed.
- **Hard constraints held.** It kept "never effort max", the 150K refusal, the single model-call choke point, mock-only tests, and fresh code across runs without being reminded.
- **Test discipline.** Each run left the suite green. Commits were small and logically split.
- **Strong when it can see and run things.** Given Playwright and screenshots, Ember took 43 end-to-end failures to 0 in about 40 minutes, and reviewed its own video stills to fix layout. Multimodal self-review is a highlight worth promoting.
- **Effort control works.** `--reasoning-effort medium` was enough for well-specified UI and integration passes, with noticeably less output.
- **Runtime API.** The Responses API accepted `prompt_cache_key` and `prompt_cache_retention: "24h"` on the first try, and the gateway's Meta connector worked as an OpenAI-compatible base URL.

## Feedback for the Meta team

### Muse Code CLI

1. **Auto-compact before 200K.** Long sessions creep past 200K input, which triples the price of the whole request. This was the single biggest cost in our build. Compact before the tier, or at least warn and show the share of requests above it.
2. **Show dollars.** `run.usage` and the Usage page show tokens, not cost. Cost per run with the cached, uncached, and tier split would make budgets easy to manage.
3. **Default per-command timeout.** A command that starts a long-running server (even by accident, as with `--help`) blocks the run with no timeout. This happened twice.
4. **Background jobs.** The agent ran a 30-minute video render in the foreground and burned its session timeout. It needs a way to start, detach, and poll long jobs.
5. **Checkpoint and resume.** Two runs ended early (one killed by the sandbox, one timed out) and left good work uncommitted. Commit work in progress at checkpoints and offer a resume command.
6. **A "no live calls" mode.** Despite instructions, an early run made a live boot check against the real provider. A flag that blocks outbound model calls from the app under test would make mock-only work safe by construction.
7. **Readable progress.** The JSONL stream is detailed but hard to watch. A one-line summary per step (files touched, tests run) would help headless runs.
8. **Built-in render and review.** UI work was functional but unpolished until each prompt carried screenshots and a defect list. Letting Muse Code render a page and look at it would remove the human from that loop.

### Muse Ember model and API

1. **The default reasoning effort is `max`.** That is a costly surprise for a model sold on cost. A cheaper default, or a clear warning in the quickstart, would save newcomers money.
2. **It narrates actions it can't take.** With no tools available, Ember replied "Checking Mia's profile to confirm her allergy." and stopped. We now tell lightweight prompts that tools are unavailable, and retry through the tool path.
3. **Streaming plus tools.** Text emitted before a tool call ran into the final answer ("…from household memory.Peanuts — Mia has…"). A documented pattern for separating pre-tool text from the final message would help.
4. **Markdown style.** Ember often uses single asterisks for italics, which shows as raw `*…*` in UIs that render only bold. A style hint in the docs would help.
5. **Mocks need taste too.** The first mock provider echoed the system prompt and tool schemas into chat bubbles. Technically valid, wrong on screen.

### Lessons for builders

- **Mock-only QA misses model behavior.** Our full mock suite passed while a live check found the narrate-and-stop bug. Add a live smoke test to every QA pass; it costs fractions of a cent.
- **Keep sessions short and fresh.** Small, well-specified prompts at medium effort were both cheaper and better than long sessions.

## Summary

Muse Ember and Muse Code took a full family-helper app from an empty repo to a live deployment in about a day, for under $6 of model spend including all development and testing. The model is fast, cheap, and dependable at code, and it gets much better when it can run and see what it built. The two changes that would have helped us most are auto-compaction before the 200K price tier and dollar figures in the usage reports.
