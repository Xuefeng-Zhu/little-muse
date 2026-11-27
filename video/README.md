# Little Muse — product demo video

A ~2:00 marketing demo video built with [Remotion](https://www.remotion.dev) (React) + TypeScript. Rendered at 1920×1080, 30fps, H.264 + AAC, with the "Happy Whistling Ukulele" track (CC0, Rafael Krux) as the score.

## Scenes

Nine scene components under `src/scenes/` share a theme (`src/theme.ts`: cream background, pastel blobs, Nunito headlines + Inter body, brand blue #0866FF), device frames (`src/components/Devices.tsx`), characters (`src/components/Character.tsx`), and chips/sparkles (`src/components/Chip.tsx`). `src/LittleMuseDemo.tsx` sequences them on 112-frame (4-bar) boundaries aligned to the 129 BPM track (a bar ≈ 56 frames).

| Scene | Frames | Content |
| --- | --- | --- |
| Cold open | 0–224 | Boone wakes up; title |
| Problem | 224–504 | Family-chaos cards |
| Chat | 504–1120 | Real live-chat screenshots in a phone frame |
| Crew | 1120–1568 | Six characters + Boone's four states |
| Works for you | 1568–2016 | Status sheet: Activity, Approvals, Connectors |
| Montage | 2016–2464 | Home, Discover, Goals on phone |
| Desktop | 2464–2856 | Laptop frame: Home dashboard, chat with rail |
| Built on Muse Ember | 2856–3304 | Animated stat cards |
| Outro | 3304–3696 | All six characters, tagline, hackathon credit |

## Assets

`public/` holds the music (`music.mp3`), the 24 character stills (`avatars/*-{idle,thinking,happy,working}-384.webp`, copied from the app), real live-chat screenshots (`chat/`), and fresh app screenshots captured from a local mock instance with Playwright (`shots/`).

## Render

Remotion needs Chrome headless shell. If you already have a browser binary, point:

```
--browser-executable=/path/to/chrome-headless-shell
```

and set `LD_LIBRARY_PATH` to your Chrome libs. Then:

```bash
cd video
npm install
npx remotion still LittleMuseDemo out/stills/scene-1.png --frame=100   # preview a still
npm run render   # full render to out/little-muse-demo.mp4
```

`video/out/` and `video/node_modules/` are gitignored; only source is committed.
