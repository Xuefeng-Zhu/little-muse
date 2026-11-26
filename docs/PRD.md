# Little Muse: PRD (v1, Nov 26 2026)

## One line
A household AI agent that runs entirely on Muse Ember and lives on a $10 budget: chat, memory, reminders, an approval-gated inbox, and ask-my-files, with every cent visible.

## Why it wins this hackathon
- Judges want "a build that works, does something useful and stays within budget". Little Muse makes the budget the product: a live spend meter, a per-answer cost receipt, and a hard cap that degrades gracefully instead of failing.
- Pitch line: "A month of a family's AI help for under a dollar." Prove it with a recorded ledger from a scripted 30-day household simulation.

## Users and stories
A busy parent (fictional demo household: the Lins, two adults + toddler).
1. Chat: "What's on this week?" → answer grounded in memory + reminders, with cost shown ($0.0004).
2. Memory: "Remember Mia is allergic to peanuts" → saved to people/mia.md; recalled later.
3. Reminders and briefs: "Remind me Friday 5pm to pick up the cake"; a daily 7am brief.
4. Inbox triage (demo mailbox, fictional): Ember classifies + extracts (bill due, school form, delivery) into Tasks; drafts replies held for approval; sent actions have Undo.
5. Ask my files: drop a PDF (lease, daycare handbook) → cited answers.
6. Budget page: spent / remaining / projected days left, per-feature breakdown, cache hit rate.

## Ember-native design (the cost story)
- Every model call is `muse-ember-1.0` (Responses API, OpenAI SDK, base_url https://api.meta.ai/v1).
- Effort tiers per task: `minimal` for routing/classify/extract, `low` for chat, `medium` only for multi-step tool plans. Never the default `max`.
- Cache-first prompt layout: frozen system prompt + tool schemas + skills index first (identical bytes every call), then memory snippets, then the user turn. `prompt_cache_key` per feature; `prompt_cache_retention: "24h"`. Show cache hit % in the UI.
- Small context: local BM25 retrieval over memory and files (no embeddings API), top-k snippets ≤ 3K tokens; rolling summary for long chats. Hard refusal of any request over 150K input tokens (tier price jumps at 200K).
- Router in one Ember `minimal` call with structured output: {intent, needs_tools, effort}. Cheap paths skip the model entirely (exact reminders parsing, memory lookups by keyword when confident).
- Batch work (inbox triage, file chunk summaries) runs as parallel Ember subagents with structured output — the cookbook's pattern, all on Ember.
- No paid web search by default ($2.50/1K queries); opt-in toggle with its own sub-budget.

## Budget guardrails
- Ledger: every call logs input, cached, output, reasoning tokens, feature, cost (priced from a rates table). SQLite.
- Pre-flight estimate before each call; refuse if it would cross the cap.
- Caps: total $10 hard; dev/test sub-cap $2; demo/judging reserve $5; per-day soft cap; per-call max_output_tokens.
- At 80% spent: switch chat to `minimal` effort and shorter answers. At 100%: read-only mode (memory, reminders, files still browsable; no model calls).
- Mock model for all automated tests and CI: zero spend.

## Architecture
- Python 3.12, FastAPI + SQLite + Markdown memory files; small vanilla JS (or HTMX) web UI. Single process; APScheduler for reminders/briefs.
- Modules: ember_client (pricing, ledger, caps, cache key), router, agent loop (tool calling), tools (memory_read/write, reminder_create, task_create, file_search, email_draft), approvals (proposal → approve → execute → receipt → undo window), inbox (fictional demo mailbox JSON; optional IMAP later), files (PDF text extract, chunk, BM25), budget UI.
- Deploy: Fly.io (Frank approved Nov 26), new app in org xuefeng-zhu, auto-stop machine; demo uses fictional data only.

## Scope update (Frank, Nov 26 12:14): Hearth parity, rebuilt on Ember
"基本和hearth差不多，就是ember重新实现一遍" — match Hearth's feature set, fresh code, every model call on muse-ember-1.0.
| Hearth feature | Little Muse on Ember |
|---|---|
| Chat, streaming, Main + side chats, rolling summary of long chats | Same; summaries at effort minimal in background |
| Parallel workers | Ember subagents in parallel (cookbook pattern), workspace limit |
| Home + Feed + Ideas + Goals | Same; Feed uses Ember web_search under a sub-budget, ideas from memory |
| Reminders, recurring tasks, automations (triggers: time, new mail, reminder fired) | Same, APScheduler |
| Inbox + approvals (edit/approve/decline) + Timeline + Undo/checkpoints | Same; checkpoints = data-dir snapshots |
| Memory (Profile/People/Places/Topics/Daily), auto-remember, nightly consolidation review | Same; local BM25 (EN + ZH) instead of Pinecone |
| Skills (Markdown playbooks, Try it, built-ins) | Same |
| Artifacts: DOCX/PDF/XLSX/PPTX + HTML Pages | Same, generated locally from Ember outlines |
| Ask my files | Local text extraction + BM25 + Ember answers with citations (no Box/Pinecone) |
| Image understanding | Ember media input |
| Voice dictation | Browser speech recognition (free); optional Muse Voice Transcribe |
| Email delivery | AgentMail (key in vault) optional; demo mailbox otherwise |
Connectors KEPT (Frank Nov 26 12:17: 保留box和pinecone这些connector): Box (files, artifact sync, ask-my-files), Pinecone (semantic recall + file retrieval, alongside local BM25; use Pinecone integrated embeddings so no non-Ember LLM), plus Exa/Browserbase/AgentMail/Vocal Bridge as in Hearth. Hosting choice decides how they connect (Sprite gateway vs direct API keys). GitHub self-update still dropped.
Budget: background jobs (feed, summaries, consolidation) run on schedules with their own sub-budget and stop at terse/read-only thresholds.

## Out of scope
Multi-user, native mobile app, image generation, browser automation.

## Demo and submission
- 2–3 min video: chat + memory, inbox triage with approve/undo, ask-a-PDF, budget page showing total spend for the whole build and the 30-day simulation.
- README with cost table and how the guardrails work.

## Milestones
- M1 (run 1, Nov 26): ember_client + ledger + caps + mock; chat + memory; router; budget page.
- M2: side chats + streaming + rolling summaries; reminders/recurring/automations; inbox + approvals + Timeline + undo/checkpoints.
- M3: skills; parallel Ember workers; artifacts (DOCX/PDF/XLSX/PPTX, Pages); ask-my-files; image input; voice dictation.
- M4: Home + Feed + Ideas + Goals; memory consolidation review; 30-day simulation; UI polish (Hearth-level nav: Home, Chat, Timeline, Artifacts, Reminders, Inbox, Memory, Skills, Settings).
- M5 (Nov 30–Dec 1): Fly.io deploy, video, README. Submit by Dec 2 noon PT (deadline 6 PM PT).

## Budget fit (Nov 26, conservative, reasoning tokens counted as output)
| Use | Per call | Volume | Cost |
|---|---|---|---|
| Chat turn (6K in, 4K cached, 800 out) + router | $0.00075 | 20/day x 30 days | $0.45 |
| Inbox triage per email | $0.00031 | 30/day x 30 days | $0.28 |
| Daily brief | $0.0007 | 30 | $0.02 |
| PDF chunk summary (uncached) | $0.0011 | 10/week | $0.05 |
| 30-day household simulation total | | | ~$0.80 |
| Live dev testing | | 500 turns | ~$0.37 |
| Judges' demo use | | 200 turns | ~$0.15 |
| Total planned | | | ~$1.32 of $10 |
Worst single call (20K uncached, 3K out) = $0.0035, so even 1,000 bad calls = $3.50.
Risks that could blow it, and the code guard for each: default max effort (always set effort; cap max_output_tokens), >200K tier (refuse >150K input), web_search fees (off; opt-in sub-budget), runaway agent loop (max 6 tool steps per turn, per-turn $0.01 cap), judges hammering a public demo (per-visitor daily cap + global hard stop at $8 cumulative).
Acceptance: unit tests prove the client refuses any call whose pre-flight estimate crosses a cap.
