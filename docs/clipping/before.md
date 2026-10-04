# Clipping: before

Where drawn Driftlings meet the island before the clipping pass: how far their feet float over
or sink into what they stand on, and how much of a body ends up inside rock, in every state, in
every campaign level. Measured with `scripts/clip-audit.mjs` (tables: `scripts/clip-report.mjs`).

## How it was measured

For each of the 26 campaign levels the audit plays the level's own solution and an idle run
(nobody touches anything, 2,400 ticks) at 4× speed in headless Chrome, and measures **every drawn
frame** (about every fourth tick), after the Driftlings are posed:

- **The ground truth is what is drawn.** Every triangle of the terrain's chunk meshes is indexed
  by column, so a vertical line through any point finds every surface it crosses (with which way
  each faces). Builders' planks and the crumbling bridges' boards are raycast too.
- **Feet** (states that stand on something: walking, guiding, waiting, building, bashing,
  digging): the sole (the model's lowest vertex is its root, checked) against the surface under
  it. Positive: floating above it. Negative: sunk into it.
- **Body**: fifteen points through the body (feet + 15 cm, waist, chest, at the middle, 20 cm
  ahead and behind, 18 cm to each side) plus the top of the head. A point is in rock when the
  first surface above it faces up. Reported: how often any point is in rock, how often half the
  body is, and the worst moment (share of points and depth).
- **Climbers**: how far ahead of the chest the rock face is (about 30 cm is hands on it).
- States are split by what the Driftling is on or near: `WALK:tunnel` is walking along an opened
  tunnel, `WALK@tunnel` walking near the start of one (within 2.6 units), `LAND` the first 20
  ticks after any flight, `FALL:drop` a fall off a cliff, `FALL:dig` down a dug shaft.
- The worst moments are replayed exactly (the sim is deterministic) and shot close up:
  `before/shots/`, all on one sheet in `before/contact.jpg`. Some are dark: the camera is inside
  the rock with the Driftling (that is the problem).

1 unit is a Driftling's height, so 1 cm here is a hundredth of a Driftling.

## Results

| State | Samples | Worst float | Worst sink | Feet off > 3 cm | > 10 cm | Body in rock | Half a body in rock | Worst body |
|---|---:|---|---|---:|---:|---:|---:|---|
| WALK | 317405 | 99 cm <sub>lantern-terraces solve t2230</sub> | 39 cm <sub>three-hollows idle t1952</sub> | 3% | 1% | 0.2% | 0% | 44%, 258 cm deep <sub>lantern-terraces solve t3378</sub> |
| WALK:bridge | 5603 | 48 cm <sub>mind-the-gap solve t1583</sub> | 6 cm <sub>cove-coral-crown solve t1724</sub> | 9% | 3% | 0% | 0% | – |
| WALK:crumble | 2072 | 45 cm <sub>hollow-lanterns solve t3663</sub> | 23 cm <sub>hollow-lanterns solve t2263</sub> | 35% | 8% | 0% | 0% | – |
| WALK:gate | 4943 | – | 0 cm | 0% | 0% | 0% | 0% | – |
| WALK:tide | 8351 | 91 cm <sub>cove-coral-crown solve t2448</sub> | 0 cm | 62% | 46% | 0% | 0% | – |
| WALK:tunnel | 2200 | 31 cm <sub>glimmer-mine solve t2248</sub> | – | 100% | 100% | 0% | 0% | – |
| WALK:door | 881 | – | – | 0% | 0% | 0% | 0% | – |
| WALK:blast | 7143 | 100 cm <sub>geode-deeps solve t2138</sub> | 89 cm <sub>temple-of-winds solve t1867</sub> | 38% | 31% | 24% | 17% | 100%, 229 cm deep <sub>cove-low-water-blast solve t1370</sub> |
| WALK:spirit | 9976 | 50 cm <sub>hollow-lanterns solve t4430</sub> | – | 26% | 9% | 0% | 0% | – |
| WALK@tunnel | 2566 | 31 cm <sub>three-hollows solve t3175</sub> | 90 cm <sub>three-hollows solve t2771</sub> | 93% | 80% | **86%** | **71%** | **100%, 266 cm deep** <sub>glimmer-mine solve t2568</sub> |
| WALK@blast | 4966 | 100 cm <sub>temple-of-winds solve t2079</sub> | 1 cm | 42% | 35% | 0% | 0% | – |
| WALK@dig | 2258 | 99 cm <sub>lantern-terraces solve t2726</sub> | – | 9% | 5% | 0% | 0% | – |
| WALK@tide | 4291 | 98 cm <sub>cove-low-water-blast solve t1342</sub> | 1 cm | 75% | 65% | 0% | 0% | – |
| WALK@lagoon | 1906 | 99 cm <sub>cove-coral-crown solve t3171</sub> | 1 cm | 78% | 69% | 0% | 0% | – |
| WALK@bridge | 10244 | 43 cm <sub>cove-coral-crown solve t2484</sub> | 4 cm | 0.4% | 0.1% | 0% | 0% | – |
| WALK@gust | 3453 | 7 cm <sub>windward-spire solve t727</sub> | – | 3% | 0% | 0% | 0% | – |
| WALK@ climb, bounce, crumble, gate, rune, drop, door, lift, spirit, updraft | 42k | ≤ 1 cm | ≤ 1 cm | 0% | 0% | 0% | 0% | – |
| LAND | 1418 | 19 cm <sub>knock-and-dig solve t2863</sub> | 0 cm | 11% | 11% | 0% | 0% | – |
| GUIDE | 19747 | 1 cm | 2 cm | 0% | 0% | 0% | 0% | – |
| WAIT | 9152 | 98 cm <sub>cove-coral-crown solve t2400</sub> | 29 cm <sub>cove-low-water-blast solve t958</sub> | 96% | 91% | 5% | 0% | 31%, 17 cm deep |
| BUILD | 233 | 3 cm | 33 cm <sub>glowcap-village solve t2260</sub> | 69% | 63% | 0% | 0% | – |
| BASH | 175 | 31 cm <sub>glimmer-mine solve t1244</sub> | – | 100% | 100% | 7% | 7% | **100%, 251 cm deep** <sub>three-hollows solve t1751</sub> |
| DIG | 121 | 86 cm <sub>knock-and-dig solve t2003</sub> | 64 cm <sub>knock-and-dig solve t1911</sub> | 89% | 83% | 43% | 22% | 94%, 121 cm deep <sub>knock-and-dig solve t1931</sub> |
| FALL:dig | 706 | – | – | – | – | 25% | 11% | 100%, 110 cm deep <sub>knock-and-dig solve t2303</sub> |
| FALL:drop | 5357 | – | – | – | – | **40%** | 28% | 100%, 529 cm deep <sub>lantern-glade idle t1563</sub> |
| FLOAT:drop | 1935 | – | – | – | – | **25%** | 11% | 94%, 80 cm deep <sub>up-and-over solve t1954</sub> |
| CLIMB | 1395 | – | – | – | – | 0% | 0% | – (but always off the face: below) |
| LIFT | 47256 | – | – | – | – | **38%** | 24% | 100%, 253 cm deep <sub>lantern-terraces solve t6966</sub> |
| SOAR | 651 | – | – | – | – | 4% | 0% | 31%, 11 cm deep <sub>windward-spire solve t1752</sub> |
| BOUNCE · GLIDE · WARP · WASH · PADDLE | 15k | – | – | – | – | 0% | 0% | – |
| RIDE | 2406 | – | – | – | – | 2% | 0% | 6%, 2 cm deep |

Climbers: the rock face should be about 30 cm ahead of a climber's chest. It was off by more than
15 cm in **every** sample, by as much as 196 cm (up-and-over t1854): climbers climb in the air,
well away from the cliff.

Plain walking is mostly fine (97% of walking samples within 3 cm). Everything else is not.

## The two cases players see most

1. **Walking into rock before a link is opened.** `WALK@tunnel`: 86% of samples near a tunnel's
   start have part of the body in rock and 71% half of it; at the tunnel's mouth the whole body is
   2.5 units deep inside the hill (three-hollows, glimmer-mine). The basher starts there, fully
   buried (`BASH` 100%), and every walker that isn't a basher walks into the hill, turns round
   inside it and walks back out. Close-ups: `three-hollows-worst-0`, `glimmer-mine-worst-0`,
   `glimmer-mine-worst-1`.
2. **Rising at an angle through a ledge.** `LIFT`: 38% of lift samples have part of the body in
   rock, 24% half of it; `FALL:drop` 40% and `FLOAT:drop` 25% (falling and floating down through
   the lip and face of the cliff they leave). Close-ups: `up-and-over-worst-0` (a floater inside the
   cliff face, head poking out), `lantern-terraces-worst-0`, `kite-hill-worst-0`.

## What causes it

- **Paths and the drawn island disagree at features.** The sim walks authored lines; the island
  is grown round them as a field and meshed. On plain ground they agree (within 1–3 cm). They part
  where the generator shapes something in:
  - **Tunnel hills cover their own approach.** The hill is a capsule of radius 2.4 from one end of
    the tunnel to the other, so it reaches 2.4 units past each end, over the paths leading in and
    out. (`levels3/src/terrain.ts`)
  - **The bashed tunnel's floor is 30 cm under the path** (each bash carves a sphere of 1.15 at
    0.85 above the path), so walkers in a tunnel float 31 cm (`WALK:tunnel` 100% > 10 cm).
  - **Blast walls are never knocked down.** The wall is cracked sandstone (`Mat.CRUMBLE`) and the
    bomb's carve leaves crumble alone unless it is told to smash it, which it never was: after the
    blast the wall stays drawn and the Driftlings walk through it (`WALK:blast` 24% in rock). The
    blast's crater is also 1.2 units deep under the path, so they float a unit over it.
  - **Dig holes**: each dig step carves a sphere round the digger's new spot, which can be below
    or beside the sim's point, and the carve is drawn a few frames after the sim moves (the
    terrain worker meshes it): diggers float over their hole or sink into its side (`DIG` 89% off
    by more than 3 cm); walkers near an opened dig float over its rim.
  - **Coral Cove's sandbars and shores**: the sand drawn under the tide paths and round the shore
    nodes (where a waiting crowd stands back from the water) lies well below the path lines
    (`WAIT` 91% more than 10 cm off, `WALK:tide` 46%): the crowd stands in the air over the beach.
  - Bridges: every new plank drops in from 35 cm above where the builder stands and falls
    through its feet (the `BUILD` sink of 33 cm); walkers float up to 48 cm where the bank's lip
    rounds off under the bridge's ends.
- **Links that leave the ground are straight curves through the air** that know nothing of the
  rock: a drop's curve leaves the lip falling (t²) while it is still over the cliff top, so the
  body goes into the lip and down the inside of the face; a lift's line drifts forward as it
  rises and reaches the top only as it arrives, so it cuts the corner of the ledge; a climb's
  vertical stretch sits at a fixed 40–52% of the way, wherever the cliff really is.
- **Nothing in the drawing looks at the ground.** The Driftlings are drawn exactly at the sim's
  point (plus a sideways sway), so wherever the two disagree, it shows.
- **Interpolation between ticks** cuts corners by at most 2 cm (a tick's walk) — not a cause. The
  Driftling's pivot is its sole (checked: the lowest skinned vertex sits at the root, ±1 mm).
