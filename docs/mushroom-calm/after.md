# Mushroom Forest, calm pass: after

The Mushroom Forest is still a night world, but now a calm, moonlit one: the island is lit by a
high silver moon, its paths are pale ribbons the Driftlings walk on, the glow is an accent
(lanterns, a few glowcaps, fireflies), and the props stand in small groups with open moss
between. What was wrong is in [`before.md`](before.md).

Sheets (`before | after`, two columns):
- `vs-after-play.jpg`: the opening camera, all eight levels.
- `vs-after-diorama.jpg`: the whole island, all eight levels.
- `vs-after-tab.jpg`: 1180×820 (tablet).
- `vs-after-galaxy.jpg`: the galaxy map.

All the worlds side by side: `sheet-before-play.jpg` and `sheet-after-play.jpg` (and `-diorama`).
Shots in `before/` and `after/`, numbers in their `stats.json`. Recapture with
`node scripts/mushcalm-capture.mjs <pass> [levels] [views] [sizes] [--galaxy]`, then build the
sheets with `node scripts/mushcalm-sheet.mjs before <pass>`.

## Numbers

Same measures as `before.md` (luma in the band between the HUD's top and bottom; *without bloom*
is the same frame with the bloom off; kit glow is the vertices drawn with the glowing felt).

| shot | luma | without bloom | bloom adds | bloom share | local lights | kit glow verts | fireflies | scattered + village props |
|---|---|---|---|---|---|---|---|---|
| lantern-glade play | 0.365 → 0.392 | 0.280 → 0.368 | 0.088 → 0.026 | 58 → 14 % | 22 → 15 | 46k → 30k | 320 → 100 | 52 + 15 → 21 + 14 |
| moonlit-spires play | 0.368 → 0.371 | 0.234 → 0.347 | 0.136 → 0.027 | 83 → 15 % | 24 → 17 | 86k → 47k | 320 → 100 | 106 + 27 → 39 + 22 |
| glowcap-village play | 0.374 → 0.386 | 0.280 → 0.369 | 0.097 → 0.019 | 63 → 7 % | 25 → 18 | 47k → 28k | 320 → 100 | 60 + 15 → 22 + 14 |
| hollow-lanterns play | 0.367 → 0.372 | 0.270 → 0.356 | 0.100 → 0.019 | 68 → 7 % | 24 → 17 | 77k → 38k | 320 → 100 | 92 + 18 → 34 + 17 |
| lantern-glade diorama | 0.346 → 0.386 | 0.301 → 0.374 | 0.046 → 0.015 | 32 → 6 % | 23 → 16 | | | |
| moonlit-spires diorama | 0.359 → 0.368 | 0.271 → 0.350 | 0.089 → 0.020 | 65 → 8 % | 25 → 18 | | | |
| glowcap-village diorama | 0.371 → 0.389 | 0.304 → 0.376 | 0.069 → 0.016 | 53 → 6 % | 26 → 19 | | | |
| hollow-lanterns diorama | 0.389 → 0.395 | 0.311 → 0.375 | 0.079 → 0.022 | 60 → 9 % | 25 → 18 | | | |

- **Light, not veil.** The island's own brightness (without bloom) is up 25–48 % (0.23–0.31 →
  0.35–0.38): brighter than the Crystal Caverns (0.25), below the day worlds (0.43–0.56). The
  frame's total is about what it was, because the bloom haze that made up a quarter to a third of
  it is gone: bloom adds 0.015–0.027 instead of 0.046–0.136 and touches 6–15 % of the frame instead
  of 32–83 %, between the Meadow and Cove (3–10 %) and the Cloud Sea and Crystal Caverns (9–28 %).
  No near-black pixels (luma < 0.06) in any shot; the darkest are blue-violet rock.
- **Glow as an accent**: local lights 22–26 → 15–19 (the scatter's and the village's are all warm
  lantern light now), kit glow geometry about halved and its strength halved, fireflies 320 → 100, spores
  220 → 70, moths 9 → 4, glow-worms 16 → 6, the caps' painted glow at 0.3 of its own.
- **Less clutter**: the scatter is 4.6 → about 1.7 props per 100 m², 59–64 % fewer scattered props
  (Moonlit Spires 106 → 39), and the village loses a lantern string, a glowing fence and a jar.
- **Other worlds unchanged**: the Meadow, Crystal, Cloud and Cove shots differ from before by no
  more than two captures of the same code differ from each other (image RMSE before→after 0.027,
  0.031, 0.014 against 0.028, 0.035, 0.013 for after→after again; luma within ±0.002, the same
  props and lights). The galaxy map's Mushroom isles are unchanged (luma 0.634 → 0.633).

### Performance

`node scripts/perf.mjs mushroom-calm --presets ultra --scenes village,l8,l1`, against
`docs/perf/final-after.json`. Other renders ran on the same machine (load average 5–9):
the first run stalled outright (a 4.6 s frame in *village*), so these are the second run's.
The Meadow's *l1* is the control: nothing in it changed.

| scene (ultra, 2× retina) | fps | GPU ms | frame p95 | draws | triangles |
|---|---|---|---|---|---|
| village (Glowcap Village) | 82.0 → 81.3 (−1 %) | 10.0 → 8.9 (−11 %) | 24.7 → 17.0 | 634 → 637 | 4.8M → 4.6M |
| l8 (Lantern Glade) | 89.3 → 88.5 (−1 %) | 7.9 → 8.5 | 14.0 → 16.2 | 483 → 477 | 4.3M → 4.2M |
| l1 (Meadow, control) | 70.4 → 71.4 (+1 %) | 6.6 → 6.6 | 25.4 → 18.9 | 582 → 582 | 9.4M → 9.4M |

Within the noise: the props were already merged into a few batches, so fewer of them saves
triangles and GPU time rather than draw calls. `node scripts/hitch.mjs lantern-glade`: worst frame
17 ms after every event, **0 new shaders**.

## What changed

**The light** (`world/shell.ts`, `world/theme.ts`, `world/sky.ts`, `world/themeDecor.ts`)
- A night world is lit by its moon: the directional light comes from high up (`theme.moonEl`,
  0.85 rad) on the level's own light side, instead of from the sun 1.4° *under* the horizon.
  The moon hangs there in the sky (it was hidden: a reversed `smoothstep`, now `fade()`), and the
  sky draws no sun halo at night (`sky.sunGlow`).
- The sky light at night is the world's own (a moonlit lilac `#b4b0f4`, 2.8×) rather than the
  dusk's fixed grey-violet; the ground light is lifted from near-black `#1a1438` to `#4c4280`.
- A richer blue-violet sky (`#161c5a` → `#36378c` → lilac `#8a6cbc` at the horizon), a lighter,
  bluer mist (`#40388e`, haze 0.7 → 0.55), the cloud sea in lilac and violet.
- The world's own bloom (`theme.bloom`, applied through the new `look.worldBloom` and the
  threshold): 0.85 of the player's strength over a threshold of 1.0, so only the lanterns and
  windows bloom.

**The ground** (`world/theme.ts`)
- Pale moonlit paths: path dirt at 0.85 in a lilac sand (`#ac98bc`/`#c8b6d2`), so the paths and
  the Driftlings on them read the way they do in the Meadow.
- Deep moss instead of dark teal with cyan tips; grass glow 0.22 → 0.04, no magenta blades.
- The cliffs half rock (`cliffStone` 0.5) in lilac-indigo stone.

**The glow** (`world/kitLife.ts`, `world/kits.ts`, `world/dressing.ts`, `world/forestLife.ts`,
`world/critters.ts`, `world/roots.ts`)
- `theme.kitGlow`: the living felt's glow 2.4 → 1.2 (vglow) and 0.5 → 0.18 (vsoft); the older
  parts' painted caps, gills, bulbs and ferns at 0.3 of their glow (`setKitLook`). The lanterns',
  windows' and runes' glow is left as it is: they are the light.
- `theme.moonlit` 0.4: the kits' felt colours go 40 % of the way to a moonlit lilac-grey of the same
  brightness, so the candy caps sit together under the moon (uniform-driven; 0 everywhere else).
- Small mushroom clusters 3 → 0.9 (at night they were held at dusk's 1.6 at least, whatever the
  world said); fireflies 320 at 2.6 → 100 at 1.1; spores 220 → 70 in softer lilac, teal and honey;
  moths 9 → 4; glow-worms 16 → 6; shelf fungi on the cliffs half as many at half the glow.
- Lights: the scatter's gold and teal lights under fairy rings and glow plants are gone (only its
  lantern strings may light); the village's well and pond no longer light teal; at most five warm
  village lights.

**The clutter** (`world/themeDecor.ts`, `world/village.ts`, `world/dressing.ts`)
- The scatter: 4.6 → about 1.7 props per 100 m², kept 2–3 m clear of the paths (the undergrowth was 1.3–1.8). The
  undergrowth now comes in clumps (`ScatterRule.clump`): a mossy rock, a shelf fungus or glow
  plants with two or three toadstools and puffballs round it, then room kept round the clump.
  Fairy rings are rare (they read like the junction rings), glow vines are gone.
- Heroes: the level's two tallest trees stand full height (`theme.heroes`); the rest grow to 0.68 of
  theirs round them (`theme.understory`). The giants come in indigo, teal, the hollow tree, the
  lilac trio and a rose cap now and then; the orange pair and the green parasol are left to the
  levels' own dressing.
- The village: two lantern strings (was three), one glowing fence (two), one firefly jar (two).

**Keeping other worlds as they were**: every change is a theme field with the old behaviour as its
default, or a uniform that's neutral elsewhere (`look.worldBloom` 1, `moonlit` 0, `sunGlow` 1); the
scatter for the other worlds places exactly what it did. The teaching demos (`teach/demoStage.ts`)
keep the game's kit look while they dress a demo island, apply their own world's while drawing
it, and light a night demo from the moon like the game does.

## Left as it is

- The **galaxy map**: its Mushroom isles were never the problem (see `before.md`).
- The home's **lantern tree** keeps its warm olive crown at night: it's the Driftlings' home and
  the island's warmest light, so it reads as the focal point.
- The **levels' own props** (hand-placed hollow trees, treehouses, cottages) are untouched: no
  level file changed.
- Where the giants still crowd the opening camera's foreground (a big cap at the near edge of
  Lantern Glade and Hollow Lanterns), that's the level's tree placement; the understory scaling
  shrinks them but doesn't move them.
