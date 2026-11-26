#!/usr/bin/env bash
# Deploy Little Muse to a Fly Sprite (M4 prep — do not run without intending to deploy).
#
#   LITTLEMUSE_SPRITE=little-muse ./scripts/deploy_sprite.sh
#
# What it does:
# 1. Creates the Sprite (name from LITTLEMUSE_SPRITE, default little-muse)
#    with the `sprite` CLI if it does not exist yet.
# 2. Uploads the app (littlemuse/, requirements.txt, README) and installs
#    deps into a venv under /home/sprite/littlemuse.
# 3. Starts the app as a service on port 8080 (`python -m littlemuse`,
#    HOST=0.0.0.0 PORT=8080).
# 4. Probes /api/health until it answers. The app is mock by default
#    (no META_API_KEY); pass env through `sprite env` to run live.
#
# Requires the `sprite` CLI on PATH and a Fly authenticated session
# (`sprite auth login`). Never commit META_API_KEY; set it with
# `sprite env set META_API_KEY=...` on the Sprite instead.
set -euo pipefail

SPRITE="${LITTLEMUSE_SPRITE:-little-muse}"
PORT="${LITTLEMUSE_PORT:-8080}"
REMOTE_DIR="/home/sprite/littlemuse"

if ! command -v sprite >/dev/null 2>&1; then
  echo "error: the 'sprite' CLI is not on PATH (install it, then run: sprite auth login)" >&2
  exit 1
fi

# 1. Create (or reuse) the Sprite.
if ! sprite list 2>/dev/null | grep -qw "$SPRITE"; then
  sprite create "$SPRITE"
fi

# 2. Upload + install. `sprite exec` runs a command on the Sprite.
sprite exec "$SPRITE" "mkdir -p $REMOTE_DIR"
tar -cf - littlemuse requirements.txt README.md docs 2>/dev/null | \
  sprite exec "$SPRITE" "tar -xf - -C $REMOTE_DIR" || {
    echo "Tar upload failed. Sync the same files with: sprite sync $SPRITE ./ $REMOTE_DIR/" >&2
    exit 1
  }
sprite exec "$SPRITE" "cd $REMOTE_DIR && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt"

# 3. Run as the service on PORT. Sprite services survive via the sprite
#    daemon; this starts the app in the background and is safe to re-run.
sprite exec "$SPRITE" "cd $REMOTE_DIR && (command -v setsid >/dev/null && setsid -f env HOST=0.0.0.0 PORT=$PORT LITTLEMUSE_PROVIDER=\${LITTLEMUSE_PROVIDER:-mock} .venv/bin/python -m littlemuse </dev/null >>/tmp/littlemuse.log 2>&1 || nohup env HOST=0.0.0.0 PORT=$PORT LITTLEMUSE_PROVIDER=\${LITTLEMUSE_PROVIDER:-mock} .venv/bin/python -m littlemuse </dev/null >>/tmp/littlemuse.log 2>&1)"

# 4. Probe /api/health (mock by default: zero spend).
for i in 1 2 3 4 5 6 7 8 9 10; do
  if sprite exec "$SPRITE" "curl -sf http://127.0.0.1:$PORT/api/health >/dev/null"; then
    echo "OK: http://127.0.0.1:$PORT/api/health on Sprite '$SPRITE'"
    sprite exec "$SPRITE" "curl -s http://127.0.0.1:$PORT/api/health; echo"
    exit 0
  fi
  sleep 2
done

echo "error: /api/health did not answer on Sprite '$SPRITE' (see /tmp/littlemuse.log there)" >&2
sprite exec "$SPRITE" "tail -n 50 /tmp/littlemuse.log" || true
exit 1
