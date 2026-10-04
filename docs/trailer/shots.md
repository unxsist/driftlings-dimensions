# The trailer: shot list

Two cuts of the same footage, all of it the game itself on the ultra preset, rendered frame by
frame at 1920×1080, 60 fps:

- `driftlings-trailer.mp4`: the main cut, 80.5 s.
- `driftlings-trailer-30s.mp4`: the 30-second cut for sharing.
- `poster.jpg`: the logo settling over the portal, with the friends from the campfire below it.
- `contact.jpg`: one frame per shot of the main cut, with its time.

The videos are not committed (`.gitignore`). Re-render them as described under "How to re-render"
below.

## The story

The music is the game's own (`packages/audio`), rendered offline. The opening is the main menu's
title theme (66 bpm, four bars). Then the Meadow theme comes in (92 bpm), and every cut from the
skill beats on lands on its bar lines. The triumph stem rises for the homecoming. The game's own
sounds come in where the picture has them: planks, the bash, a signpost, the prism, the warp, the
tide, the lanterns, every Driftling home and the win.

| # | Shot | Time (main) | Where | What happens |
|---|---|---|---|---|
| 1 | `a1-dawn` | 0:00.0–0:05.5 | Title island (menu) | Fade up from black at first light (time of day 0.05 to 0.16). A slow dolly in over the island to the campfire glade. |
| 2 | `a2-campfire` | 0:05.5–0:09.1 | Title island | The friends round the fire, the portal glowing behind them. Card: **"Every Driftling needs a way home"**. |
| 3 | `a3-portal` | 0:09.1–0:14.5 | Title island | A friend turns from the fire to look up at the portal. **The logo** settles over it, with a star chime. |
| 4 | `b1-builder` | 0:14.5–0:17.2 | Mind the Gap (1st gap, tick 520) | Card: **"Guide them"**. A builder lays planks over the gap. |
| 5 | `b2-basher` | 0:17.2–0:19.8 | Glimmer Mine (tick 1470) | A basher breaks out through the crystal wall, lamp first. |
| 6 | `b3-climber` | 0:19.8–0:22.4 | Up and Over (tick 1450) | Climbers go up the cliff face on their ropes. |
| 7 | `b4-kite` | 0:22.4–0:25.0 | Kite Hill (tick 760) | A kite-bearer rides the updraft up to the temple ledge. |
| 8 | `b5-guide` | 0:25.0–0:27.6 | First Steps (tick 600) | A guide plants a signpost on its stump at the fork. |
| 9 | `c1-windmill` | 0:27.6–0:30.2 | Mind the Gap, time of day 0.42 | Card: **"Through every world"**. A Meadow morning: the windmill turning and a rabbit popping out of its burrow (cued). |
| 10 | `c1-ducks` | 0:30.2–0:31.5 | Lantern Terraces, 0.45 | The duck family on the brook, frogs on the lily pads, a dragonfly. |
| 11 | `d1-felt` | 0:31.5–0:32.8 | Title island | A close look: felt fibres on a Driftling among the bellflowers. |
| 12 | `c2-prism` | 0:32.8–0:35.4 | Prism Hall (tick 950) | The Crystal Caverns: a prism is set down, the beam bends and the crystal door lights. |
| 13 | `c2-warp` | 0:35.4–0:36.7 | Rune Hollow (tick 880) | A Driftling warps away from a rune stone. |
| 14 | `d3-waterfall` | 0:36.7–0:38.0 | Title island, 0.35 | A close look: the brook spilling off the island's rim into the mist. |
| 15 | `c3-whale` | 0:38.0–0:41.9 | Windward Spire | The Cloud Sea: the sky whale (cued, then 36 s of its pass run fast) glides past the far isles. |
| 16 | `d5-farisles` | 0:41.9–0:43.2 | Kite Hill | A close look: the far isles in their mist. |
| 17 | `c4-tide` | 0:43.2–0:45.8 | Cove: Low Tide, 0.17 (tick 2150) | Coral Cove at sunset: the tide washes in over the crossing and carries a Driftling back. |
| 18 | `d4-spirit` | 0:45.8–0:48.5 | Glowcap Village (tick 1350) | A close look: a lantern-bearer wakes the spirit-glass bridge. |
| 19 | `c5-village` | 0:48.5–0:51.1 | Moonlit Spires (tick 4500) | The Mushroom village by moonlight: glowing caps, paper lanterns, fireflies. |
| 20 | `g1-galaxy` | 0:51.1–0:56.3 | Galaxy (16 levels done) | A flight across the cloud sea from the Meadow to the Cloud Sea ruins, golden threads joining the shrines. |
| 21 | `e1-home` | 0:56.3–1:00.2 | Glowcap Village (release rate 99, tick 2700) | Card: **"…and bring them home"**. The crowd comes home to the lantern tree together. |
| 22 | `e2-finish` | 1:00.2–1:05.4 | Glowcap Village (tick 4440) | The last Driftling home, the win, and the results card ("Everyone's home!", three stars, confetti). |
| 23 | `f1-create` | 1:05.4–1:10.6 | Create | Card: **"Make your own islands"**. A new path is drawn out across an island in the editor. |
| 24 | `f2-hub` | 1:10.6–1:14.5 | Community hub | Card: **"Share them"**. The community islands, then the Leaderboards tab. |
| 25 | `f3-end` | 1:14.5–1:20.5 | Title island, 0.24 | End card: the logo, **driftlings.example**, "Play in your browser". Fade out. |

`b2b-bomber` (Knock and Dig, a bomber blasting the crumbly wall) is rendered too, but it isn't in
either cut.

The 30-second cut uses shots 2, 3, 4, 7, 9, 12, 15, 19, 21, 22 and 25 on the Meadow theme alone.
Its timings are in `MAIN` and `SHORT` in `scripts/trailer/edit.mjs`.

The hub shot answers the hub's own network calls in the page (`scripts/trailer/hubmock.mjs`), so
it needs no API running. Its islands, authors and plays are the project's sample community (from
`scripts/seed-community.mjs`), and its thumbnails are stills of those levels.

## How it's made

- **Cinematic mode** (`?cinema`, `apps/game/src/v2/cinema/`) works on the menu, play, galaxy and
  Create pages, and on the hub.
  - It hides the page's UI. `?cinema=ui` keeps the UI (used for Create and the hub).
  - It flies the camera rig along keyframes: target, yaw, pitch, distance, field of view, zoom
    and the tilt-shift band. The camera follows a Catmull-Rom curve, eased in and out as a whole.
  - It lays the title cards over the picture in the game's felt and wood, and shows a pointer for
    the UI shots.
  - It moves the time of day and cues the critters' moments (the whale, a rabbit at a spot).
  - None of it runs without the flag.
- **The virtual clock** (`scripts/trailer/clock.js`) is injected before the page loads. Once the
  game is up, the clock freezes `performance.now`, `Date.now`, `requestAnimationFrame`, the
  timers and CSS animations. Each output frame then advances exactly 1/60 s: sim ticks, mixers,
  shader time, critters and cards. The frame is taken straight from the compositor, so the HTML
  cards are in it.
- Each level plays its own `solution`. A shot fast-forwards to its tick, then lets the camera
  settle (the TAA history settles) before it records.

## How to re-render

With the game's dev server on port 5202 (`cd apps/game && npx vite --port 5202`):

```bash
OUT=/tmp/driftlings-trailer
node scripts/trailer/survey.mjs $OUT/survey first-steps mind-the-gap brookside-stroll glimmer-mine three-hollows geode-deeps updraft-steps temple-of-winds lantern-glade moonlit-spires   # needs studio.mjs running; stills for the hub's thumbnails
node scripts/trailer/render.mjs --scout --out $OUT all   # first, middle and last frames of every shot, to check framing
node scripts/trailer/render.mjs --out $OUT all           # every shot, ~10 min on an M-series Mac (27 shots, 6954 frames)
node scripts/trailer/render.mjs --out $OUT c3-whale      # or just one
node scripts/trailer/edit.mjs all --out $OUT             # soundtrack, cut, loudness (−14 LUFS), encode (~5 min)
node scripts/trailer/contact.mjs --out $OUT              # contact sheet and poster
```

To try angles live, use `scripts/trailer/studio.mjs`: a headless browser behind a small HTTP
server, with open, run, step and shot commands. The `scripts/trailer/page/*.js` helpers find
when and where things happen in a level's solution.

Render times on this machine (Apple Silicon, ultra preset):

- Shots: about 90 ms a frame including page loads, so ~10 min for all of them.
- The soundtrack renders in ~45 s.
- Cutting and encoding take ~4 min (main) and ~1.5 min (30 s).
