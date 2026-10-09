# Driftlings: Dimensions — Godot test build 0.4.0

A trial of the game in Godot 4.7 (C#). The web build at https://driftlings.example stays
the game for now. This build is the start of the full port: what works and what doesn't is exactly
what's wanted.

## New in 0.4: the whole map, sound, and the first of every world
- **The main menu:** the logo and a signpost with a plank for every way (Create and Community
  are still to come). Continue goes back to the last level you played.
- **The galaxy:** all five worlds as islands with a lantern shrine per level and golden threads
  between them, the neighbours' isles, the cloud sea with its spiral galaxy, the mystery castle in
  its vortex, the slow sunset, birds, the sky whale, balloons. Tap or click a world to fly there,
  a lit shrine to play. The world tags hang on ropes.
- **Sound:** every world's music and ambience, the Driftlings' voices, every sim event's sound,
  the win and lose stingers. Settings › Audio has the levels; **M** mutes.
- **Every world, playable:** all 26 campaign levels, each world with its own look, dressing,
  critters and air, and its mechanics drawn:
  - **Crystal Caverns** in their grotto: light beams from lamps through prisms to receivers and
    crystal doors, rune circles that warp, mine carts on their rails, miners' helmets with lamps;
  - **Cloud Sea:** updraft vents with spiralling winds, gusts across the gaps, kites flown up;
  - **Mushroom Forest** at night: spirit glass that wakes, bounce caps, lantern-bearers' light;
  - **Coral Cove:** the tide filling and draining the lagoons over the sandbars, Driftlings
    waiting on the shore, rafts and paddling, the lighthouse.
- **Gear and outfits:** every world dresses its Driftlings; the kite, raft, paddle and carried
  prism show.
- **The cards:** a level opens on its intro (what's new is marked seen); **Esc** or switching away
  pauses with a menu; the gear opens the settings board.
- **Tablets and touch** (this build runs on desktop, but plays on a touch screen):
  - the interface is laid out in points and fits an upright screen (the bottom controls stack);
  - one finger orbits, a tap acts; two fingers pinch to zoom, drag to pan, twist to turn;
  - with the guide in hand, the first tap near a fork opens its arrows, the next picks a way;
  - double-tap (or double-click) to follow a Driftling, or to look at a spot on the ground;
  - aiming at a Driftling that can take the skill in hand slows play a little (Settings ›
    Gameplay).
- **The camera:** three control schemes in Settings › Controls (orbit, strategy, glade), a flick
  keeps the ground gliding, **WASD**/arrows pan, **Q**/**E** turn, a trackpad pinches and scrolls.

## Starting it
- **macOS** (Apple Silicon or Intel): unzip and open `Driftlings- Dimensions (Godot test build).app`. It isn't notarised: the first time, right-click it,
  choose Open, then Open again. (Or in a terminal: `xattr -dr com.apple.quarantine Driftlings*.app`.)
- **Windows**: unzip and run `Driftlings.exe`. SmartScreen may ask: "More info", then "Run anyway".
- **Linux / Steam Deck (desktop mode)**: unzip and run `./Driftlings.x86_64`.

## Playing
- **Space**: let them out, then pause. **1–9**: pick a skill. **F**: speed. **R**: restart.
  **N N**: nuke. **Esc**: the pause menu.
- **Drag**: orbit. **Right-drag** (or Shift-drag): pan. **Wheel**: zoom.
- To give a skill: pick it on the shelf, then click (or tap) a Driftling. The guide: bring the
  pointer near a fork (or tap it), its arrows open, pick one to plant a signpost.
- **H**: path hints (subtle, full, off). **F3**: frame times and the quality tier. **F4**: the next
  tier down. **F11**: fullscreen.

## The hitch log
Every frame over 33 ms is written down, with what happened just before it, in `hitches.log`:
- **macOS**: `~/Library/Application Support/Godot/app_userdata/Driftlings- Dimensions (Godot test build)/hitches.log`
- **Windows**: `%APPDATA%\Godot\app_userdata\Driftlings- Dimensions (Godot test build)\hitches.log`
- **Linux**: `~/.local/share/godot/app_userdata/Driftlings- Dimensions (Godot test build)/hitches.log`

## Worth telling
- How the galaxy and the menu feel against the web's, and how the music and sounds sit.
- Each world's levels: what's missing or looks wrong next to the web build.
- On a touchscreen laptop or tablet, if you have one: how the gestures feel.
- Any hang or stutter (F3's p99 and the hitch log), and anything that breaks or sticks.
