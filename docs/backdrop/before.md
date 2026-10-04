# The far islands, before the recede pass

Captured with `node scripts/recede-capture.mjs recede-before` (ultra, 1440×900): for one level of
every world (Brookside Stroll, Geode Deeps, Temple of Winds, Glowcap Village, Coral Crown), the
opening play view (`<world>-play.jpg`) and the island framed wide from two sides
(`<world>-wide.jpg`, `<world>-wide-2.jpg`); the sheets put the five side by side
(`play-sheet.jpg`, `wide-sheet.jpg`, `wide-2-sheet.jpg`).

## What gives them away as cheap

- **Crisp to the horizon.** An island 400 units off has the same hard edge as the playable island:
  the haze only tints it toward the fog colour, so silhouettes stay razor-sharp against the sky and
  the eye reads "model", not "far away". Real air softens edges and flattens shapes long before it
  hides them.
- **Flat-shaded facets.** The kit is low-poly by design, and the sun lights every facet on its
  own: the rock cones, the sandbars' tops and the roofs break into big flat triangles of light and
  shade. Up close that's style; at a distance it's what makes them look unfinished. Contrast doesn't
  fall off with distance at all: a far isle's lit and shaded sides differ as much as a near one's.
- **Full saturation far off.** Greens, roofs and sand keep their colour out to the horizon, only
  shifted toward the fog. Far things should go greyer and paler, toward each world's sky.
- **Bare undersides in clear air.** Every isle hangs whole in the open: a neat cone of rock ending in
  a point, nothing round its foot, its waterfalls thin streaks that stop in mid-air. With no mist
  between the level and the backdrop, they read as props hung in a void, all equally present.
- **The same shapes, the same way up.** Three identical lighthouses in one Coral Cove view, the
  same sandbar again and again, castles repeated at one scale; only their yaw differs.
- **The nearest ones are the worst.** The near layer (just past the island's edge) brings the most
  primitive pieces closest to the camera: the Cove's big flat sandbar with its box hut fills a corner
  of the wide view, the Meadow's little floating shards are bare green cubes.
- **Per world:**
  - Meadow: castle villages and windmills crisp and saturated; the cubes of shard drift near the
    camera.
  - Crystal Caverns: no far isles (it's a cave under an open sky), but nothing between the island and
    the sky either: a few dark floating geodes, no haze of its own.
  - Cloud Sea: the most atmospheric already (pale marble, lilac haze), but the near castle isles are as
    crisp as the level; no cloud sea for them to rise out of, though the world is named after one.
  - Mushroom Forest (night): the lit windows of the castle hamlet read beautifully; the dark rock is a
    flat navy, the silhouettes hard against the lighter blue mist.
  - Coral Cove: the flattest: sandbars and palm islets as plain polygons, the repeats most obvious.

## What's good, and stays

- The layout: layers from just past the island to the horizon, the set pieces where the menu and the
  opening views look, the village lights coming up at dusk and night.
- The playable island itself: lush, its deep rocky root sinking into the low haze.
- The galaxy budget lesson: the cost has to stay under 3% of a frame on each scene.

## After the recede pass

Captured with `node scripts/recede-capture.mjs recede-after` (same levels and views; the sheets
`play-sheet.jpg`, `wide-sheet.jpg`, `wide-2-sheet.jpg` and side-by-sides `vs-<world>-<view>.jpg`
put before and after together); `recede-low/` is the low preset.

- **Aerial perspective** (`world/farIsleLook.ts`): every far isle recedes with distance toward its
  world's air: the kit's fine shading and colour fade out, saturation falls, far off the light
  flattens until the island is a tinted shape, and its edges against the sky take the haze first.
  Even the nearest ones stand a little way off. Facet normals ease toward each island's own rounded
  form (more with distance), so the low-poly facets melt into one soft shape. Up close they're
  painted instead: a soft mottle like brush strokes, a sunlit lip under the rim and rock darkening
  below it.
- **Nothing hangs cut off:** every isle's underside, from just below its rim, sinks into the mist
  colour along a gently wavering line, and billows of the world's own cloud gather at the feet of the
  near and middle isles (`world/farMist.ts`, reusing the galaxy's billows, now `world/billows.ts`).
  Long mist banks drift in the band between the level and the backdrop, and spray gathers where the
  near isles' waterfalls thin out.
- **Per world:** the Meadow's soft daylight cumulus; the Crystal Caverns' faint violet haze pooled
  inside the grotto, round and under the island; the Cloud Sea a deep bed of cloud the temples and
  spires rise out of; the Mushroom Forest a thin, calm moonlit mist the lit hamlets glow through;
  Coral Cove's sea mist at sunset, the sandbars and palm islets now soft shapes in the haze.
- **Fewer repeats:** no two isles of a kind quite alike (each a little wider or narrower, taller or
  squatter).
- **Kept clear:** the mist thins away wherever it would come between the camera and the playable
  island or its root; the island, its paths, the Driftlings and the HUD are untouched. Clear noon air
  (the main menu) keeps the far isles crisper; the galaxy's neighbour isles keep their own look.
- Still under reduced motion (the far isles' clock stops); half as many isles and billows on the low
  preset; 0 new shaders mid-game (`node scripts/hitch.mjs cove-coral-crown`).
- `?farmist=0` and `?recede=0` leave the mist or the receding out, to compare.

Frames (`docs/perf/recede.json`, best of two runs each, alternating with `recede-base.json`, the
same build with `?farmist=0&recede=0`, each run after a quieter spell on a shared machine):

| Scene | ultra: off → on | medium: off → on |
|---|---|---|
| Brookside Stroll (l1) | 73.0 → 73.0 fps (0%) | 98.0 → 99.0 (+1%) |
| Geode Deeps (l5) | 75.2 → 75.2 (0%) | 102.0 → 102.0 (0%) |
| Glowcap Village | 84.7 → 84.0 (−1%) | 111.1 → 111.1 (0%) |
| Coral Crown (cove) | 95.2 → 94.3 (−1%) | 117.6 → 117.6 (0%) |

Against `final-after.json` (an older main) every scene is 1–5% faster, from the work merged since.
One draw call more (the mist); 0 new shaders mid-game (`hitch.mjs` on Coral Crown and Glowcap Village).
