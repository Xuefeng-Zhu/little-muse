You are polishing the "Little Muse" web UI (littlemuse/static/index.html, app.css, app.js) to look as refined as Meta's Muse app. Backend behavior must not change; all tests must stay green. Do not copy code from anywhere else.

First look at: Muse reference screenshots ./.runs/ref/status.png, goals.png, ideas.png; and screenshots of the CURRENT app in ./.runs/shots1/ (m-* = iPhone 390px, d-* = desktop 1280px; chat, status panel, feed, ideas, goals, library, inbox, settings, home). Frank's verdict: "much better, but not refined enough". Fix these concrete problems and anything else you see that falls short of Muse's polish:

Chat (most important screen):
- The composer must be pinned to the bottom of the viewport (sticky footer with safe-area padding, subtle top fade), with messages scrolling above it. Right now it floats under the first message, and the "📎 Image" link dangles below it. Put attach (+), the input, mic, and send in one clean pill row; no stray link.
- Remove the big "Chat" page title on the chat screen; the agent header IS the header. Make the header compact and centered like Muse: small avatar (40-44px) + name + one-line status, sticky at top with a translucent blurred background (backdrop-filter) and a hairline bottom border. Tapping it opens the status panel.
- Center the conversation in a max ~720px column on desktop. Bubbles: max-width 78%, 18-20px radius with the tail-side corner smaller (6px), 15-16px text, comfortable padding (10px 14px), 2-4px gap between consecutive bubbles of the same sender and 12-16px between senders, small day/time separators. Cost receipt as a tiny 12px muted text under assistant bubbles, not a box.
- Status line must reflect real state (Idle / Thinking… / Running N tasks / N approvals waiting) and animate subtly while working (pulsing dot). Not a hard-coded "Checking reminders…" with an alarm emoji.
- Typing indicator (three bouncing dots bubble) while streaming.

Avatar: redesign the inline SVG avatar to be genuinely cute and well-drawn (soft round face, big friendly eyes with highlights, rosy cheeks, curly hair, cozy knit scarf, peach circular background), clean at 40px and 96px. No crude shapes.

Navigation:
- Mobile: the hamburger button should be a borderless 40px icon button (not a black boxed glyph). Drawer slides in with a dimmed backdrop.
- Desktop sidebar: 260px, light gray (#F5F5F7) with the app name/logo at top, nav rows 36px with 18px line icons, 8px radius active pill; hide nav items that duplicate (keep Home, Chat, Feed, Ideas, Goals, Library, then a divider, Timeline, Reminders, Inbox, Memory, Skills; Budget lives inside Settings). Badges only when count > 0, gray-blue not red.
- Side chats section: list of chats as rows with a "+" icon button in the section header; rename/archive in a row's "…" menu, not big buttons; no raw input box always showing (inline input appears only when creating).

Status panel: bottom sheet on mobile (drag handle, slides up), centered card on desktop. Segmented control with 4 correct line icons (list, shield-check, clock-history, fingerprint). Activity rows like the reference: 40px light-gray rounded icon tile, bold title, gray detail, time; the stop button only on a running item. Empty state: centered small icon + "Nothing running right now".

Goals: match goals.png closely: section headers with dot badge ("Tracking" green, "Goals" blue), rows with a rounded checkbox, bold title, single-line gray subtitle (latest progress), "…" menu on the right; milestones hidden behind tapping a goal (expand inline with small checkbox list, not pill buttons); a subtle thin progress bar; "Show N more" row. No big outlined buttons.

Ideas/Feed/Library/Inbox/Settings: consistent 16px radius cards on white, 1px #EDEDF0 border or soft shadow (not both), 16-20px padding, compact pill buttons (32px high, 14px text), primary in #0866FF, secondary as gray fill (#F0F0F2) with no border. Feed cards: thumbs up/down/Discuss as small icon buttons in a row. Ideas: horizontally scrollable "You can…" suggestion cards, then category tiles in a grid. Settings: iOS grouped-list rows with chevrons; budget usage card at top with a slim bar.

Global: an 8px spacing scale, consistent 600 weight for titles and 400/500 for body, letter-spacing -0.01em on titles, line icons all from one consistent inline SVG set (1.75px stroke, round caps), no emoji used as UI icons except in Ideas tiles, smooth 160ms transitions, no layout shift, focus-visible rings, and dark mode equally refined.

Verify: `.venv/bin/python -m pytest -q` must pass; boot with LITTLEMUSE_PROVIDER=mock set explicitly (the env holds a real key; make no live calls), fetch page + assets, and exercise the JS paths you touched over HTTP. Stop the server before finishing. Commit in small logical commits (git user "Frank Zhu" <frankzhu94@gmail.com>). Do not push. Print a short summary.
