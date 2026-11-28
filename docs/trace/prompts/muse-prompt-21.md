Fix and restructure the "Little Muse" React frontend (frontend/, build to littlemuse/web). Do not copy code from anywhere else. Tests (pytest, vitest incl. axe) stay green; update tests for the new navigation.

Fix these bugs Frank found on a real iPhone Frank found on a real iPhone (Safari, 390pt wide; screenshot ./.runs/ref/bug-composer-iphone.jpg):
A. Chat composer: the round send button sticks out past the composer pill's right edge. The composer must be one flex row inside the pill: [+] [input flex:1 min-width:0] [mic] [send 36px], all vertically centered, 8px gaps, pill padding 6px, nothing overflowing at 320-430px widths; send button light gray when empty, blue when there is text.
B. Chat welcome: the big avatar is clipped under the sticky header (top cut off). The welcome block must sit fully below the header with safe-area insets (env(safe-area-inset-*)), vertically centered in the remaining space above the composer, and the page must account for iOS Safari dynamic toolbars (use 100dvh, not 100vh).
C. Mobile drawer (screenshot .runs/ref/bug-drawer-iphone.jpg): the header's hamburger icon is drawn on top of the drawer's avatar (z-index/stacking: the drawer and its scrim must cover the header; hide or move the hamburger while the drawer is open), the drawer has no close button (add an X at top-right 44px, plus tap-scrim and swipe-left to close, Esc on desktop), and the drawer content is cut off at the bottom (Chats list unreachable): the drawer must be height 100dvh with safe-area padding and its own vertical scroll; nav rows can be 44px instead of 56px so more fits.
D. Simplify navigation (Frank: the menu has too many items). Reduce the 12 nav items to 5 plus Settings, following the Muse app where operational things live in the agent's status sheet:
   - Nav: Home, Chat, Discover (Feed and Ideas as two tabs), Goals, Library; Settings pinned at the bottom of the sidebar/drawer next to the user's avatar.
   - The agent status sheet (mobile) / right rail (desktop), opened by tapping the agent avatar/name in the header, has the 5 tabs from the Boone reference: Activity (today's activity + Timeline with undo), Approvals (inbox approvals waiting), Connections (connectors), Memory (memory browser), Inbox (demo mailbox). Reminders/automations show as the "N scheduled tasks" section inside Activity with create/cancel.
   - Skills move into Settings ("Skills" row -> list/detail).
   - Keep every old hash route working as a redirect to its new home (e.g. #/reminders opens the status sheet on Activity scrolled to scheduled tasks; #/inbox opens the Inbox tab) so nothing is lost; Cmd+K switcher still finds everything.
   - The drawer then fits on one screen with Chats visible.



Verify build, vitest, pytest; any boot check uses LITTLEMUSE_PROVIDER=mock in the background with a timeout and is stopped; never start a server in the foreground. Small logical commits (git user "Frank Zhu" <frankzhu94@gmail.com>), commit rebuilt littlemuse/web. Do not push. Print a short summary.
