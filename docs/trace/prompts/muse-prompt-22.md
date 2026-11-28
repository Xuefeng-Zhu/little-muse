Write a complete end-to-end QA suite (the navigation was just restructured: 5 nav items Home/Chat/Discover/Goals/Library + Settings; Activity/Approvals/Connections/Memory/Inbox live in the agent status sheet/right rail; Skills in Settings; old routes redirect) for "Little Muse" (React frontend + FastAPI). It will be executed by a human operator on a Linux box that has Python Playwright + Chromium (sync API, `from playwright.sync_api import sync_playwright`); Chromium cannot run in your sandbox, so write it carefully against the actual DOM (read frontend/src) and keep selectors robust: prefer roles/labels (`page.get_by_role`, `get_by_label`, `get_by_text`) and add stable `data-testid` attributes in the React code where needed (rebuild and commit littlemuse/web). Do not copy code from anywhere else.

Also include geometry checks: chat composer children (+, input, mic, send) bounding boxes inside the composer pill at 320/390/430px; chat welcome avatar top >= header bottom; mobile drawer covers the header, has a close button, and its last item is reachable by scrolling.

Before writing the suite, fix these desktop defects seen in ./.runs/shots11d/d-*.png (they may have moved screens after the navigation restructure; fix wherever they now live):
E1. Home desktop: the briefing text is partly hidden under the sticky header; the right column cards are misaligned (small floating agent card, narrow Ask input with a separate pale button). Make the right column one consistent 340px stack of full-width cards with equal 16px gaps, the Ask input full width with the send button inside it, and the budget ring a real progress ring (not a black dot).
E2. Ideas/Discover desktop: section labels and the "Your ideas" list are indented/narrower than the 3-card grid above; align all to one container width.
E3. Inbox detail pane renders the email body in a monospace font; use the normal text font with comfortable line-height and max-width 68ch.
E4. Library desktop: the empty state is shown twice (in the list pane and the detail pane). Show examples only in the detail pane; the list pane shows a one-line empty message.
E5. Chat desktop: the composer and the welcome block should share the chat column width (760px) and be centered in the main area including when the right rail is open.

Deliverables:
1. `e2e/run_qa.py` — standalone script: `python e2e/run_qa.py --base http://127.0.0.1:8090 --out /tmp/qa [--live-chat N]`. It runs every check below at two viewports (iPhone 390x844 @2x touch, and desktop 1280x820), continues after failures, captures a screenshot for every step and every failure, collects console errors/page errors/failed network requests (4xx/5xx except expected), injects axe-core from a vendored copy (`e2e/vendor/axe.min.js`, copy it from frontend/node_modules/axe-core/axe.min.js) and runs it on every screen (report violations with impact serious/critical as failures), measures each screen's load time, and writes `report.json` + a readable `report.md` (pass/fail per check with reason and screenshot name). Exit code 0 only if everything passed.
2. Checks (each a named function):
   - Navigation: every route renders a heading, sidebar/drawer navigation works, deep links (#/inbox etc.) work, back/forward.
   - Chat: welcome state; send a message (mock provider replies) and see a streamed assistant reply; status goes Thinking→Idle; avatar state changes; time separators; new chat create/rename/archive; Cmd/Ctrl+K switcher opens and navigates; "/" focuses composer; image attach control exists.
   - Status sheet / desktop rail opens, tabs switch with keyboard, Esc closes, focus returns.
   - Home: greeting, Today, Goals, Feed, Budget sections render or are hidden when empty; links navigate.
   - Reminders: create via natural language ("Remind me to buy milk tomorrow at 9am"), appears in the right section, open detail, cancel it.
   - Goals: create a goal with a category, toggle a milestone, progress updates, delete.
   - Ideas: accept one idea (becomes a reminder/task), dismiss one.
   - Feed: refresh/generate in mock mode returns items; thumbs up; Discuss opens chat with context.
   - Library: create a PDF artifact from an example, it appears, preview opens, download link returns 200 with application/pdf.
   - Inbox: open a message, Draft reply creates an approval; approve it in Approvals; it moves to done; decline flow on another.
   - Memory: search, open a person file, edit flow creates an approval (do not approve).
   - Skills: list, open, run in chat.
   - Timeline: entries exist after the above; Undo on an eligible item works.
   - Settings: avatar picker switches to each of the 6 characters (frames load, 200), name change persists after reload; appearance Light/Dark toggles (screenshot both); connectors list renders with gateway status; budget details page.
   - Responsiveness: no horizontal scroll at 390px on any screen (document.scrollingElement.scrollWidth <= innerWidth); no text overflow of header titles; tap targets >= 44px for buttons on mobile (report offenders).
   - Reduced motion: emulate prefers-reduced-motion and confirm avatar animations are off.
   - Optional live chat: if `--live-chat N` is given, send N short questions and record latency + cost from /api/budget delta (this is used against the real instance only).
3. `e2e/README.md` with how to run it, including starting a throwaway mock instance: `LITTLEMUSE_PROVIDER=mock LITTLEMUSE_DATA_DIR=/tmp/lmqa PORT=8090 .venv/bin/python -m littlemuse` after `python -m littlemuse.reset_demo --data-dir /tmp/lmqa --force` (make sure both commands support these flags/env; add them if missing, with tests).

Run `python -m py_compile e2e/run_qa.py`, pytest and vitest. Never start a server in the foreground; stop servers. Small logical commits (git user "Frank Zhu" <frankzhu94@gmail.com>). Do not push. Print a short summary.
