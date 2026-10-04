# Clipping: after

The same audit as `before.md` (`scripts/clip-audit.mjs`: every campaign level's solution and an
idle run, measured every drawn frame against the drawn terrain), after the clipping pass. Two
things are measured a little more fairly than before: a Driftling on a deck is measured against
the highest board under its heel, middle and toe (bridge boards have gaps between them), and
spirit glass counts as a deck (before, only the terrain far below it was found). Everything else
is measured exactly as before.

Each worst moment of the *before* audit was replayed (the sim is exact) and shot again with the
new code: `after/contact.jpg` puts each one beside its before; the new worst moments are in
`after/shots/*-worst-*`.

## The short of it

- **Walking** (317k samples): feet off by more than 3 cm in 0.2% of samples (was 3%), worst sink
  7 cm (was 39); a body in rock in fewer than 1 in 10,000 samples.
- **Walking into rock before a link** (`WALK@tunnel`): part of the body in rock in 0.2% of samples
  (was 86%), half of it in none (was 71%); the basher starts at the face of its hill, not 2.5 units
  inside it (`BASH`: part of the body in rock in 1% of samples, never half of it).
- **Rising through a ledge** (`LIFT`): part of the body in rock in 0.7% of samples (was 38%);
  `FALL:drop` 0.9% (was 40%), `FLOAT:drop` 0% (was 25%); climbers on the face with their hands on
  it.
- **Coral Cove**: the waiting crowd stands on the dry shore (feet off > 3 cm in 1% of samples, was
  96%), walkers on the sandbars within 7 cm (were up to 91 cm in the air).
- **Bridges, spirit glass, tunnels**: within 4 cm (were up to 50 cm).

## Results, per state

| State | Samples | Worst float before → after | Worst sink before → after | Feet off > 3 cm before → after | Body in rock before → after | Worst body before → after |
|---|---:|---|---|---|---|---|
| WALK | 316926 | 99 cm → **96 cm** | 39 cm → **7 cm** | 3% → **0.2%** | 0.2% → **0.0%** | 44% (258 cm) → **19% (255 cm)** |
| WALK:bridge | 5603 | 48 cm → **4 cm** | 6 cm → **4 cm** | 9% → **3%** | 0% → **0%** | – → **–** |
| WALK:crumble | 2074 | 45 cm → **44 cm** | 23 cm → **15 cm** | 35% → **14%** | 0% → **0%** | – → **–** |
| WALK:gate | 4948 | – → **0 cm** | 0 cm → **0 cm** | 0% → **0%** | 0% → **0%** | – → **–** |
| WALK:tide | 8346 | 91 cm → **7 cm** | 0 cm → **6 cm** | 62% → **3%** | 0% → **0.3%** | – → **6% (2 cm)** |
| WALK:tunnel | 2187 | 31 cm → **1 cm** | – → **3 cm** | 100% → **0%** | 0% → **0%** | – → **–** |
| WALK:door | 881 | – → **–** | – → **–** | 0% → **0%** | 0% → **0%** | – → **–** |
| WALK:blast | 7128 | 100 cm → **42 cm** | 89 cm → **10 cm** | 38% → **0.6%** | 24% → **0.2%** | 100% (229 cm) → **6% (4 cm)** |
| WALK:spirit | 9934 | 50 cm → **4 cm** | – → **3 cm** | 26% → **0.7%** | 0% → **0%** | – → **–** |
| WALK@climb | 952 | – → **–** | – → **–** | 0% → **0%** | 0% → **0%** | – → **–** |
| WALK@bounce | 5142 | – → **–** | – → **–** | 0% → **0%** | 0% → **0%** | – → **–** |
| WALK@bridge | 10274 | 43 cm → **5 cm** | 4 cm → **5 cm** | 0.4% → **0.9%** | 0% → **0%** | – → **–** |
| WALK@crumble | 2929 | – → **12 cm** | – → **–** | 0% → **0.1%** | 0% → **0%** | – → **–** |
| WALK@gate | 6230 | 0 cm → **1 cm** | 0 cm → **1 cm** | 0% → **0%** | 0% → **0%** | – → **–** |
| WALK@rune | 1047 | 0 cm → **0 cm** | 0 cm → **1 cm** | 0% → **0%** | 0% → **0%** | – → **–** |
| WALK@tide | 4287 | 98 cm → **35 cm** | 1 cm → **3 cm** | 75% → **0.5%** | 0% → **0.1%** | – → **6% (1 cm)** |
| WALK@dig | 2260 | 99 cm → **67 cm** | – → **15 cm** | 9% → **16%** | 0% → **7%** | – → **19% (31 cm)** |
| WALK@tunnel | 2556 | 31 cm → **2 cm** | 90 cm → **2 cm** | 93% → **0%** | 86% → **0.2%** | 100% (266 cm) → **25% (192 cm)** |
| WALK@lagoon | 1907 | 99 cm → **5 cm** | 1 cm → **4 cm** | 78% → **0.5%** | 0% → **0%** | – → **–** |
| WALK@drop | 5497 | 0 cm → **–** | – → **–** | 0% → **0%** | 0% → **0%** | – → **–** |
| WALK@door | 3525 | 0 cm → **1 cm** | 1 cm → **1 cm** | 0% → **0%** | 0% → **0%** | – → **–** |
| WALK@blast | 4915 | 100 cm → **52 cm** | 1 cm → **3 cm** | 42% → **1%** | 0% → **3%** | – → **6% (3 cm)** |
| WALK@gust | 3455 | 7 cm → **3 cm** | – → **–** | 3% → **0.5%** | 0% → **0%** | – → **–** |
| WALK@lift | 3830 | – → **–** | – → **–** | 0% → **0%** | 0% → **0%** | – → **–** |
| WALK@spirit | 6247 | 1 cm → **1 cm** | 1 cm → **1 cm** | 0% → **0%** | 0% → **0%** | – → **–** |
| WALK@updraft | 4713 | 1 cm → **0 cm** | 0 cm → **1 cm** | 0% → **0%** | 0% → **0%** | – → **–** |
| LAND | 1404 | 19 cm → **2 cm** | 0 cm → **2 cm** | 11% → **0%** | 0% → **0%** | – → **–** |
| GUIDE | 19723 | 1 cm → **1 cm** | 2 cm → **2 cm** | 0% → **0%** | 0% → **0%** | – → **–** |
| WAIT | 9157 | 98 cm → **4 cm** | 29 cm → **7 cm** | 96% → **1%** | 5% → **1%** | 31% (17 cm) → **6% (2 cm)** |
| BUILD | 232 | 3 cm → **6 cm** | 33 cm → **1 cm** | 69% → **63%** | 0% → **0%** | – → **–** |
| BASH | 175 | 31 cm → **11 cm** | – → **7 cm** | 100% → **2%** | 7% → **1%** | 100% (251 cm) → **19% (240 cm)** |
| DIG | 122 | 86 cm → **96 cm** | 64 cm → **2 cm** | 89% → **34%** | 43% → **4%** | 94% (121 cm) → **19% (112 cm)** |
| FALL:dig | 712 | – → **–** | – → **–** | – → **–** | 25% → **3%** | 100% (110 cm) → **6% (22 cm)** |
| FALL:drop | 5363 | – → **–** | – → **–** | – → **–** | 40% → **0.9%** | 100% (529 cm) → **44% (256 cm)** |
| FLOAT:drop | 1938 | – → **–** | – → **–** | – → **–** | 25% → **0%** | 94% (80 cm) → **–** |
| CLIMB | 1395 | – → **–** | – → **–** | – → **–** | 0% → **0%** | – → **–** |
| LIFT | 47119 | – → **–** | – → **–** | – → **–** | 38% → **0.7%** | 100% (253 cm) → **19% (245 cm)** |
| SOAR | 651 | – → **–** | – → **–** | – → **–** | 4% → **0%** | 31% (11 cm) → **–** |
| BOUNCE | 12564 | – → **–** | – → **–** | – → **–** | 0% → **0%** | – → **–** |
| GLIDE | 237 | – → **–** | – → **–** | – → **–** | 0% → **0%** | – → **–** |
| RIDE | 2386 | – → **–** | – → **–** | – → **–** | 2% → **1%** | 6% (2 cm) → **6% (3 cm)** |
| WARP | 192 | – → **–** | – → **–** | – → **–** | 0% → **0%** | – → **–** |
| WASH | 1537 | – → **–** | – → **–** | – → **–** | 0% → **0.8%** | – → **6% (4 cm)** |
| PADDLE | 809 | – → **–** | – → **–** | – → **–** | 0% → **0%** | – → **–** |

Climbers: the rock face ahead of a climber's chest should be about 30 cm away. Before, it was off
by more than 15 cm in every sample (they climbed in the air, up to 2 units from the cliff); after,
in 20%: the last stretch over the lip, where there's no face ahead of the chest any more (the worst,
196 cm at up-and-over t1850, is that moment, the same as before's worst).

### Per level

| Level | Worst sink | Worst float | Most of a body in rock |
|---|---|---|---|
| first-steps | 1 cm WALK <sub>solve t2147</sub> | 1 cm WALK <sub>solve t1696</sub> | 25% FALL:drop <sub>idle t1711</sub> |
| mind-the-gap | 3 cm WALK:bridge <sub>solve t3042</sub> | 6 cm BUILD <sub>solve t607</sub> | – |
| up-and-over | 7 cm WALK <sub>solve t3806</sub> | 7 cm WALK <sub>solve t4502</sub> | 6% WALK <sub>solve t4990</sub> |
| brookside-stroll | 4 cm WALK <sub>idle t2400</sub> | 6 cm BUILD <sub>solve t1274</sub> | – |
| three-hollows | 7 cm BASH <sub>solve t1750</sub> | 11 cm BASH <sub>solve t1754</sub> | 25% WALK@tunnel <sub>solve t2830</sub> |
| crumbling-crossing | 3 cm WALK:crumble <sub>solve t2730</sub> | 14 cm WALK:crumble <sub>solve t2586</sub> | – |
| garden-gate | 1 cm WALK <sub>solve t2359</sub> | 1 cm WALK <sub>solve t2895</sub> | – |
| wisp-lights | 1 cm WALK <sub>solve t3063</sub> | 1 cm WALK <sub>solve t3591</sub> | – |
| knock-and-dig | 13 cm WALK@dig <sub>solve t2015</sub> | 76 cm DIG <sub>solve t1911</sub> | 19% DIG <sub>solve t1899</sub> |
| lantern-terraces | 15 cm WALK@dig <sub>solve t2212</sub> | 96 cm DIG <sub>solve t1576</sub> | 19% WALK <sub>solve t4020</sub> |
| glimmer-mine | 5 cm WALK <sub>solve t3151</sub> | 6 cm WALK <sub>solve t2591</sub> | 38% FALL:drop <sub>idle t1856</sub> |
| prism-hall | 1 cm WALK <sub>solve t2126</sub> | 1 cm WALK <sub>solve t2994</sub> | – |
| rune-hollow | 1 cm WALK <sub>solve t2170</sub> | 1 cm WALK <sub>solve t3234</sub> | – |
| geode-deeps | 2 cm WALK@blast <sub>solve t2363</sub> | 5 cm WALK:blast <sub>solve t1823</sub> | 6% RIDE <sub>solve t3943</sub> |
| updraft-steps | – | – | – |
| kite-hill | 5 cm WALK <sub>solve t4495</sub> | 6 cm WALK <sub>solve t4463</sub> | 19% LIFT <sub>idle t1835</sub> |
| temple-of-winds | 10 cm WALK:blast <sub>solve t3000</sub> | 12 cm WALK@blast <sub>solve t3012</sub> | 6% WALK:blast <sub>solve t3000</sub> |
| windward-spire | 1 cm WALK <sub>solve t4491</sub> | 3 cm WALK@gust <sub>solve t1927</sub> | – |
| lantern-glade | 3 cm WALK:spirit <sub>solve t1899</sub> | 4 cm WALK:spirit <sub>solve t1303</sub> | – |
| moonlit-spires | 3 cm WALK:spirit <sub>solve t3288</sub> | 4 cm WALK:spirit <sub>solve t1656</sub> | – |
| glowcap-village | 8 cm WALK:crumble <sub>idle t1175</sub> | 25 cm WALK:crumble <sub>idle t1171</sub> | – |
| hollow-lanterns | 15 cm WALK:crumble <sub>solve t2451</sub> | 44 cm WALK:crumble <sub>solve t2291</sub> | 19% FALL:drop <sub>idle t1511</sub> |
| cove-low-tide | 3 cm WALK:tide <sub>solve t2004</sub> | 4 cm WALK:tide <sub>solve t3363</sub> | – |
| cove-switch-islet | 4 cm WALK@lagoon <sub>solve t643</sub> | 5 cm WALK@lagoon <sub>idle t735</sub> | – |
| cove-low-water-blast | 7 cm WAIT <sub>idle t1924</sub> | 52 cm WALK@blast <sub>solve t1216</sub> | 6% WASH <sub>idle t1559</sub> |
| cove-coral-crown | 5 cm WALK <sub>solve t1752</sub> | 18 cm WALK@tide <sub>solve t2163</sub> | 44% FALL:drop <sub>idle t1628</sub> |

## The two cases players see most, side by side

`side-by-side.jpg`: the worst moments of the before audit, replayed exactly and shot again (left
before, right after), for the tunnels, drops and floats, lifts, climbs, digs, blasts, bridges and
Coral Cove's waiting crowds; every one of them is in `after/contact.jpg`.

- **Digging into a wall**: *Three Hollows* and *Glimmer Mine*'s tunnel hills now have an open way
  in up to a face at each end; walkers that can't tunnel turn at the face, the basher stands at
  it and bashes, and its drawn body never goes ahead of the bore drawn so far. Blast walls are
  knocked down when the bomb opens them (they used to stay standing), and the digger sinks with its
  shaft as it's drawn.
- **Rising at an angle through a ledge**: lifts and updrafts rise in their column to over the lip
  and only then cross onto the ledge; floaters and fallers step out past the cliff's face before
  they drop; climbers climb the real face.

## What changed

In the island generator (`packages/levels3/src/terrain.ts`), shapes only (the sim never reads
the terrain; its golden tests are unchanged):
- A path's own width is always its own ground at its own height (`claimY`): a tier with a wider
  reach used to take it, leaving paths along ledges in the air or under the land; and the sea's
  carve never pulls it down (the shore a crowd waits on was under high water).
- Tunnel hills keep the paths into them open up to a face just past each end.
- The rock a digger goes down through is soil all the way (stone can't be dug: the shaft stayed
  solid, and the Driftlings went down through rock).

In the carves the game makes (`play/simEvents.ts`):
- The bomb's blast smashes the crumbly walls it opens; shallower craters.
- A bashed tunnel is floored at the path (walkers floated 31 cm over it); a dug shaft is a
  Driftling wide and floored where the digger stands.
- Planks are laid in place and spring to their size (dropped from above, they fell through the
  builder's feet).

In the drawing (the sim is untouched):
- `terrain/groundProbe.ts`: where the drawn island is solid, read straight from the baked bytes
  the meshes are made from, with each carve laid over once the terrain has meshed it (so nobody
  steps into a hole before it's drawn).
- `actors/footing.ts`: every frame each walker's feet are fitted to that ground, easing where it
  steps (a small spring, settled at once with reduced motion); its body is kept out of rock faces
  ahead; it stops on the rim of a hole or a lip rather than walking out over nothing (back the way
  it came, or to one side); it leans a little toward the slope's own upright and ducks under low
  rock; a crumbling bridge's boards are stood on as they sag; a digger drops to the cave floor its
  shaft breaks into; a Driftling warped between rune stones starts afresh at the far one.
- `path/airPaths.ts`: the drawn line of every link that leaves the ground is reshaped once per
  level to clear the rock, and the props follow it (the climbing rope, a lift's column of light,
  an updraft's ribbons).
- A quick squash on landing, a gentle swing under an umbrella or a kite, rings on the water round a
  Driftling in it (none of the motion with reduced motion).
- The crowd waiting for low tide stands where the ground is dry.
- The teaching demos use the same footing.

Cost: two quarter-unit column reads and a handful of density samples per Driftling per frame
(no raycasts); the reshaped lines are worked out once per level. `hitch.mjs`: 0 new shaders on
Brookside Stroll, Glimmer Mine, Kite Hill, Moonlit Spires and Low Tide.

## What's left, and why

- **Digger dropping into its cave** (`DIG`, worst float 96 cm): when the shaft breaks into the
  cave below, the digger falls to the cave floor; the audit counts those few falling frames as
  floating (5 of 56 samples in *Lantern Terraces*). It's a fall, and looks like one.
- **Near a dug shaft** (`WALK@dig`, 16% of samples off by more than 3 cm, 7% with part of a body
  in the rim): walkers stop at the rim of the hole the digger is still making, or step down into
  the bowl of an open one before they drop. The bowl's steep sides are where the drawn mesh and the
  field it's made from differ most, and where a single column under the feet is least telling.
- **The open side of a cave** (*Lantern Terraces*' cave runs out of the cliff's side, 0.8% of its
  walking samples off by more than 10 cm, worst 96 cm): its floor curves away at the open edge and
  the sway takes walkers over it; they're stepped back in, but a few frames at the edge remain.
- **Crumbling bridges** (worst float 44 cm in *Hollow Lanterns*, 14% off by more than 3 cm): the
  boards tilt and sag as the bridge wears and there are gaps between them; the walkers stand on the
  board under them, but not across the gaps.
- **Falls to death off the island's edge** (idle runs: `FALL:drop` 44% worst, in 0.9% of samples):
  the long fall into the void passes the island's root, which bulges out far below the lip; the
  line is pushed out up to six units, not always far enough. Only seen when a Driftling is lost.
- **A blast's breach in Coral Cove** (*Low Water Blast*, `WALK@blast` 52 cm): the breach's
  crater meets the sandbar's water carve; the walkers keep to the path's height over it.
- Builders (`BUILD` 63% off by more than 3 cm, worst 6 cm): a new plank springs to its size under
  the builder; the few centimetres are that spring.
