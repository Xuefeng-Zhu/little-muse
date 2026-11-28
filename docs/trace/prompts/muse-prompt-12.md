Avatar pass for "Little Muse" (littlemuse/static + a small backend setting). Frank wants: (1) a FLAT illustrated avatar (not the 3D plush photo), (2) ANIMATED like Meta's Muse app, where the character visibly reacts to what the agent is doing, and (3) users can REPLACE it with another avatar. Tests must stay green. Do not copy code from anywhere else.

Reference: ./.runs/ref/avatar-flat.png (the target flat look: cream hood with a soft scalloped fluffy edge around a round peach face, closed sleepy curved eyes, small smile, pink round cheeks, cream body; solid fills, no gradients). Also .runs/ref/boone-status.jpg for where the avatar appears.

1. Build the default avatar "Boone-ish plush" as a hand-written inline SVG component (viewBox 0 0 120 120) faithful to the reference, with named groups: body, hood, face, eyes-closed, eyes-open, mouth-smile, mouth-open, cheeks, laptop (hidden by default), zzz (hidden by default). Crisp at 28px through 160px. Replace the avatar-*.png usage everywhere (sidebar, chat header, status sheet, empty-chat welcome); keep the PNGs only as favicon/apple-touch-icon fallback.
2. Animation states driven by the existing real status (no fake states), via a data-state attribute on the avatar root and CSS keyframes (respect prefers-reduced-motion: then static):
   - idle: slow breathing (scale 1 to 1.02, 4s), occasional blink (eyes-open shown briefly between closed... i.e. eyes stay sleepy-closed, with a tiny nod every ~8s), soft floating "z" after 2 minutes idle.
   - thinking (model call in flight / streaming): eyes open, small head tilt back and forth, three dots bubble near the head.
   - working (tools, workers, automations running): eyes open looking down, the tiny laptop slides up into its hands and its "keys" twinkle; gentle typing bob.
   - happy (for 2.5s right after a reply finishes or an approval is accepted): mouth-open smile, little hop, then return to idle.
   - needs-you (approvals waiting): small wave/bounce every ~6s and a red dot badge.
   Transitions between states crossfade 200ms; the chat header, sidebar and status sheet avatars all reflect the same state.
3. Replaceable avatar: the pencil badge in the status sheet (and a "Avatar" row in Settings) opens an avatar picker sheet with:
   - 6 built-in flat SVG characters, each supporting the same states with the same group names: Boone (default plush), Cactus (green plush cactus in a pot), Dino (teal little dinosaur), Cat (orange cat), Bot (cream round robot), Cloud (white cloud). Keep them consistent in flat style and proportions.
   - A hood/accent color picker (6 swatches) applied via CSS variables.
   - "Upload photo": user uploads an image (png/jpg/webp, <=2MB, downscaled to 256px server-side or client-side), shown in the circle; uploaded images still animate with generic state effects (breathing scale, thinking ring pulse, working orbiting dot, happy hop).
   - Name field (default "Little Muse"), used in the header and welcome.
   Persist the choice server-side (e.g. GET/PUT /api/profile/avatar storing kind, character, color, name, and the uploaded file under data/), so it survives reloads; add tests for the endpoints and validation (type, size).
4. The agent can also change it: add an agent tool avatar_update(character?, color?, name?) so "change your avatar to a teal dinosaur named Rex" works (route through the normal tool loop; no approval needed since it only changes the app's own look). Test with MockEmber.
5. Verify: `.venv/bin/python -m pytest -q` green; boot with LITTLEMUSE_PROVIDER=mock explicitly (no live calls); fetch page and assets. Stop the server. Commit in small logical commits (git user "Frank Zhu" <frankzhu94@gmail.com>). Do not push. Print a short summary.
