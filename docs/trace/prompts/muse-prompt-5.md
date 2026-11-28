You are continuing "Little Muse" in this repo. Frank says the current web UI is ugly. Your only job this run: a full visual redesign of littlemuse/static (you may split index.html into index.html + app.css + app.js). Keep every existing feature, endpoint call, and element the tests rely on working; do not change backend behavior. Do not copy code from anywhere else.

Design direction (commit to it, be distinctive, not generic AI-dashboard):
- Feel: a calm, premium personal-life app, like a well-made iOS app crossed with a paper notebook. Warm, quiet, confident.
- Layout: left sidebar on desktop (logo "Little Muse" wordmark + nav: Home, Chat, Timeline, Artifacts, Reminders, Inbox, Memory, Skills, Settings, with simple inline SVG icons and badge counts for Inbox/approvals); bottom tab bar on mobile (5 primary tabs + More). Content max-width ~880px, generous whitespace.
- Type: system UI stack for body (-apple-system, "SF Pro Text", Inter, sans-serif), an elegant serif for headings ("Iowan Old Style", "Charter", Georgia, serif). Clear scale: 28/20/16/14/12. Line-height 1.5.
- Color: off-white paper background (#FBF8F3), surfaces #FFFFFF with 1px hairline borders (#ECE6DC) and very soft shadows, ink text #1F1B16, muted #7A7167, one accent (deep ember orange #D9572B) used sparingly for primary buttons, active nav, and the budget gauge; success sage #5E8C6A, warning amber. Full dark mode via prefers-color-scheme (warm charcoal #1A1714, surfaces #24201C).
- Components: 12-16px radius cards, pill buttons, segmented controls, subtle hover/press states, focus rings, skeleton loaders, friendly empty states with one-line copy, toasts for actions. No harsh borders, no default browser form styles, no tables without styling.
- Chat: centered conversation column, user bubbles right (accent-tinted), assistant replies as plain text blocks with markdown rendering (headings, lists, code, links), a small muted cost receipt chip under each answer ("$0.0004 · 82% cached"), streaming cursor, worker progress as compact chips, composer pinned at bottom with rounded input, attach-image and mic buttons, send button; side chats listed in a collapsible panel.
- Home: greeting with date, the one-line briefing as a serif pull-quote, cards grid: Today (reminders/tasks), Approvals waiting, Goals with progress bars, Feed items, Budget ring gauge (spent / $10, runway days).
- Approvals/Inbox: cards with clear Approve (accent) / Edit / Decline actions. Timeline: vertical line with dots and timestamps, Undo button on eligible items. Budget/Settings: ring gauge, per-feature bars, connector list with status pills.
- Read-only banner at 100% budget as a calm amber bar.
- Accessible: semantic HTML, aria labels, contrast AA, keyboard nav.

Verify: run the test suite (`.venv/bin/python -m pytest -q`, must stay all green) and boot the app with LITTLEMUSE_PROVIDER=mock explicitly (the env has a real key; make no live calls) to check every page loads without JS errors (fetch the HTML/JS and check endpoints respond). Stop the server before finishing.

Commit in small logical commits (git user "Frank Zhu" <frankzhu94@gmail.com>). Do not push. Print a short summary at the end.
