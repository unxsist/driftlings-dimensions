# Paths: what a new player can't tell

A level from every world played at the four screen sizes the game is made for (1440×900,
1280×720, 1180×820 and 820×1180 portrait), at the opening view a few seconds in, and again with the
guide in hand and the pointer at a junction: `scripts/paths-capture.mjs`, shots in `before/` (all
on one sheet: `before/contact.jpg`). What follows is what those pictures (and playing) don't tell a
newcomer.

## Where the paths go

- **Which way the crowd will go is invisible.** The trails are worn dirt, the same both ways, and
  nothing says which way a Driftling walks them, where a junction will send it, or where the crowd
  ends up if you do nothing. In *Three Hollows* (`before/three-hollows-1440x900.jpg`) three ways
  lead down and only the hint pill says "the quick one is a long way to fall". The only cue is the
  faint golden chevron a little way past each junction (*Show junction defaults*), which at the
  opening zoom is a few pixels and reads as part of the trail's texture.
- **Junctions only explain themselves with the guide in hand, and only up close.** With the guide
  selected and the pointer near a junction its arrows open (`before/*-junction.jpg`), but nothing
  shows *where each arrow leads* beyond the next metre. At the opening zoom on a tablet the arrows
  are small and sit under the hint pill in *The Garden Gate* (`before/garden-gate-1180x820-junction.jpg`).
- **Paths read poorly on dark and busy worlds.** In the Crystal Caverns and the Mushroom Forest
  (`before/glimmer-mine-1440x900.jpg`, `before/moonlit-spires-1280x720.jpg`) the trails are dark on
  dark grass, under glowing crystals and caps: where the walkable network runs is guesswork. In
  Coral Cove (`before/cove-low-tide-1180x820.jpg`) the sand trails are the colour of the beach, and
  the sandbar crossings between the pools don't look like paths at all.

## Up, down, one way

- **Drops look like any other edge of the island.** A lip where a path leads off a cliff (fatal
  without an umbrella, or a safe hop) isn't marked: the island has cliffs everywhere, and from the
  opening view a path running to a lip looks like a dead end. The only warning is the Driftling
  wobbling with fear at the lip, once it's there.
- **One-way links aren't shown as one way.** Drops, digs, climbs, lifts, bounce caps, carts,
  gusts and updrafts only go one way; nothing on them says which.
- **Climbs and lifts don't read as ways up** until someone uses them: a rope on a cliff face is
  small and dark; a float stone's column of light reads better, a wisp lift's faint shimmer not
  at all.

## What needs a skill

- **The places a skill opens aren't marked as such.** A bridge gap (two posts and a sagging
  rope), a tunnel hill, a crumbly wall, a cracked floor, an updraft vent, spirit glass: each has
  its own dressing, but none says *which skill* it wants, and the dressing is easily lost among
  the scenery (the tunnel hill in *Three Hollows* looks like the other hills; the cracked dig floor
  is a faint ring in the grass). The shelf's skill icons and the world never point at each other.
- **Mechanics (gates and their switch stones, rune stones, doors, tides)** are introduced once, on
  the intro card, and then must be recognised in the world by their props alone.

## Walkable or scenery

- **Lots of things look like paths and aren't.** Worn patches round homesteads, the dirt rings of
  props, flower-lined grass strips and the Cloud Sea's stone steps and terraces read like paths;
  the real network has no look of its own beyond "a slightly darker trail"
  (`before/kite-hill-1440x900.jpg`).

## The Driftlings themselves

- **At the opening zoom they are hard to find at all.** In half the opening shots (*Three
  Hollows*, *Glimmer Mine*, *Kite Hill*, *Moonlit Spires*) six or seven Driftlings are out and
  none can be picked out without searching: they are 19–26 px tall at 1280×720 (feet to hat),
  green-hatted on green grass, blue on dark blue-green moss; the flowers lining every path stood
  as tall as they are, and the opening view puts the portal's end of the path under the HUD's
  sign and beam on the laptop sizes. Measured in `docs/visibility/`.

## How it works, where you need it

- **The demos are good, and hidden.** The intro card plays the new things' demos once; after
  that they're behind *Pause → How it works*, or a long press or right click on a skill's disc,
  which nothing tells you about. After a failed attempt or a restart, nothing offers them.

## What was done about it

Shots after the change are in `after/` (same captures, with the hints on their default setting):

- **Path hints**, stitched in felt thread on the ground (Settings › Gameplay › *Path hints*:
  *full*, *subtle* (the default) or *off*):
  - chevrons along the way the crowd will go from the portal as things stand, a slow swell running
    along them toward where it ends; worked out live from the sim (signposts planted, links
    opened, gates held, the tide), and warning coral on the last stretch when it ends in a fall;
  - with *full*, a running stitch along every path a Driftling can walk (what's walkable, and
    what's just scenery);
  - pointing at a junction (and brighter with the guide in hand), each way out traced to where it
    leads: to the next junction, home, a fall, or a link a skill must open; the way under the
    pointer brightest.
- **Link markers**: a felt badge on a little stake beside the start of every link that asks
  something (the same felt and icon as the skill's disc on the shelf, or the mechanic's dot from
  *How it works*): bridge gaps, tunnel hills, crumbly walls, dig floors, climbs, lifts, updrafts,
  spirit glass, lagoons, gusts, drops (a drop too high to land from shows the umbrella on coral
  felt), gates, runes, doors, bounce caps, carts and tides. A link opened for good loses its
  marker. Pointing at one names it; clicking or tapping it opens its demo.
- **The demos where you need them**: a small "?" on every skill disc on the shelf; a *How it
  works* chip over the shelf while you play a level that brought in something new; a *Watch how*
  on the results card after a failed attempt; and the chip again (with a nudge) after a restart.
