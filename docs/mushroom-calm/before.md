# Mushroom Forest, calm pass: before

What the four Mushroom levels look like before this pass, next to one level from each other
world, all at their default time of day on the `high` preset (1440×900). Shots:
`docs/mushroom-calm/before/`; sheets: `sheet-before-play.jpg` (the opening camera, Driftlings
walking) and `sheet-before-diorama.jpg` (the whole island). Captured with
`node scripts/mushcalm-capture.mjs before`.

## Measured

Play view (the opening camera). Luma is measured in the band between the HUD's top and bottom
(24–80 % of the height), on a 0–1 scale. *Without bloom* is the same frame with the bloom off
(the Driftlings paused), so *bloom adds* is how much of the frame's brightness is only the bloom
haze, and *bloom share* how much of the frame it brightens by more than 5 %.

| level | luma | without bloom | bloom adds | bloom share | blown (>0.9) | local lights | kit glow verts (vglow + vsoft) | fireflies | spores | scattered + village props | glowing mushroom clusters |
|---|---|---|---|---|---|---|---|---|---|---|---|
| lantern-glade | 0.365 | 0.280 | 0.088 | 58 % | 0.20 % | 22 | 46k | 320 | 220 | 52 + 15 | 13 |
| moonlit-spires | 0.368 | 0.234 | 0.136 | 83 % | 0.06 % | 24 | 86k | 320 | 220 | 106 + 27 | 19 |
| glowcap-village | 0.375 | 0.280 | 0.097 | 63 % | 0.06 % | 25 | 47k | 320 | 220 | 60 + 15 | 71 |
| hollow-lanterns | 0.367 | 0.270 | 0.100 | 68 % | 0.06 % | 24 | 77k | 320 | 220 | 92 + 18 | 77 |
| *Meadow* brookside-stroll | 0.440 | 0.434 | 0.012 | 5 % | 0 | 6 | 0 | 140 | 0 | 23 + 0 | 11 |
| *Crystal* prism-hall | 0.286 | 0.250 | 0.040 | 28 % | 0.03 % | 23 | 0 | 240 | 0 | (own decor) | 10 |
| *Cloud* temple-of-winds | 0.596 | 0.556 | 0.044 | 26 % | 0 | 11 | 0 | 40 | 0 | 79 + 0 | 30 |
| *Cove* cove-coral-crown | 0.492 | 0.484 | 0.011 | 3 % | 0 | 12 | 0 | 70 | 0 | 21 + 0 | 0 |

The whole-island (diorama) views tell the same story: bloom adds 0.046–0.089 and lights 32–65 %
of the Mushroom frames, against 0.013–0.039 and 4–24 % elsewhere. Full numbers, including every
glowing material, are in `before/stats.json`.

What dresses an island, by the world's own rules (`world/theme.ts`, `world/themeDecor.ts`):

| | Mushroom | Meadow | Cloud | Cove |
|---|---|---|---|---|
| scattered props per 100 m² | **4.6** (6 kinds, 2 with lights) | 1.6 | 2.6 | 2.7 |
| local lights the scatter may add | 6 | 0 | 0 | 6 |
| fireflies (count, brightness) | **320, 2.6** | 140, 1 | 40, 0.5 | 70, 0.9 |
| grass tips glowing on their own | **0.22** | 0 | 0 | 0 |
| bloom threshold, share of the player's bloom | 0.85, 1 | 0.85, 1 | 0.85, 1 | 0.85, 1 |

## Too dark

- **The island is lit from below the horizon.** The world's time of day is 0.04, which puts the
  sun (the only directional light) 1.4° *under* the horizon. Its light grazes in sideways: the
  island's tops, the paths and the Driftlings get almost none of it, and the cliffs and trunks
  catch the rest. Underneath the bloom, the frame's own brightness is 0.23–0.28 — as low as the
  cave world's (0.25), and half the Cove's.
- **Murky, not night-blue.** The sky light at night is a fixed grey-violet (`#8a7ab8` at 0.49),
  the ground light almost black (`#1a1438`), so shadows sink to violet-black. The fog is a dark
  plum (`#2a1a5a`) and the sky runs from near-black indigo to a magenta horizon: the diorama sits in
  a purple soup rather than a moonlit night.
- **The paths don't read.** The Meadow's paths are pale sandy dirt; the Mushroom world has no path
  dirt at all, so a path is only a strip of dark violet soil between dark teal grass. In every play
  shot the paths are close to invisible, and so are the Driftlings walking them: moss-green felt
  on dark green-teal grass with cyan tips.
- **No moon.** The night sky's moon is drawn with `smoothstep(0.42, 0.38, d)` — reversed edges,
  which WGSL leaves undefined and Metal returns 0 for — so the moon and its halo never show.
  The night has stars but nothing that says *moonlit*.

## Too glowy

- **The bloom is a veil over everything.** Bloom adds 0.09–0.14 to the frame's mean luma (a quarter
  to more than a third of all its brightness) and brightens 58–83 % of it — against 3–5 % in the
  Meadow and Cove, and 26–28 % in the Cloud Sea and the Crystal Caverns. With the frame this dark,
  the bloom's 0.85 threshold catches nearly every emissive thing, and there are many.
- **Everything glows at once:**
  - the giant caps (`vsoft`, 0.5 of their own colour) and every spot, gill and lantern bit (`vglow`,
    2.4×), 46–86k vertices of them per level;
  - the small mushroom clusters' gills at 3× (`mushroomGlow`), up to 77 clusters a level;
  - the grass tips (0.22, cyan, with magenta "dry" blades);
  - 320 fireflies at 2.6× brightness, 220 spores in four colours, nine moths with glowing wings,
    sixteen glow-worms;
  - glow plants, glow vines, glow flowers, coral fungi, shelf fungi on the trunks and cliffs;
  - two runs of glowing fence and three lantern strings round home;
  - 22–25 local lights (the Meadow has 6): the scatter's six (gold under the fairy rings, teal under
    the glow plants, warm under the lantern strings), the village's six, the portal, home and
    signposts.
- The result is a confetti of coloured points over the whole island with no place for the eye to
  rest, and the lanterns — which should be the warm accent — are lost among them.

## Too busy

- **Twice to three times the other worlds' scatter.** 4.6 props per 100 m² (Meadow 1.6, Cloud 2.6,
  Cove 2.7), scattered uniformly at random with as little as 1.3 m between a prop and a path: no
  open lawns, no quiet edges, no clusters, the same density at the rim as at home. Moonlit Spires
  has 106 scattered props plus a 27-part village.
- **Every giant a different candy colour.** The giants cycle through magenta, teal, indigo-and-gold,
  the violet-cyan-pink trio, orange, a leaf-green parasol and a red-spotted house, all at full
  height: six to fourteen heroes per level, so none of them is. The green parasol and the orange
  pair fight the moss and the lanterns.
- **Rings everywhere.** Fairy rings (each with its own gold light) read as golden circles that look
  like the shrine rings and the junction markers.
- **The village spills along the paths:** three lantern strings, two glowing fences, two firefly
  jars, a stall, a well, a pond, a tea table, bells, a treehouse, four to six houses, all near
  home and all lit.

## What reads well, and stays

- The night itself: stars, the world's indigo-to-violet sky, mist below. It stays night.
- The kit's felt giants, cottages with round windows, lantern strings, frogs, snails, the pond.
- **On the galaxy map** the Mushroom isles are already calm: lit by the galaxy's own sunset light,
  a few pink and teal caps and red cottages per isle, no darker or busier than the Meadow's
  (`before/galaxy-mushroom.jpg`, frame luma 0.63 against the Meadow's 0.63). It isn't part of the
  problem, and this pass leaves it alone.

## Plan

1. **Light it from the moon**: night worlds take their directional light from the moon, high over
   the far side (where the moon hangs), cool and silver; a brighter blue-lilac sky light and a
   lifted ground light; a richer blue-violet sky and a lighter, bluer mist. Draw the moon (fix the
   reversed `smoothstep`).
2. **Moonlit paths**: pale path dirt like the Meadow's, so paths and the Driftlings on them read.
3. **Glow as an accent**: the world's own bloom (a higher threshold and a share of the player's
   strength), much less kit glow, grass glow, mushroom glow, far fewer fireflies, spores, moths and
   glow-worms; lights from the lanterns only.
4. **Fewer, grouped props**: about half the scatter, in clusters, clear of the paths; one or two
   hero giants and smaller ones round them, in a calmer set of colours; a smaller village.
5. Keep every other world identical (theme fields with defaults, uniforms set per world).
