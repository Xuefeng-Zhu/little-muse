Close feature gaps in Little Muse (part 2: chat history). Tests with fakes only, no live calls. Ember rules unchanged. Do not copy code from anywhere else.

1. Long chats: the chat loads the latest 30 messages and fetches older ones when scrolled to the top (`GET /api/chats/{id}/messages?before=<id>&limit=30`), keeping scroll position; a small "Loading earlier messages" row.
Verify pytest, vitest, npm run build (commit littlemuse/web), and `./.runs/qa_local.sh` still FAIL 0 (add mock checks for older-message loading). Never start a server in the foreground; stop anything you start. Small commits (git user "Frank Zhu" <frankzhu94@gmail.com>). Do not push. Print a short summary.

Cost discipline (Frank asked to watch spend): keep each request small — read only the files you need (use grep/sed ranges, not whole large files), avoid re-reading big files, no full test-suite reruns after every tiny change (run targeted tests, then the full suite once at the end), and keep the e2e full run to at most 2 times.
