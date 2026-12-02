# Deploy Little Muse to a Fly Sprite

Little Muse runs as a single FastAPI process on a [Fly.io Sprite](https://docs.fly.io/sprites/). The React UI is committed prebuilt in `littlemuse/web/`, so the Sprite needs only Python. Your data lives in `~/littlemuse/data` on the Sprite and survives redeploys.

## Deploy your own (GitHub Actions)

1. Fork this repo and enable workflows in your fork's **Actions** tab.
2. In the Fly dashboard, create a Sprites access token for your organization. In your fork, open **Settings → Secrets and variables → Actions** and save it as the `SPRITES_TOKEN` repository secret.
3. Open **Actions → Deploy to my Sprite → Run workflow**. Keep `little-muse` or enter your own Sprite name. The optional `org` input takes a Fly organization slug (or set the `LITTLEMUSE_SPRITE_ORG` repository variable). The workflow creates or reuses the Sprite, keeps its URL authentication on **Sprite**, deploys the current commit, and checks `/api/health`. [Workflow](../.github/workflows/deploy-my-sprite.yml)
4. In the Fly dashboard, open **Sprites → Connectors**, add the **Meta** connector, and grant it to your Sprite. Little Muse finds it on its own; no key goes on the Sprite.
5. Open the Sprite's URL. **Settings** shows the active provider (`gateway`, `real`, or `mock`).

## Deploy from the CLI

Install the Sprites CLI and sign in. [Sprites quickstart](https://docs.fly.io/sprites/quickstart)

```sh
sprite login
scripts/deploy_sprite.sh                                  # Sprite "little-muse"
LITTLEMUSE_SPRITE=my-muse LITTLEMUSE_SPRITE_ORG=my-org scripts/deploy_sprite.sh
```

The script deploys the committed tree (`git archive HEAD`), so commit first. It:

1. creates the Sprite if needed and sets URL authentication to **Sprite**;
2. uploads the release and unpacks it into `~/littlemuse`, leaving `data/` alone;
3. creates `~/littlemuse/.venv` if missing and installs `requirements.txt`;
4. writes `~/littlemuse/run.sh` and registers it as the `littlemuse` service on port 8080, or restarts the service if it exists;
5. probes `http://127.0.0.1:8080/api/health` from inside the Sprite.

Useful commands afterwards:

```sh
sprite url -s little-muse                                                  # the app URL
sprite exec -s little-muse -- sprite-env services get littlemuse           # service state
sprite exec -s little-muse -- sprite-env services restart littlemuse
sprite exec -s little-muse -- curl -s http://127.0.0.1:8080/api/health
```

## Model access

`LITTLEMUSE_PROVIDER=auto` (the default in `run.sh`) picks the first that works:

1. **Fly gateway Meta connector**: discovered from inside the Sprite, so the key never touches the app.
2. **`META_API_KEY`**: put `META_API_KEY=...` in `/home/sprite/.littlemuse.env` on the Sprite, then restart the service.
3. **Mock**: offline, zero spend. Force it with `LITTLEMUSE_PROVIDER=mock`.

The model is always `muse-ember-1.0`.

## Settings

Put any of these in `/home/sprite/.littlemuse.env` (one `KEY=value` per line) and restart the service.

| Variable | Default | Meaning |
|---|---|---|
| `LITTLEMUSE_PROVIDER` | `auto` | `auto`, `gateway`, `real`, or `mock` |
| `META_API_KEY` | (none) | Meta Model API key, if you don't use the gateway |
| `LITTLEMUSE_EMBER_ONLY` | `0` | `1` turns off connectors that use other AI models (Pinecone, Exa, Vocal Bridge, Whisper) and hides voice |
| `LITTLEMUSE_PER_TURN_CAP` | `0.01` | Max estimated USD per chat turn |
| `LITTLEMUSE_DAILY_CAP` | `1.0` | Max USD per day |
| `LITTLEMUSE_HARD_STOP` | `8.0` | Ledger total at which live calls stop |
| `LITTLEMUSE_ABS_CAP` | `10.0` | Absolute budget ceiling |
| `LITTLEMUSE_WEB_SEARCH` | `false` | Ember web search for the Discover feed |
| `LITTLEMUSE_DATA_DIR` | `data` | Where chats, memory, files, and the ledger live |

## Connectors

Grant any of these to the Sprite under **Sprites → Connectors**: Browserbase (live browsing), AgentMail (its own inbox), Box, Pinecone, Exa, Vocal Bridge, Hugging Face (Whisper). Each one switches on when it is granted. See [Connectors](../README.md#connectors).

## Demo data

To load the fictional Lin family demo (this clears chats and the ledger, after making a backup):

```sh
sprite exec -s little-muse -- bash -c 'cd ~/littlemuse && .venv/bin/python -m littlemuse.reset_demo --force'
sprite exec -s little-muse -- sprite-env services restart littlemuse
```
