# Driftlings: Dimensions — Godot test build 0.7.0

Driftlings: Dimensions is a native game now (Windows, macOS, Linux and iPad). The browser game is retired.
There is no public community server: Community and the boards say they are out of reach.
What feels off is exactly what's wanted.

## New in 0.7: the web game's polish, and the native game made whole
- **Driftlings stand on the ground:** feet fitted to the island as drawn (eased over steps, out of
  rock faces, leaning into slopes, ducking under roofs), soft shadows under them, slabs where a path
  was left bare, and falls, lifts and climbs shaped clear of the rock. Floating feet went from one
  walker in 4–7 to one in 100.
- **A window through the hills:** terrain, grass and the home tree dissolve between the camera and
  what it looks at.
- **Signposts and lanterns** at the junctions and by home; **the bomber's bomb** (hugged, fuse
  sparking) and **the wisp in its jar**.
- **Signing in works natively:** the browser shows a one-time code, the game takes it (Community ›
  account › I have a code).
- **Bring your browser progress:** the website offers your browser game's stars, lessons and
  islands as a file; Settings › Account › Bring in your browser progress.
- **The galaxy** turns with the iPad, Driftlings stroll on the open worlds' home isles, a glow
  under each world, trackpad zoom. **Quit** on desktop. **Delete** your own island, **watch** a
  ranked run from a board. "Stuck?" help after retries; Create imports and exports on the iPad;
  the hub and the editor are quiet; nothing says "reload the page" any more.

## New in 0.6: the iPad, and everything the port had left out
- **The iPad:** built on a Mac with `scripts/port/ios.sh` (see `docs/engine-port/IPAD.md`).
  Settings on a tablet is a short board, one column of what matters there; the felt tabs tuck
  under the frame's log (they floated); Create held upright has its tool rail back; the buttons
  along the bottom stay clear of the home gesture; a finger always turns the island.
- **Path hints never pile up:** a path the crowd walks there and back keeps each way to its own
  side, and a junction's traced ways no longer lie over the crowd's chevrons. Settings › Gameplay
  › Path hints works (H changes it).
- **Rewind** (Z, or its button): five seconds back, three times a level.
- **Play tells you what's going on:** what a click will do or why it can't, the target's badge,
  the ring in the skill's colour, the bomber's countdown, nuke's "press again", the cheers ("three
  in a row!", a hero's blast, a treasure found…), a "?" on each skill (or a long press) for how it
  works, tapping a path's marker for how it works, the portal's and home's tags in the first
  levels, sounds for signposts and for a click that can't work, the sign in your language.
- **Every setting does what it says:** play keys follow Settings › Controls; Fast start, Tips,
  Start levels, Colour-safe skills, High contrast and Performance stats (F3 steps through them)
  all work; Reduce motion stills everything that moves; the galaxy and Create follow the look
  sliders, shadows and frame cap.
- **Smaller things:** the keys stay with the cards while one is open; Space held to pan no longer
  pauses; restart puts the speed and the first skill back; a loss offers "Watch how"; the results
  card waits a moment after a win's burst; a shared island's refusal is in your language.

## Already in 0.5 and before
- Every screen: the main menu over the living title island, Create, the community hub and
  leaderboards, How it works and the first lesson.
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
- **Z**: rewind 5 s. **H**: path hints (subtle, full, off). **F3**: frame rate, then frame times and
  the quality tier, then off. **F4**: the next tier down. **F11**: fullscreen. Every key can be
  changed in Settings › Controls.

## The hitch log
Every frame over 33 ms is written down, with what happened just before it, in `hitches.log`:
- **macOS**: `~/Library/Application Support/Godot/app_userdata/Driftlings- Dimensions (Godot test build)/hitches.log`
- **Windows**: `%APPDATA%\Godot\app_userdata\Driftlings- Dimensions (Godot test build)\hitches.log`
- **Linux**: `~/.local/share/godot/app_userdata/Driftlings- Dimensions (Godot test build)/hitches.log`

## Worth telling
- How the galaxy and the menu feel against the web's, and how the music and sounds sit.
- Each world's levels: what's missing or looks wrong next to the web build.
- On the iPad: how the gestures feel, anything the short settings board misses, anything that
  sits under a finger or the home bar.
- Any hang or stutter (F3's p99 and the hitch log), and anything that breaks or sticks.
