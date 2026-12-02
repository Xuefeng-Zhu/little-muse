#!/usr/bin/env bash
# Deploy Little Muse to a Fly.io Sprite.
#
#   scripts/deploy_sprite.sh
#   LITTLEMUSE_SPRITE=my-muse LITTLEMUSE_SPRITE_ORG=my-org scripts/deploy_sprite.sh
#
# Steps:
#   1. Create the Sprite if it does not exist, and keep its URL auth on "sprite".
#   2. Upload the committed tree (git archive HEAD) and unpack it into
#      ~/littlemuse. Your data in ~/littlemuse/data is never touched.
#   3. Create or update the Python venv and install requirements.txt.
#   4. Write ~/littlemuse/run.sh and register it as the "littlemuse" service
#      on port 8080 (or restart it if it already exists).
#   5. Probe /api/health from inside the Sprite.
#
# Needs: the `sprite` CLI, signed in (`sprite login`), and git.
# Never put keys in the repo. Grant the Meta connector to the Sprite in the
# Fly dashboard, or put META_API_KEY=... in ~/.littlemuse.env on the Sprite.
set -euo pipefail

SPRITE="${LITTLEMUSE_SPRITE:-little-muse}"
ORG="${LITTLEMUSE_SPRITE_ORG:-}"
REMOTE=/home/sprite/littlemuse

org=()
[[ -n "$ORG" ]] && org=(-o "$ORG")

die() { echo "error: $*" >&2; exit 1; }
command -v sprite >/dev/null || die "the 'sprite' CLI is not on PATH (see https://docs.fly.io/sprites/quickstart)"
[[ "$SPRITE" =~ ^[a-z0-9][a-z0-9-]*$ ]] || die "Sprite names use lowercase letters, digits and hyphens"
cd "$(git rev-parse --show-toplevel)"

run() { sprite exec --http-post --no-stdin --no-port-forward "${org[@]}" -s "$SPRITE" -- bash -c "$1"; }

echo "==> Sprite '$SPRITE'"
if ! sprite list "${org[@]}" 2>/dev/null | grep -qw -- "$SPRITE"; then
  sprite create "${org[@]}" "$SPRITE" --skip-console
fi
sprite config update "${org[@]}" -s "$SPRITE" --url-auth sprite >/dev/null

echo "==> Uploading $(git rev-parse --short HEAD)"
tarball="$(mktemp -t littlemuse.XXXXXX.tar)"
trap 'rm -f "$tarball"' EXIT
git archive --format=tar HEAD -o "$tarball"
# --file uploads before the command runs. The trailing no-op can report a
# websocket error even after a good upload, so verify the file instead.
sprite exec --no-stdin "${org[@]}" -s "$SPRITE" --file "$tarball:/home/sprite/littlemuse-release.tar" -- true >/dev/null 2>&1 || true
size="$(wc -c < "$tarball" | tr -d ' ')"
run "[ \"\$(stat -c %s ~/littlemuse-release.tar 2>/dev/null)\" = $size ]" || die "upload failed; try again"

echo "==> Installing"
run "set -e
mkdir -p $REMOTE
tar -xf ~/littlemuse-release.tar -C $REMOTE && rm -f ~/littlemuse-release.tar
cd $REMOTE
[ -x .venv/bin/python ] || python3 -m venv .venv
.venv/bin/pip install -q --disable-pip-version-check -r requirements.txt
cat > run.sh <<'EOF'
#!/bin/bash
cd $REMOTE
set -a; [ -f /home/sprite/.littlemuse.env ] && . /home/sprite/.littlemuse.env; set +a
export HOST=0.0.0.0 PORT=8080
export LITTLEMUSE_PROVIDER=\${LITTLEMUSE_PROVIDER:-auto}
exec .venv/bin/python -m littlemuse
EOF
chmod +x run.sh
if sprite-env services get littlemuse >/dev/null 2>&1; then
  sprite-env services restart littlemuse >/dev/null
else
  sprite-env services create littlemuse --cmd $REMOTE/run.sh --dir $REMOTE --http-port 8080 --no-stream >/dev/null
fi"

echo "==> Health check"
for _ in $(seq 1 15); do
  if out="$(run 'curl --noproxy "*" -fsS --max-time 5 http://127.0.0.1:8080/api/health' 2>/dev/null)"; then
    echo "$out"
    echo "OK: open the Sprite from the Fly dashboard, or run: sprite url ${ORG:+-o $ORG }-s $SPRITE"
    exit 0
  fi
  sleep 2
done
die "/api/health did not answer. Check the service: sprite exec -s $SPRITE -- sprite-env services get littlemuse"
