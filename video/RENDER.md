# Little Muse — demo video render

1920×1080, 30fps, 3696 frames (~123s, matches `public/music.mp3`). Scenes are
sequence-aligned to 112-frame boundaries at 129 BPM (see `src/LittleMuseDemo.tsx`).

## Full render

Run from the `video/` directory on this machine (Chrome headless shell + its
libs live under `/workspace/tools/`):

```bash
cd /workspace/projects/64db5141-b657-4500-8100-1fb6c8149f8f/little-muse/video
export LD_LIBRARY_PATH=$(find /workspace/tools/chromelibs -name "*.so*" -printf "%h\n" | sort -u | tr '\n' ':')
npx remotion render LittleMuseDemo out/little-muse-demo.mp4 \
  --codec=h264 --crf=18 --concurrency=2 --gl=swangle \
  --browser-executable=/workspace/tools/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux-arm64/chrome-headless-shell
```

- `--codec=h264 --crf=18` → H.264 video; AAC audio is muxed from the music
  track automatically.
- `--gl=swangle` → software GL, required in this container.

## Frame previews (no full render)

```bash
npx remotion still LittleMuseDemo out/stills/frame-700.png \
  --frame=700 --gl=swangle \
  --browser-executable=/workspace/tools/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux-arm64/chrome-headless-shell
```

Stills for every scene live in `out/stills/` (`frame-{n}.png`).

## Note: render to /tmp, then copy

The workspace filesystem (JuiceFS) fails Remotion's final faststart pass ("Error writing trailer: Input/output error"). Render to `/tmp/little-muse-demo.mp4` and copy the file into `out/` afterwards. If a render already died at that step, the full encode is in `/tmp/remotion-*/remotion-stitch-temp-dir/fast-start-intermediate.remotion-in-progress`. Remux it with `ffmpeg -i <that> -c copy -movflags +faststart /tmp/little-muse-demo.mp4`.
