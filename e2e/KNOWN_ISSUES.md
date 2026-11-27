# E2E QA — known issues

Current status: **all 64 checks pass** (`qa_local.sh` → `PASS 64 FAIL 0`, exit 0).

This file documents judgment calls made while getting the suite green, so
future maintainers don't re-litigate them.

## Owner memory edits write directly (no approval)

The Memory panel Save writes via `POST /api/memory/write` directly. The
approval gate (`memory_write` / `memory_remember` proposal cards) applies to
**agent and consolidation-initiated** writes (agent tool `memory_write`
→ `ApprovalStore.propose`; nightly consolidation → proposal cards —
"Memory never changes without approval" in `README.md` refers to that path).

The earlier suite version asserted a manual Save creates a pending
approval. That was a wrong assumption: both `MemoryScreen` and the Status
sheet implement direct owner writes, and making the owner's own Save button
only *propose* would leave edits unapplied. The check now asserts the real
contract:

- owner edit **persists** (read back via `GET /api/memory/file`), and
- the gated path **holds**: `POST /api/approvals` (`memory_write`) →
  `POST /api/approvals/{id}/approve` executes the write.

## `python -m littlemuse --help`

Used to start the server (hanging automated runs). `littlemuse/__main__.py`
now parses `--help`/`--host`/`--port` with argparse and prints usage
without serving.

## Test-suite notes for future editors

- Per-action timeout is 8s (`ACTION_TIMEOUT` + `page.set_default_timeout`);
  only live-chat waits longer.
- Screens render desktop + mobile trees in the DOM; always scope to the
  open dialog/pane or use `first_visible()` for duplicates (Save, Edit,
  milestone inputs, Goals `h1` vs `h2` — use `level=1`).
- Mobile hides the settings nav (stacked sections) and the sidebar is
  off-canvas: use `open_settings_section` / `close_drawer`.
- The chat kebab is hover-revealed on desktop (`display:none` until
  hover/focus); always hover the row first.
