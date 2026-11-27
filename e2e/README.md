# Little Muse — E2E QA

Playwright (sync API) end-to-end suite for the React + FastAPI app.

## What it covers

- Navigation: 5 items (Home/Chat/Discover/Goals/Library + Settings) render headings;
  sidebar/drawer works; deep links (`#/inbox`, `#/memory`, `#/timeline`, `#/reminders`,
  `#/feed`, `#/ideas`, `#/skills`, `#/budget`) redirect; back/forward.
- Chat: welcome, mock streamed reply, Thinking→Idle, avatar state, time separators,
  create/rename/archive, Cmd/Ctrl+K switcher, `/` focuses composer, image attach.
- Status sheet / desktop rail: opens, tabs switch with keyboard, Esc closes, focus returns.
- Home: greeting, Today/Goals/Feed/Budget (hidden when empty), links navigate.
- Reminders, Goals (category/milestone/progress/delete), Ideas (accept/dismiss),
  Feed (generate/thumbs/Discuss), Library (PDF create/preview/download),
  Inbox (draft→approval approve/decline), Memory (search/open/edit→approval),
  Skills (list/open/run), Timeline (entries/Undo).
- Settings: avatar picker 6 characters + name persists, Light/Dark (screenshots),
  connectors + gateway status, budget details.
- Responsiveness: no horizontal scroll at 390px, header overflow, tap targets ≥44px.
- Reduced motion: avatar animations off.
- Geometry: composer children inside pill at 320/390/430px; welcome avatar vs header;
  mobile drawer covers header, close button, last item reachable by scrolling.
- axe-core (serious/critical), per-screen load time, console/page/network errors.

## Quick start (throwaway mock instance)

```bash
python -m littlemuse.reset_demo --data-dir /tmp/lmqa --force
LITTLEMUSE_PROVIDER=mock LITTLEMUSE_DATA_DIR=/tmp/lmqa PORT=8090 .venv/bin/python -m littlemuse
```

In another terminal (with mock server still running, in the background):

```bash
python e2e/run_qa.py --base http://127.0.0.1:8090 --out /tmp/qa
```

Stop the mock server with `Ctrl+C`. Never run `python -m littlemuse` in the
foreground for ad-hoc checks; stop servers you started.

## Optional: live chat (real instance only)

```bash
python e2e/run_qa.py --base http://127.0.0.1:8090 --out /tmp/qa --live-chat 3
```

Sends N short questions and records latency + `/api/budget` spend delta per turn.
Only against the real instance; never against the mock throwaway.

## Output

- `report.json` — machine-readable per-check results.
- `report.md` — readable table (pass/fail, reason, screenshot name).
- `screenshots/` — one image per step and per failure.

Exit code is `0` only if every check passed. Console errors, page errors and failed
network requests (4xx/5xx except favicon/robots) are collected and reported.

## Requirements

- Linux box with Python Playwright + Chromium (`from playwright.sync_api import sync_playwright`).
- axe-core is vendored at `e2e/vendor/axe.min.js` (copied from `frontend/node_modules/axe-core/axe.min.js`).
- Selectors prefer roles/labels (`get_by_role`, `get_by_label`, `get_by_text`) with
  `data-testid` hooks in React where needed.
