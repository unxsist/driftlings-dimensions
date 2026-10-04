# Liveliness pass: before

All the animals are lovely, but together they make the islands feel full. Fewer at once, and rarer, so that each one is
noticed.

What lives on the islands before this pass, and how much of it moves in front of the player.
Measured with `node scripts/liveliness-capture.mjs before sample set` (eleven levels, two or three
per world) and `… before count all` (every level). Shots: `before/<level>-play.jpg` (the opening
view) and `before/<level>-busiest.jpg` (the busiest moment of the minute). Numbers:
`before/sample.json`, `before/count.json`.

## How it's measured

The level solves itself at half speed (the Driftlings walk the whole time; no results card), in the
opening view on the `high` preset at 1440×900. For 60 s, every half second, the script looks at
every living thing:
- the critters (`world/critters.ts`: every kind but the lily pads and glow-worm threads, which only
  bob);
- the butterflies;
- the swifts circling over the island (`world/birds.ts`);
- the forest's snails, frogs and moths;
- the Cloud Sea's balloons, airship and kites.

Petals and glowing flakes are counted apart, as *drift*.

- **Alive**: how many are out at that moment.
- **In view**: how many are in the frame, between the HUD's bands, within 60 units of the camera.
- **Moving**: how many of those moved since the last look.
- **Over paths**: how many of the moving ones are within 2 units of a path, less than 4 above the
  ground.
- **Any / 5+ moving**: the share of the minute in which at least one, or at least five, are moving
  in view.

## Measured

| level | alive | in view | moving in view | over the paths | any moving | 5+ moving | peak | who's moving (mean in view) |
|---|---|---|---|---|---|---|---|---|
| first-steps | 45 | 33 | **26** | **10** | 100 % | 100 % | 31 | butterfly 12, bee 6, circling swift 4, hen 1.6 |
| brookside-stroll | 56 | 27 | 17 | 5.8 | 100 % | 100 % | 24 | butterfly 6.4, bee 4.5, circling swift 2.4, rabbit 1.5 |
| lantern-terraces | 82 | 20 | 17 | 6.0 | 100 % | 100 % | 22 | bee 5.8, circling swift 4.7, butterfly 4.1, songbird 1.4 |
| glimmer-mine | 26 | 8.3 | 7.4 | 0.3 | 100 % | 99 % | 10 | circling swift 2.9, beetle 2.5, moth 2 |
| geode-deeps | 33 | 5.9 | 5.9 | 0.6 | 100 % | 85 % | 10 | circling swift 4.1, moth 1.8 |
| updraft-steps | 50 | 18 | 14 | 3.6 | 100 % | 100 % | 20 | butterfly 6.3, circling swift 4.9, dove 2.8 |
| temple-of-winds | 50 | 14 | 11 | 3.5 | 100 % | 100 % | 17 | butterfly 4.5, circling swift 4.3, dove 2.1 |
| lantern-glade | 27 | 16 | 12 | 1.5 | 100 % | 100 % | 16 | bat 3.4, moth 3, circling swift 2.9, snail 2.1 |
| glowcap-village | 28 | 16 | 12 | 0.5 | 100 % | 100 % | 17 | bat 4.3, circling swift 3.5, snail 2, hedgehog 0.9 |
| cove-low-tide | 28 | 13 | 9.5 | 0.1 | 100 % | 98 % | 19 | circling swift 4.2, gull 2.3, crab 2.3 |
| cove-coral-crown | 20 | 7.8 | 5.5 | 0.3 | 100 % | 74 % | 12 | circling swift 3.1, gull 1.2, crab 0.6 |

**On every level something is moving in view all of the time, and five or more things at once
for 74–100 % of it.** In the Meadow, 17–26 creatures move in view at any moment, 6–10 of them over
the Driftlings' paths.

What's on each island (every level, `before/count.json`; the flock is counted though it's mostly
away):

| world | creatures per level | the cast |
|---|---|---|
| Meadow (10 levels) | 49–84 | 4–8 rabbits, a sleeping fox, 3–6 hens, a cat, 4–9 songbirds, 4–14 bees, **14 butterflies**, **9 swifts circling** and a flock of 7; on Lantern Terraces a duck with 4 ducklings, 3 frogs, 2 fish, 5 dragonflies; 27–54 petals; 140 fireflies |
| Crystal Caverns (4) | 20–33 | 7–15 moths, 4–9 beetles, **9 swifts circling (in a cave)**; 14–30 glowing flakes; 4–6 bats on the wing; 240 fireflies |
| Cloud Sea (4) | 46–52 | 7–12 doves, **the sky whale circling all the time**, 2–3 rabbits, **14 butterflies**, **9 swifts circling** and a flock of 7, 2 balloons, an airship, 3 kites; **260 petals**; 40 fireflies |
| Mushroom Forest (4) | 27–31 | 2–3 hedgehogs, 6–9 bats, 3 snails, 3 frogs, 4 moths, **9 swifts circling (at night)**; 70 spores; 100 fireflies |
| Coral Cove (4) | 24–31 | 4–8 gulls, 4–7 crabs, **9 swifts circling** and a flock of 7; 17–28 petals; 70 fireflies |

## What makes it full

- **Always there, all at once.** Every creature is out from the first frame to the last. The sky
  whale circles the Cloud Sea islands non-stop. Nine swifts circle every island in every world, the
  cave and the night forest included. Nothing comes and goes, so nothing is an event.
- **Butterflies are the biggest movers**: 14 of them on every Meadow and Cloud Sea island, round
  flowers that mostly grow along the paths' edges. About once every 25 s, each one flies over to
  circle a Driftling's head. On First Steps, 12 butterflies are in motion in view at any moment.
  (Their timing comes from `Math.random`, so no two visits are alike, and they ignore reduced
  motion.)
- **Bees** (up to 14), **songbirds** (up to 9) and **hens** (up to 6) add constant small motion
  near the homesteads and the paths.
- **Too many of a kind**: 4–8 rabbits on a Meadow island, 7–12 doves on the Cloud Sea, 260 petals
  falling over a Cloud Sea island, a duck family and lily pads on every brook (two brooks: two of
  each).
- **Over the paths**: 3.5–10 creatures moving over the Meadow's and Cloud Sea's paths at any
  moment. That's the middle of the action, where the player needs to read the Driftlings.

## What's lovely, and stays

The cast itself: felt rabbits that sit up and bolt, a sleeping fox, a cat on a roof, hens pecking,
songbirds that fly off as a Driftling passes, the duck family, frogs on lily pads, leaping koi,
bats under the caps, crabs, gulls, the whale. The flock already came and went (every 25–65 s).
None of these kinds go; there are just fewer of each, and the big ones become moments.

## Plan

1. **Fewer of each kind**: two rabbits, two hens, three songbirds, two bees a hive, one brook's
   ducks (with three ducklings), a handful of doves, gulls, crabs, moths, beetles and bats, fewer
   butterflies (four), a few petals. Swifts circle only over the open-sky day worlds (three), and the
   islands-size factor tops out lower.
2. **Moments on a rhythm** (seeded per island, `world/critters/moments.ts`):
   - the sky whale surfaces from the cloud sea where the camera can see it, glides by and sinks
     back, every three or four minutes;
   - the flock crosses every two to four minutes;
   - rabbits live in burrows and pop out, one at a time, somewhere in view, then sit up, look
     round, potter about and duck back down;
   - birds sit longer on their perches;
   - fish leap and frogs jump less often.
3. **Calm over the paths**: rabbits, crabs, beetles and the hedgehog live further from the paths;
   butterflies keep to flowers away from them and seldom come to a Driftling.
4. **Noticed**: rabbits drawn a little bigger, a clear honey rabbit on the Cloud Sea's pale ruins,
   a pop-up with a sit-up and a look round; the whale where it can be seen.
