# The galaxy map, before the life pass

Captured with `node scripts/galaxy-life-capture.mjs before` (ultra, 1440×900 unless named), next to
three levels for comparison: `before/overview.jpg`, `before/world-*.jpg`, `before/tablet-*.jpg`,
`before/level-*.jpg`. The reference is `docs/art/ref/map-galaxy-full.png`.

## What the levels have that the galaxy lacks

- **Air with depth.** A level has a sunlit island, a hazy middle distance and far isles fading into
  the sky, so the eye reads near, middle and far. The galaxy is one flat pink haze: the cloud sea is
  a painted floor far below, the cloud puffs are so faint they hardly show, and every world sits in
  the same wash. Nothing is in front of anything; nothing gives a sense of how high the islands float.
- **Clouds you could touch.** The reference map is built out of cumulus: islands rise out of banks
  of billowing cloud with sunlit peach tops and lilac undersides, and waterfalls pour into them. The
  galaxy has no cloud with a shape, so the islands hang in a void, their roots ending in nothing.
- **Light.** A level has a sun: shadows, warm lit faces, god rays through the haze. In the galaxy
  the light is flat and nothing tells where the sun is. The sky never changes.
- **Life.** A level has rabbits, ducks, bees, songbirds, gulls, bats, petals on the wind, chimney
  smoke, a sky whale, kites and balloons. The galaxy has dust motes, three tiny Driftling parades
  and turning windmill sails. No bird ever crosses the map.
- **Each world's own character, moving.** In play the Cloud Sea's banners flutter, mushroom caps
  breathe their glow, crystals pulse, lagoons glint. On the map those materials stand still (the
  kits' life clocks never run there, and the islands' bobbing replaces the kits' own sway).
- **Mist and water.** Waterfalls in the levels end in spray and mist; on the map they simply fade out
  mid-air.
- **Threads and shrines.** The golden threads have a faint flow, but nothing travels along them; the
  lit shrines pulse on wall-clock time (they don't stop for reduced motion).

## What's already good, and stays

- The layout: five world clusters, clear world tags, lit shrines and threads; framing that keeps
  everything whole on every window from 820×1180 to 1440×900.
- The sky dome's spiral galaxy and nebulae, the comet ring, the mystery castle in its vortex.
- The neighbour far isles (castle village, temple, spire, forest) and the drifting shards.
- 122 fps on ultra at retina (`docs/perf/final-after.json`): the budget for this pass is ≥ 95 on
  ultra and ≥ 110 on medium.

## After the pass

Captured with `node scripts/galaxy-life-capture.mjs after`: `after/overview.jpg` (and `-b`, four
seconds on), `after/world-*.jpg`, `after/tablet-*.jpg`, `after/still.jpg` (reduced motion),
`after/low.jpg` (low preset) and `after/drift.webm` (the overview resting, then a flight to the
Meadow and on to the Cloud Sea, and home).

- **Clouds** (`galaxy/clouds.ts`): the islands now float over a sea of cumulus, lit from the sun:
  peach-cream tops, rose bodies, lilac undersides. Each world lies on a bed of them (the Cloud Sea's
  ruins on a deep one), every island's foot rises out of a collar of them (never past the lower
  third of its rock), banks drift between the worlds with gaps down to the glowing galaxy, a few
  heaps tower far off, and the far billows pale into the haze. Mist drifts between the worlds,
  spray gathers where the waterfalls thin out, and wisps stream past the camera in flight. They
  sink softly into whatever they meet, and leave the overview a clear view of the mystery.
- **Light** (`galaxy/light.ts`): soft shafts of sun slant down through the gaps, each fading in and
  out on its own; over three and a half minutes the sky, sea, clouds and light drift from golden
  to rose and back.
- **Life** (`galaxy/life.ts`): swifts over the Meadow and a flock crossing between worlds now and
  then, doves round the temple, gulls round Coral Cove, bats under the mushroom caps, glowing moths
  round the crystals, a sky whale and her calf swimming round the galaxy through the cloud sea,
  balloons and an airship round the Cloud Sea, fireflies round every shrine, cottages with chimney
  smoke on the Meadow, glints on the crystals, dust in the light.
- **The worlds' kits live as in play** (glows breathe, silk flutters, crystals pulse), the cove's
  lagoons lap and glint, threads carry glows toward the next shrine, lit shrines breathe and send
  out rings of light, and small far isles drift beyond the worlds.
- Reduced motion keeps all of it still; the low preset has about half the clouds and life.
  `?clouds=0`, `?shafts=0` and `?life=0` leave each part out; `?day=0..1` holds the day.

Frames (`docs/perf/galaxy-life.json`, best of several runs; `galaxy-life-base.json` is the same
session with the new parts off, `?clouds=0&shafts=0&life=0`): ultra 116 fps and medium 139 fps,
against 128 and 147 for the parts-off baseline in the same window (122 and 143 in
`final-after.json`): about 9 % on ultra and 6 % on medium for all of it, well inside the ≥ 95 / ≥ 110
budget. Draw calls 479 → 525. The machine was shared with other captures for most of the
pass; runs under that load come out much lower for both sides alike, so only the quiet window's
numbers are kept.
