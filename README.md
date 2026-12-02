# Little Muse

**A tiny helper for big family days, with every reasoning step on Muse Ember.**

Little Muse is a family assistant with a face. Pick a character, and it chats, remembers what matters about your household, sets reminders, checks real store pages, reads the PDFs you send, makes documents, and handles mail forwarded to its own inbox. Its avatar reacts to what it is doing, so you always know whether it is thinking, working, or done.

Little Muse uses **`muse-ember-1.0`** for reasoning, chat, planning, and writing. It estimates each call’s cost before sending it and records token usage afterward. Development and testing used an estimated **$5.40** at published Meta API rates against a $10 budget. The Meta dashboard showed **$0.00 billed**. A typical chat turn uses about **$0.0003–0.0005** of Ember at list prices.

Built for the [Meta Muse Ember Hackathon](https://cerebralvalley.ai/e/muse-ember-hackathon) (Nov–Dec 2026). The demo follows the fictional Lin family, two adults and their toddler Mia, who is allergic to peanuts. In one scene, a parent asks Little Muse to find the daycare reopening date in a PDF.

## What it does

- **Chat that remembers.** Main chat plus side chats, streaming replies, rolling summaries, paged history, and household memory in Markdown with local search.
- **Reminders and tasks.** One-off and recurring reminders, scheduled automations, and goals with milestones.
- **Checks the real web.** Opens a real browser to read prices and stock (for example, a Target product page) and shows the session live in chat.
- **Reads what you send.** PDF, Word, Excel, CSV, text, Markdown, images, and audio attachments.
- **Talk to it.** Real-time voice calls with lip-synced avatar, plus dictation.
- **Makes real documents.** DOCX, PDF, XLSX, PPTX, and HTML pages, such as a packing list or a meal plan.
- **Its own email address.** Forward mail to its AgentMail inbox and it turns it into reminders or drafts. You approve outgoing email before Little Muse sends it.
- **Approvals, timeline, undo.** Review actions in the timeline and undo recent changes to local data.
- **Home, Discover, Goals, Library.** A daily glance, a digest with ideas, goal tracking, and every file and document in one place.
- **Six characters.** Boone, Cactus, Dino, Kitty, Bot, and Cloud, each with illustrated frames for idle, thinking, working, and happy. Name it, recolor it, or use your own photo.
- **Visible cost.** A cost receipt on every answer, a spend ledger, and hard caps that degrade gracefully instead of failing.

## How it uses Muse Ember

All calls to Muse Ember pass through `littlemuse/ember_client.py`. Optional voice, dictation, and search integrations are listed under [Connectors](#connectors).

- **Model:** `muse-ember-1.0` only, via the OpenAI-compatible Responses API.
- **Effort is always explicit:** `minimal` for routing and summaries, `low` for chat, `medium` only for multi-step tool plans. Never `max`.
- **Cache-first prompts:** a frozen system prefix on every call, with a per-feature `prompt_cache_key` and `prompt_cache_retention: "24h"`.
- **Pre-flight estimate:** each call is priced before it is sent, assuming uncached input and full output, and refused if it would cross a cap.
- **Price tiers:** up to 200K input, cached $0.004/M, input $0.10/M, output $0.50/M. Any input over **150K tokens is refused**, so the 3x long-context tier is never reached.
- **Caps:** $10 global cap, a configurable hard stop (default $8), $0.01 per turn, a daily soft cap, and per-bucket caps. At 80% spent it turns terse; at 100% it goes read-only and keeps memory and budget working.
- **Ledger:** every call records feature, bucket, input, cached, output, and reasoning tokens, cost, and latency in SQLite. This is the token trace for the submission.
- **Agent loop:** up to 6 tool steps per turn (memory, reminders, tasks, automations, goals, skills, email drafts, documents, file search, web browsing, parallel workers). A zero-cost router answers greetings and simple commands without a model call.
- **Parallel workers:** `delegate` fans out up to 3 concurrent Ember calls at effort `low`.

## Measured results

All figures are measured, not estimated, except where marked. Sources: the dev.meta.ai usage console, `docs/trace/muse-code-usage.csv`, and the app's own ledger (`docs/trace/app-ledger.json`). Details in [docs/EMBER-TRACE.md](docs/EMBER-TRACE.md).

| Metric | Result |
|---|---|
| Total Meta Model API usage (build + test) | 464.6M input tokens, 98.1% cached, 1.5M output, 3.2K requests |
| Estimated Meta API cost (build + test) | $5.40 at list prices. The dashboard showed $0.00 billed. |
| Runtime usage in the app ledger | 102 live model calls totaling about $0.0165 at list prices since the last demo reset |
| Built by Muse Code | 2,719 model calls, 425.5M input tokens (98.7% cached) |
| Cost per call in the app (median) | Router $0.00007 · chat step $0.00012 · browser plan step $0.00026 · document $0.00056 |
| Latency in the app (median) | Router 1.7 s · chat step 1.7 s · browser plan step 2.3 s · document 3.5 s |
| App cache hit rate | 74% of input tokens (102 live calls) |
| Long-context tier (>200K) hit by the app | Never (inputs over 150K are refused) |
| Tests | 267 pytest + 54 vitest/axe passing, mock provider only, zero spend |

## Connectors

These are on when configured (through the Sprites gateway or an API key). Tests use in-memory fakes with no network.

| Connector | Used for |
|---|---|
| Browserbase | The real browser behind web checks; Ember decides every step |
| AgentMail | The assistant's own inbox and approved sends |
| Box | Importing files |
| Pinecone (integrated embeddings) | Semantic file index alongside local BM25 |
| Exa | Web search for the Discover digest |
| Vocal Bridge | Real-time voice conversations |
| Hugging Face Whisper | Dictation and audio attachments |

All reasoning, chat, planning, and writing run on Muse Ember. Set `LITTLEMUSE_EMBER_ONLY=1` to turn off the connectors that use other AI models (Pinecone, Exa, Vocal Bridge, Whisper) and hide voice in the UI.

## Run locally

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
LITTLEMUSE_PROVIDER=mock python -m littlemuse     # zero spend
```

Open http://127.0.0.1:8000. For live replies:

```bash
export META_API_KEY=...        # never commit or print it
export LITTLEMUSE_PROVIDER=real
python -m littlemuse
```

`LITTLEMUSE_PROVIDER` is `auto` by default: the Sprites gateway's Meta connector if available, then `META_API_KEY`, then the mock. Reset the demo data with `python -m littlemuse.reset_demo --force`.

### Frontend

The UI is React 18 + Vite + TypeScript in `frontend/`. The built bundle is committed to `littlemuse/web/`, so running the app needs no Node.

```bash
cd frontend && npm install && npm run build
```

## Tests (zero spend)

```bash
python -m pytest tests -q          # 267 tests, mock provider and fakes only
cd frontend && npx vitest run      # 54 tests, including axe accessibility checks
python e2e/run_qa.py               # end-to-end checks, two viewports (see e2e/README.md)
python scripts/smoke_live.py       # optional: one tiny real call, under $0.0001
```

`scripts/simulate.py --days 30 --provider mock` replays a month of activity for the fictional Lin family through the real code paths and projects spend. See `docs/SIMULATION.md` and `docs/BUDGET.md`.

## Deploy your own

1. Fork this repo and enable workflows in your fork's **Actions** tab.
2. Create a Sprites access token in the Fly dashboard and save it as the `SPRITES_TOKEN` repository secret under **Settings → Secrets and variables → Actions**.
3. Open **Actions → Deploy to my Sprite → Run workflow**. Keep `little-muse` or enter your own Sprite name.
4. In the Fly dashboard, open **Sprites → Connectors**, add the **Meta** connector, and grant it to your Sprite. Add Browserbase, AgentMail, or other connectors the same way.

From the CLI instead: `sprite login`, then `scripts/deploy_sprite.sh`. It deploys the committed tree as the `littlemuse` service on port 8080, keeps your data, and checks `/api/health`. Keys go through the gateway or `~/.littlemuse.env` on the Sprite, never into the repo.

[Deployment guide](docs/DEPLOY.md) · [Run locally](#run-locally)

## Repo layout

- `littlemuse/` — FastAPI backend
  - `ember_client.py` — the single model choke point: pricing, caps, ledger, streaming, mock
  - `gateway.py` — Sprites gateway discovery for Meta and connectors
  - `router.py`, `agent.py` — zero-cost router and the tool-calling loop
  - `chats.py`, `memory.py`, `scheduler.py`, `goals.py`, `approvals.py`, `timeline.py`
  - `browse.py` — watchable browser sessions; `mailer.py` — AgentMail inbox and sends
  - `attachments.py`, `file_library.py`, `images.py`, `voice.py`
  - `artifacts.py` — DOCX, PDF, XLSX, PPTX, HTML renderers
  - `home.py`, `briefing.py`, `feed.py`, `ideas.py`, `consolidation.py`, `skills.py`, `workers.py`, `avatar.py`
- `frontend/` — React UI; `littlemuse/web/` — its committed build
- `tests/`, `e2e/` — pytest suite and end-to-end QA
- `video/` — the Remotion project for the 3-minute demo video
- `docs/` — `PRD.md`, `BUDGET.md`, `SIMULATION.md`, `DEPLOY.md`, and `EMBER-FEEDBACK.md` (build log and feedback for the Meta team)

## How it was built

All code was written by the Muse Code CLI on `muse-ember-1.0`, with a human reviewing tests and screenshots between runs. The Muse Code logs record 2,719 model calls. The full story, costs, and our feedback on Ember and Muse Code are in [`docs/EMBER-FEEDBACK.md`](docs/EMBER-FEEDBACK.md).

## Credits

- Character art was AI-generated for this project.
- Demo music: "Happy Whistling Ukulele" by Rafael Krux (CC0, via FreePD).
- All family data in the demo is fictional.
