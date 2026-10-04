# Liveliness pass: after

**Less, but noticed.** Every world keeps its whole cast, but there are fewer of each kind. They
live away from the paths, and the big ones come and go on a rhythm of their own: a rabbit popping
out of its burrow where you're looking, the sky whale surfacing from the clouds, a flock crossing.
What was there before, and why it felt full, is in [`before.md`](before.md).

Shots:
- `vs-busiest.jpg`: the busiest moment of each sampled level's minute, before | after (with how
  many moved in view).
- `moments.jpg`: the moments caught on camera (`moments/`):
  - a rabbit up out of its burrow on Brookside Stroll, in the opening view, cropped, and with the
    camera brought down to it;
  - the sky whale gliding past behind Updraft Steps.
- `before/` and `after/`: every sampled level's opening view and busiest moment.

Numbers in `before/` and `after/` (`sample.json`, `count.json`). Re-measure with
`node scripts/liveliness-capture.mjs <pass> sample set` and `… count all`; catch moments with
`node scripts/liveliness-moments.mjs <dir> <level> rabbit whale`; build the sheets with
`node scripts/liveliness-sheet.mjs`.

## Numbers

Same measures as `before.md`: 60 s in the opening view, the level solving itself at half speed.

| level | alive | moving in view | over the paths | any moving | 5+ moving at once | peak | who's moving now (mean in view) |
|---|---|---|---|---|---|---|---|
| first-steps | 45 → 17 | 25.8 → **5.0** | 10.0 → 1.5 | 100 → 100 % | 100 → 57 % | 31 → 8 | bee 2, butterfly 1.4, circling swift 1.1 |
| brookside-stroll | 56 → 20 | 17.1 → **3.2** | 5.8 → 0.7 | 100 → 94 % | 100 → 14 % | 24 → 8 | circling swift 1, hen 0.5, bee 0.5, songbird 0.4 |
| lantern-terraces | 82 → 29 | 16.7 → **3.4** | 6.0 → 0.6 | 100 → 100 % | 100 → 19 % | 22 → 9 | circling swift 1.7, songbird 0.6, bee 0.5 |
| glimmer-mine | 26 → 7 | 7.4 → **3.4** | 0.3 → 0 | 100 → 100 % | 99 → 0 % | 10 → 4 | moth 2, beetle 1.4 |
| geode-deeps | 33 → 9 | 5.9 → **1.9** | 0.6 → 0 | 100 → 100 % | 85 → 0 % | 10 → 3 | moth 1.4, beetle 0.5 |
| updraft-steps | 50 → 21 | 14.2 → **3.2** | 3.6 → 0.2 | 100 → 100 % | 100 → 13 % | 20 → 8 | circling swift 1.4, dove 0.8, flock 0.5 |
| temple-of-winds | 50 → 19 | 11.3 → **3.2** | 3.5 → 0.7 | 100 → 100 % | 100 → 24 % | 17 → 7 | circling swift 1.3, dove 0.9, butterfly 0.8 |
| lantern-glade | 27 → 10 | 11.9 → **4.5** | 1.5 → 1.1 | 100 → 100 % | 100 → 53 % | 16 → 6 | moth 2, bat 1.5, snail 1 |
| glowcap-village | 28 → 10 | 11.7 → **3.8** | 0.5 → 0.1 | 100 → 100 % | 100 → 22 % | 17 → 6 | bat 1.6, snail 1, moth 0.7 |
| cove-low-tide | 28 → 8 | 9.5 → **1.9** | 0.1 → 0 | 100 → 92 % | 98 → 8 % | 19 → 7 | crab 0.8, gull 0.7, flock 0.4 |
| cove-coral-crown | 20 → 4 | 5.5 → **0.4** | 0.3 → 0 | 100 → 37 % | 74 → 0 % | 12 → 2 | gull 0.4 |

- **About a quarter of the motion.** 3–5 creatures move in view at a time instead of 6–26 (Coral
  Crown 0.4). Five or more at once went from 74–100 % of the minute to 0–57 %.
- **The paths are calm.** At most 1.5 creatures moving over the paths (was up to 10); 0–0.7 on most
  levels.
- **Something small still moves most of the time**: a bee, a moth, a snail, a swift high up. That's
  the island breathing. The big things (rabbits, the whale, the flock) are now moments.
- **What's on the islands**, every level (`after/count.json`, not counting petals):

  | world | before | after |
  |---|---|---|
  | Meadow | 49–84 | 20–35 |
  | Crystal Caverns | 20–33 | 5–9 (and 2–3 bats on the wing, was 4–6) |
  | Cloud Sea | 46–52 | 22–24 |
  | Mushroom Forest | 27–31 | 10–11 |
  | Coral Cove | 24–31 | 9–11 |

- **Hitches**: `MOMENTS=150 node scripts/hitch.mjs updraft-steps` and `MOMENTS=120 … brookside-stroll`
  (every event, then two to two and a half minutes of the island living, with rabbits, the flock
  and the whale coming and going): **0 new shaders** throughout. Everything that comes and goes
  was in the scene from the first frame, only hidden. The odd long frame in those runs is the
  shared machine: it lands at different moments from run to run, and the same stretch with
  `?critters=0` has longer ones (up to 133 ms).
- **The same island, the same rhythm**: two runs of Brookside Stroll put the rabbits out and the
  flock overhead at exactly the same seconds.

## What lives where now, and how often

The rhythms run on the critters' own clock (seeded per island: `world/critters/moments.ts`), never
the simulation's. "Many" counts scale a little with the island's size (×0.7 … ×1.25, was ×0.6 …
×1.5) and halve on the `low` preset.

**Meadow**
- **Rabbits (2, 3 on the biggest islands)** live in burrows. One pops up somewhere in view, well
  off the paths: it rises out of the ground, sits up and looks left and right, potters about and
  grooms, then hops home and ducks back down. The first comes out within 7–15 s; each is out for
  22–38 s, then down its burrow for 75–150 s (the second first shows after about a minute). A
  Driftling coming close sends it bolting for another hole. Drawn a little bigger than before
  (toy scale 1.8, was 1.5) so it reads from the opening camera.
- Always there, quietly:
  - a sleeping fox;
  - two or three hens by the cottages (was 3–6);
  - a cat on a roof;
  - three or four songbirds (was 4–9), who now sit 9–23 s on a perch before hopping down or flying (was
    4–16 s);
  - up to three bees round the hives (was up to 14).
- **One brook's life** (was every brook): a duck and three ducklings (was four), four lily pads with
  two frogs (each jumps every 12–28 s, was 6–16 s), one koi leaping every 18–40 s (two leapt every
  5–15 s), one dragonfly (was up to five).
- **Four butterflies** (was 14), round flowers away from the paths. Each sits on its flower, wings
  slowly fanning, for 12–28 s, then flutters about for 6–13 s. About once a minute one or other
  goes to circle a Driftling's head (each of 14 used to, about every 25 s).
- **Sky**:
  - three swifts circling high (was nine);
  - a flock of five crosses every 2–4 minutes, the first within 35–70 s (seven, every 25–65 s);
  - ten to thirteen petals on the wind (27–54);
  - 80 fireflies (140).

**Cloud Sea**
- **The sky whale** now comes as a moment (it circled all the time). Every 2.5–4 minutes, the
  first within 18–32 s, it rises out of the cloud sea where the camera will see it: behind the
  play over the far rim if it can, else to one side, else low past the near rim. It glides past in
  a slow 100 s arc and sinks back into the clouds. If the camera can't see any such pass just then,
  it waits and looks again 20 s later.
- **One rabbit**, honey-coloured so it stands out from the pale ruins (it was white), visiting as
  in the Meadow.
- Four or five doves on the pillars (was 7–12), sitting longer; one koi on one brook; four butterflies.
- Sky: three swifts circling; the flock every 2–4 minutes; two balloons and the airship far out;
  two kites (was three); 80 petals (was 260); 30 fireflies (40).

**Crystal Caverns**
- Four or five moths round the lights (was 7–15), three or four beetles further from the paths (4–9), ten
  glow-worm threads (18), eight to ten glowing flakes (14–30), two or three bats on the wing (4–6).
- **No swifts circling in the cave** (there were nine); 140 fireflies (240).

**Mushroom Forest**
- One hedgehog (2–3), three or four bats under the caps (6–9), glow-worms as they were.
- The forest's own life (`world/forestLife.ts`): two frogs (3), two snails (3), two moths looping
  the giants (4), 70 spores.
- **No swifts circling at night** (there were nine); 70 fireflies (100).

**Coral Cove**
- Two or three gulls (4–8), sitting longer on the palms and the lighthouse and off soaring now and
  then; two or three crabs (4–7), further from the paths; eight or nine petals (17–28).
- **No swifts circling** (there were nine). The flock crosses every 2–4 minutes; 45 fireflies (70).

## Rules kept

- **Reduced motion**: the critters hold still as before (the flock and petals go). The butterflies
  now hold still too (they didn't before). A rabbit or the whale stays wherever it was when motion
  stopped.
- **Low preset**: every "many" count halves, as before.
- **No new shaders mid-game**: 0 in the hitch runs above.
- **Deterministic per island**: the rhythms, the butterflies and the rabbits' spots all come from
  the island's seeded numbers (the butterflies used `Math.random` before). Nothing reads the
  simulation's clock or touches it.
- **The Driftlings and the paths' look are untouched.**

## Not done

- **Sound**: the audio package has no creature sounds. The nearest, `splash`, is the sound of a
  Driftling washed off a sandbar, and would read as gameplay, so the moments stay silent.
- The flock crosses high and fast. In the play view you catch it for a few seconds in the middle
  of its crossing; it isn't steered into view the way the whale is.
