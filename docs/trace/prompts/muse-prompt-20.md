Desktop-specific UI pass for the "Little Muse" React frontend (>=1024px). So far design work targeted the phone; desktop is a stretched phone layout. Current desktop screenshots: ./.runs/shots10/d-*.png (1280x820). Mobile must not regress (check m-*.png before/after). Tests (pytest, vitest incl. axe) stay green; rebuild and commit littlemuse/web. Do not copy code from anywhere else.

Problems seen on desktop:
- The top bar (avatar + "Little Muse / Idle") floats at a different x on every screen and duplicates the sidebar brand. 
- Page headers: title and "+" are far apart and not aligned to the content columns (e.g. Ideas title indented, + floating at far right; Reminders/Memory "+" detached from the list).
- Two-pane screens waste space: the list pane is narrow (~190-380px) and the detail pane shows a lonely "Select a … to view" for most of the screen (Library, Reminders, Memory, Inbox, Timeline, Skills). Library's segmented control spans both panes.
- Ideas carousel is wider than the list under it.
- Single-column screens (Home, Settings, Chat welcome) leave big empty side margins with nothing else useful.

Design for desktop (Muse web/Mac-like):
1. App frame: left sidebar 248px (brand + avatar with live status at the top of the sidebar, nav, chats list) and the main area. Remove the separate floating top bar on desktop; each screen owns its header. Keep the mobile top bar unchanged.
2. Screen header on desktop: a 64px bar inside the main area with title (22px/700) at left aligned with the content's left edge, subtitle inline in gray, actions grouped at the right edge of the content (not the window), a hairline bottom border, sticky.
3. Two-pane screens (Inbox, Library, Memory, Reminders, Skills, Timeline): list pane 360px with its own scroll and the screen's controls (search, segmented) inside it; detail pane fills the rest with max-width 760px content. Auto-select the first item on load so the detail pane is never empty; when the list is empty, the detail pane shows a helpful empty state with the primary action (e.g. Library: three example artifact cards to generate).
4. Home on desktop: a dashboard grid within max 1120px: left column (Today glance + Goals + Latest feed), right column 340px (avatar card with status and "Ask Little Muse" input that opens Chat with the text, Needs you, Budget ring card). 
5. Chat on desktop: centered column max 760px; a collapsible right rail (300px, toggle in header) showing the status sheet content (activity, scheduled, approvals) instead of a bottom sheet; the welcome state centers vertically.
6. Settings on desktop: two-column layout: section nav on the left (Little Muse, Model, Budget, Connectors, Appearance, Data) and the selected section on the right (max 680px).
7. Ideas on desktop: carousel becomes a 3-column grid of the same cards; "Your ideas" list below, both in the same max 960px container.
8. Feed on desktop: 2-column masonry/grid of cards within max 1040px.
9. Goals on desktop: list on left, selected goal detail on right (two-pane like the others).
10. Keyboard: Cmd/Ctrl+K quick switcher (screens + chats + memory files), "/" focuses the chat composer, Esc closes sheets/rails; up/down moves selection in two-pane lists. Keep axe clean.

Verify build, vitest, pytest; boot with LITTLEMUSE_PROVIDER=mock explicitly in the background with a timeout and fetch assets; never start a server in the foreground; stop servers. Small logical commits (git user "Frank Zhu" <frankzhu94@gmail.com>). Do not push. Print a short summary.
