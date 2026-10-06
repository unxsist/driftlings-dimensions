# Driftlings: Dimensions — Godot test build 0.2.0

A trial of the game in Godot 4.7 (C#), not the real game. The web build at
https://driftlings.example stays the game. The point of this build is to see whether Godot
is the way to go, so what works and what doesn't is exactly what's wanted.

## New in 0.2
- **Smoother:** levels load behind a loading card, on a background thread; everything that can
  appear in play (Driftlings, planks, signposts, the results card…) is drawn once while it's up,
  so nothing has to be prepared mid-game; steady play makes next to no garbage for the .NET
  collector; the code ships precompiled, and the shaders are baked into the build.
- **Skills you can see:** shovels, pickaxes and umbrellas in hand; an umbrella furled on a
  floater's back, a rope coil on a climber, a stack of planks on a builder that shrinks as it
  builds, a sparking fuse on a bomber (which swells in its last second), a signpost held up by a
  guide. Planks spring into place. Bubbles from the portal, a wobble at the cliff edge, a squash
  on landing, a loose single file instead of beads on a wire.
- **The brooks** and their waterfalls, with mist (Garden Gate, Lantern Terraces).
- **Dirt and puffs:** bashing and digging throw soil, landings and splats puff, home and signposts
  sparkle.

## Starting it
- **macOS** (Apple Silicon or Intel): unzip and open `Driftlings- Dimensions (Godot test build).app`. It isn't notarised: the first time, right-click it,
  choose Open, then Open again. (Or in a terminal: `xattr -dr com.apple.quarantine Driftlings*.app`.)
- **Windows**: unzip and run `Driftlings.exe`. SmartScreen may ask: "More info", then "Run anyway".
- **Linux / Steam Deck (desktop mode)**: unzip and run `./Driftlings.x86_64`.

## Playing
- The menu lists the Meadow's ten levels. The note beside each says what isn't drawn yet.
- **Space**: let them out, then pause. **1–9**: pick a skill. **F**: speed. **R**: restart.
  **N N**: nuke. **Esc** or the red home button: back to the menu.
- **Drag**: orbit. **Right-drag** (or Shift-drag): pan. **Wheel**: zoom.
- To give a skill: pick it on the shelf, then click a Driftling. The guide: bring the pointer near
  a fork, its arrows open, click one to plant a signpost.
- **F3**: frame rate, what a frame costs, and the hitch count (frames over 33 ms since the level
  started, the worst one, .NET collections, pipelines compiled in play). **F4**: step the quality
  down (high, medium, low). **F11**: fullscreen.

## The hitch log
Every frame over 33 ms is written down, with what happened just before it, in `hitches.log`:
- **macOS**: `~/Library/Application Support/Godot/app_userdata/Driftlings- Dimensions (Godot test build)/hitches.log`
- **Windows**: `%APPDATA%\Godot\app_userdata\Driftlings- Dimensions (Godot test build)\hitches.log`
- **Linux**: `~/.local/share/godot/app_userdata/Driftlings- Dimensions (Godot test build)/hitches.log`

If it still hangs now and then, that file says when and after what. Please send it along.

## Worth telling
- Your machine (Mac model / GPU) and the **fps on F3** at high quality, windowed and full screen.
- **Does it still hang?** When (loading, moving the camera, a skill, at random), and the F3
  hitch count after a level.
- How long a level takes to appear after you pick it (the first time, and a second time: the
  shaders are cached after the first run).
- How the skills look against the web build's.
- Anything that breaks, sticks or looks wrong, and on which level.
