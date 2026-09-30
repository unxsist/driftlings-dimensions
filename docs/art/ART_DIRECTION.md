# Driftlings: Dimensions — Art Direction Reference

Chosen UI direction: **B · Lantern-lit felt** (picked 2026-09-29).
The game is called **Driftlings: Dimensions** (renamed 2026-09-30); its logo is
`ref/logo-driftlings-dimensions.png` (transparent) — `ref/logo-driftlings-dimensions-impression.png`
shows it in context. The creatures are **Driftlings**: round, fluffy green felt heads, cream faces.
Colour: **Sunset Portal** (picked 2026-09-30, from three directions in `docs/palette/review/`):
the logo's own palette, a lilac-to-peach sunset, violet and cyan portal magic, deep moss felt
and honey wood, replacing the earlier dusty pastels.
Reference images live in [`docs/art/ref/`](ref/). This document is the written analysis of them:
the things to match, to borrow, and to avoid. When in doubt, look at the picture.

| File | What it is |
|---|---|
| `ref/ui-hud-lantern-felt.png` | In-game HUD over a level |
| `ref/ui-main-menu-lantern-felt.png` | Main menu over the title island |
| `ref/ui-settings-lantern-felt.png` | Settings screen (Audio tab) |
| `ref/map-galaxy-full.png` | Galaxy: all four worlds + the mystery isle |
| `ref/map-world-cluster.png` | A world up close: level islands and shrines |
| `ref/world-meadow-brooks.png` | Meadow & Brooks concept sheet |
| `ref/world-crystal-caverns.png` | Crystal Caverns concept sheet |
| `ref/world-cloud-sea-ruins.png` | Cloud Sea & Sky Ruins concept sheet |
| `ref/world-mushroom-forest.png` | Mushroom Forest at Night concept sheet |
| `ref/props-attributes.png` | Path & skill props kit |

---

## 1. The overall feel

- **Cozy, glowing, handmade.** Everything looks touchable: felt, pale birch and driftwood,
  rope, paper lanterns, mossy stone. Nothing is glossy, sharp or plastic.
- **Warm light against a sunset sky.** Golden-hour peach, pink and lilac skies (daytime worlds
  never go past golden hour), warm amber lantern light, violet and cyan portal glow, soft
  bloom. Colours are rich, not dusty: the game should sit comfortably next to the logo.
- **Dioramas.** Each level is a floating island seen from above at an angle, richly dressed,
  with waterfalls spilling off the edges, and roots and vines hanging underneath.
- **Life everywhere.** Lemmings in little groups, campfires, fireflies, birds, sheep,
  butterflies, smoke from chimneys.

## 2. UI — Lantern-lit felt

### Materials and palette
- **Wood:** warm honey wood (`#f6dcb0` → `#e4b87c` → `#c08448`), *not* dark brown. Rounded
  plank ends, visible grain, small knots. Leaves and vines creep over the ends.
- **Felt:** rich felt with visible fibres and a **dashed running stitch** 3–5 px inside
  the edge. Felt colours: cream `#f7e4c2`, sage `#8cc860`, moss `#4e9a2c`, rose `#f27c8c`,
  pink `#ff8cc0`, sky `#58b2f2`, lilac `#a57cf2`, butter `#ffc93c`, peach `#ffa56c`, coral
  `#ff6e58`, teal `#3ecfc6`, gold `#ffbf2a` (the sprites: `tools/blender/ui_sprites.py`).
- **Rope:** twisted hemp (`#b99c6e`), used to hang things.
- **Lantern glow:** warm amber `#ffc04a` with a soft halo; small paper lanterns hang in the UI's
  corners.
- **Type:** rounded, friendly handwritten serif for headings (the mock looks like a soft
  hand-lettered face; Google Fonts candidates are *Patrick Hand* for labels and *Fredoka* or
  *Grandstander* for headings). Warm brown ink `#4a2818` / `#52291a`, never black.

### HUD (`ref/ui-hud-lantern-felt.png`)
- **Top beam:** a thin horizontal wooden beam across the top edge. Paper lanterns hang from it
  on short ropes, one at the far left and one at the far right, gently swaying.
- **Level sign (top-left):** a pale driftwood plank hung from the beam by two ropes, with a
  little flower and leaves on its corner. It shows the level name in the handwritten face, and
  a row of **little felt lemming faces** (green fluffy heads) as the saved counter: filled
  faces are home, faded silhouettes are still to save.
- **Buttons (top-right):** round felt buttons in muted pastels (cream settings gear, sage map,
  blue pause, rose home) with embroidered dark icons and a stitched rim. They sit on a short
  branch/shelf with vines, and a lantern hangs below.
- **Skill shelf (bottom):** a long pale plank with rounded ends and leaf sprigs, holding a row
  of **round felt patches**, each a different pastel with an illustrated icon: signpost
  (guide), bridge (builder), pickaxe (basher), shovel (digger), umbrella (floater), bomb
  (bomber), rope coil (climber), wisp swirl (wisp). Each has a stitched ring, and its count sits
  on a small wooden tag below. The **selected patch** is larger, lifted, with a warm golden
  glowing ring.
- The HUD frames the view; it never covers the middle. The world stays the star.

### Main menu (`ref/ui-main-menu-lantern-felt.png`)
- **The live title island:**
  - The lantern-tree home on the left: huge, with many lanterns in the crown, round glowing
    windows, a stone chimney with smoke, and a porch with steps and a mailbox.
  - The **stone-arch portal** in the middle, with a **blue-violet spiral vortex** inside (the
    spiral is clearly visible: this is the target for our portal core).
  - Lemmings sitting round a small campfire, one strumming a guitar; others on the porch and
    the path.
  - A plank bridge to the left, waterfalls off the front edge, twilight lavender/peach sky
    with distant floating castles.
- **Logo:** `ref/logo-driftlings-dimensions.png`, floating over the scene with a slow bob.
  "Driftlings" in fluffy **moss-green felt letters** with gold stitching, "Dimensions" in
  **rust felt** on a cream felt banner, framed by a mossy stone arch around a **violet, magenta
  and cyan galaxy swirl**, with lanterns, stars, flowers, two Driftlings peeking over the top
  and a sparkle trail orbiting the whole thing. Its colours set the game's palette.
- **Menu:** felt tags (cream, peach, rose, lilac) hanging one below another on a rope ladder
  down from the banner. Each has an icon at the left (gold play triangle, lemming face,
  planet, gear, book). The hovered item gets a warm golden glowing edge. Items: Play,
  Continue, Galaxy, Settings, Credits.

### Settings (`ref/ui-settings-lantern-felt.png`)
- A big **cream felt board** with a stitched edge inside a chunky driftwood frame; vines,
  flowers, a little bird and a sitting plush lemming decorate the frame. Paper lanterns hang
  on both sides.
- **Tabs** along the top: felt tabs with icons (Graphics, Audio, Controls, Gameplay,
  Accessibility). The active tab is **sage/moss green felt**, raised and glowing; the others
  are beige.
- **Section title** on a small felt label with leaves.
- **Sliders:** a row per setting (icon · label · slider · value). The track is beige felt, the
  fill is a **dashed-stitch coloured ribbon** (green, rose, blue, butter, lilac per row), and the
  knob is a round **wooden button with an engraved leaf**. The percentage sits at the right.
- **Toggles:** a pill switch. On is green felt with "On" and a wooden leaf knob on the right;
  Off is beige with the knob on the left.
- **Keybindings** in a right-hand column: stitched rows with **wooden keycaps** ("Ctrl" + "M").
- **Bottom:** a wooden "Back" plank with an arrow (left) and an "Apply Changes" green felt button
  with a tick (right).

## 3. Maps

### Galaxy (`ref/map-galaxy-full.png`)
- A **sunset cloud sea** (pink, peach, violet) with a **spiral galaxy** (the logo's swirl)
  glowing up through the gaps, and violet starry space with nebulae above.
- **Alive:** a sparkle comet trail orbits all four worlds (the logo's swoosh), shooting stars,
  drifting cloud puffs, each world's own motes (fireflies, crystal sparkles, wind wisps, glowing
  spores), dust trickling off island roots, waterfalls, turning windmill sails, islands bobbing
  on their own, and Driftlings strolling the home islands.
- Four **world clusters**:
  - **Meadow** (front-left): green, with the great lantern tree and brooks.
  - **Crystal Caverns** (left-mid): purple and teal crystals glowing inside dark rock, with
    waterfalls.
  - **Cloud Sea Ruins** (top-centre): white temple and colonnades with a **glowing star-spire**
    and halo rings, light ribbons.
  - **Mushroom Forest** (right): giant glowing magenta and teal mushrooms.
- **Levels** are small **golden lantern shrines** on the islands, joined by **glowing golden
  threads** that arc between islands.
- **The mystery isle:** far top-right, a **dark castle on an island inside a purple spiral
  galaxy vortex**, faint and ominous but pretty. Lots of tiny rock shards float everywhere.

### World cluster (`ref/map-world-cluster.png`)
- About eight level islands per world. Each has a **stone lantern shrine** (a little
  pagoda-like stone lantern).
  - **Lit gold:** done or available.
  - **Unlit grey stone:** locked.
  - **The next level** glows brightest, with a **golden ring** on the ground.
- A glowing golden path thread and small plank or rope bridges connect the islands.
  Waterfalls and ponds, and every island has its own character: a cherry blossom tree, a
  cottage village with sunflowers, stone arches with crystals, a well, a pond.
- Neighbouring worlds float in the background (crystal isle, white temple, mushrooms).

## 4. Worlds

### Meadow & Brooks (`ref/world-meadow-brooks.png`)
- **Palette:** Meadow Green `#9cc05a`, Sage Green `#a3ad7a`, Moss Green `#6e8a45`, Stone Cream
  `#e6d6b3`, Sky Blue `#8fb7dd`, Cloud White `#f1efe8`, Warm Gold `#f3c35a`, Sunset Peach
  `#f5a98b`.
- **Terrain:** terraced islands whose **cliffs are stacked squarish cream stone blocks**
  (ashlar-like, soft edges), not smooth rock. **Sandy dirt paths** wind between tiers, with
  **stone stairs** cut into the cliffs. Brooks run in channels with waterfalls off the edges,
  and gnarly roots hang beneath.
- **Props:**
  - signposts (2–3 arrows), plank bridges with rope rails, stepping stones, mossy boulders
  - lantern posts, beehives (skep and box), a small stone windmill, reeds, lupins
  - fences, a water wheel, sheep
- **Landmark:** the lantern-tree home on the top tier.
- **Vertical traversal** (from the sheet): upper meadow (the destination), ramps and paths
  (gentle slopes), cliffs and stairs (connect tiers), lower brooks (waterfalls and hidden
  areas).

### Crystal Caverns (`ref/world-crystal-caverns.png`)
- **Palette:** Deep Indigo `#27306a` (night, stone, shadows), Crystal Teal `#3fc7c9` (crystals,
  water), Rose `#d8559e` (warm crystals), Warm Lantern Gold `#e8b448`.
- **Setting:** hollow floating islands with vast caves inside. Sunbeams fall through openings,
  **glowing crystal clusters** (blue, violet, pink) light the walls, and there are underground
  lakes, **mine-cart tracks**, rope bridges, wooden walkways, lantern posts, crystal
  signposts and glowing mushrooms and moss.
- **Light study:** daylight shafts from above, crystal scatter (coloured light), and warm
  lantern pools.

### Cloud Sea & Sky Ruins (`ref/world-cloud-sea-ruins.png`)
- **Palette:** Cloud White `#f5f3ef`, Sky Blue `#8fbfe8`, Sunrise Peach `#f6bd96`, Sandstone Gold
  `#d9bf86`, Soft Violet Glow `#a88fe0`.
- **Setting:** ancient white/sandstone ruins drifting above an endless cloud sea: arches,
  colonnades, broken pillars overgrown with vines and flowers. **Floating rune stones** cast
  vertical light columns, and there are sky docks with sails, banners, wind chimes, kites, bird
  nests, petals drifting in the wind.
- **Rune lift diagram:** this is exactly our **float stone / wisp lift**. The lemming steps
  into the light column and is carried up by "rune wind". Use it for lift visuals.
- **Lemming variant:** scarf and goggles with a satchel.

### Mushroom Forest at Night (`ref/world-mushroom-forest.png`)
- **Palette:** midnight blue `#131a44`, teal glow `#34e0cf`, magenta `#d44fc6`, lantern amber
  `#ffae42`, moonlight silver `#dfe5f2`.
- **Setting:** giant bioluminescent mushrooms (magenta, teal, orange caps) as trees, platforms
  and houses. There are glowing shelf fungi, paper lanterns strung between caps, mushroom
  cottages with round windows, fireflies and spores, a full moon, and mist.
- **Spirit-glass bridges:** translucent and faint outside lantern light, solidifying where
  the lantern light touches them. This is exactly our **lantern-bearer / spirit bridge**
  mechanic (the three-step diagram: faint, then activating, then solid).

## 5. Props kit (`ref/props-attributes.png`)
- **Junction signposts** with 2, 3 and 4 arrows. Weathered wood with painted icons (house,
  tree, mountain, castle, spiral), a lantern on top, vines, a ribbon, flowers at the base.
  → **The junction marker in game.**
- **Guide Arrow (marker):** a glowing golden arrow on a stake in a stump, with magical sparkles
  swirling up. → **Use this for the guide's pointing** instead of flat arrows on the ground.
- **Plank bridges** (short and long): chunky planks, posts wrapped in rope, rope rails, moss.
- **Skill items:**
  - pickaxe with a red ribbon
  - shovel
  - **patched umbrella** (blue and cream patches)
  - **bomb with a red bow and a bunny face**
  - coiled rope with a hook
  - **wisp spirit in a corked jar** (a cute little ghost)
  - **floating rune stone** (a diamond stone with a swirl rune and a light column)
- **Terrain props:**
  - mossy boulders with flowers
  - a **breakable rock wall** of crumbling stacked blocks (our blast wall)
  - stepping stones (path segments)
  - fences with banners and hanging lanterns
  - lantern posts (a single hook, and a double with a banner)

## 6. The lemming (from all the images)
The images consistently show the lemming as a **round, fluffy, moss-green felt creature**. It
has a cream face, big dark shiny eyes, small cheeks and a tiny body, often with a satchel or
backpack, sometimes blue overalls. It looks more like a little moss-ball spirit than our
current blue-body/green-tuft lemming. **Consider for Gate C:** a greener, rounder, fluffier V5
with world outfits (scarf and goggles for the cloud sea, a lantern hood at night, a miner's
lamp in the caverns).

## 7. Decisions this implies
- **Gate B UI** follows section 2 closely: pale wood, pastel stitched felt, rope, paper lanterns,
  felt lemming-face counters, and wooden keycaps and leaf knobs in settings.
- **Galaxy / world map** follows section 3: pastel cloud sea, four clusters, golden shrine
  levels joined by glowing threads, the dark vortex isle.
- **The main menu** is the live title island from section 2 (home, portal with spiral,
  campfire lemmings, felt banner logo, hanging felt tags).
- **Gate C** models are listed in section 5 (signposts, guide arrow, rune stone, wisp jar,
  bomb with bow, patched umbrella, block cliffs, windmill, beehives…). The portal core should
  become a clear **spiral vortex**.
