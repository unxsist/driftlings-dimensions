# Driftlings: Dimensions — Godot test build 0.5.0

A trial of the game in Godot 4.7 (C#). The web build at https://driftlings.example stays
the game for now. This build is the start of the full port: what works and what doesn't is exactly
what's wanted.

## New in 0.5: every screen of the game
- **The main menu over the living title island:** Driftlings walk from the portal to the
  lantern-tree home, friends sit round a crackling campfire, the camera sways; the island is
  framed in the room the logo and signpost leave, wide or upright.
- **Create, the island editor:** all ten tools (paths, shape, links, ways, land and water, light,
  dress, sky, rules, checklist), undo and redo, the island regrowing as you edit, a live check of
  what a level left alone does, My islands (drafts kept on this machine), test play, and sharing
  (it plays your kept clear again first). Made for a finger as much as a mouse: tap places, drag
  moves, a long press opens the menu, two fingers move the camera.
- **Community:** the islands hub (browse, search, worlds, an island's page: play, like, share,
  report, its board), the campaign's leaderboards, your account (name, statistics on or off in
  Settings › Account). Finished runs are sent and ranked; the intro, results and shrine cards
  show the boards.
- **How it works:** every skill and mechanic with a live demo of Driftlings doing it, from the
  intro card's book and the pause menu. The intro card plays what's new beside its words.
- **The first lesson:** someone new is taken to a little islet first, where a coach walks them
  through looking round, letting the Driftlings out and showing them home (Settings › Gameplay
  plays it again).
- **The iPad build** is ready to try on a Mac: `scripts/port/ios.sh` (see
  `docs/engine-port/IPAD.md` in the repo).

## Already in 0.4
- The galaxy, the sound, every world playable with its mechanics, gear and outfits, the cards,
  touch play and the camera schemes.

## Starting it
It needs a GPU with Vulkan (Windows, Linux) or Metal (macOS). Without one, Godot falls back to
OpenGL, where the mist, glows and colour grading come out wrong.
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
