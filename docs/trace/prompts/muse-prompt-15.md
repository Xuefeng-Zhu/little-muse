Migrate the "Little Muse" web frontend to React (part 2 of 2). Part 1 is done in frontend/ (Vite + React + TS, shell, components, avatar, status store/sheet, Chat, Settings; build output committed in littlemuse/web). Read frontend/src first and reuse its components (Container, PageHeader, Card, Row, Pill, SegmentedControl, Sheet, Toast, Skeleton, EmptyState). Backend API unchanged. Do not copy code from anywhere else.

Port every remaining screen from the old vanilla frontend (littlemuse/static/app.js + index.html are the behavior reference; screenshots of the old look in ./.runs/shots7/; Muse refs in .runs/ref/) with full functionality, replacing the "Coming soon" placeholders:
- Home (briefing pull-quote, Today reminders/tasks, approvals waiting, goals with progress, feed items, budget card, quick actions; 1 column mobile / 2 equal columns desktop)
- Feed (prompt field + generate, items with thumbs up/down + Discuss -> opens Chat with the item)
- Ideas ("You can…" scroll-snap carousel, Your ideas list with Accept/Dismiss)
- Goals (Tracking/Goals sections with dot badges, checkbox rows, expandable milestones, progress, + New goal)
- Library (Artifacts | Media segmented; new artifact form; created list with preview and download; Media = uploaded images)
- Timeline (vertical timeline with Undo on eligible items)
- Reminders (list, create, cancel, recurring and automations)
- Inbox (flat message cards, approvals: approve/edit/decline)
- Memory (browse USER/people/places/topics/daily, view and edit with approval where the old app required it)
- Skills (list, view, create, edit, delete)
- Budget details (per-feature bars, cache hit, runway), reachable from Settings
- Ask-my-files upload/search wherever the old app had it.

Also: every route deep-linkable via hash (#/home, #/feed, …); expose `window.__lmGo(route)` for screenshot automation; consistent 720px container and spacing on all screens; dark mode; empty and loading states; no developer captions.

When everything is ported and matches the old behavior, delete the old littlemuse/static/index.html, app.js, app.css, avatar.js (keep /static/avatars/* and avatar PNGs, which React uses), and remove the old fallback path in app.py only if littlemuse/web is always present (keep a minimal error message otherwise). Update Python tests that relied on the old static page.

Quality: TypeScript strict, ESLint clean, `npm run build` succeeds and output is committed to littlemuse/web, Vitest tests pass, `.venv/bin/python -m pytest -q` green. Boot with LITTLEMUSE_PROVIDER=mock explicitly in the background with a timeout and fetch every route's assets; never run anything that starts a server in the foreground; stop servers. Commit in small logical commits (git user "Frank Zhu" <frankzhu94@gmail.com>). Do not push. Print a short summary.
