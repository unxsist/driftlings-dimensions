# Driftlings: Dimensions — Godot test build 0.3.0

A trial of the game in Godot 4.7 (C#), not the real game. The web build at
https://driftlings.example stays the game. The point of this build is to see whether Godot
is the way to go, so what works and what doesn't is exactly what's wanted.

## New in 0.3: the Meadow complete
- **Every Meadow mechanic drawn:**
  - crumbling plank bridges, with a felt knot per crossing left; they fall away when used up;
  - garden gates that swing open while their switch stone glows;
  - lift columns (faint for a wisp, strong over a float-stone with its rune);
  - rope ladders up cliffs, cracked dig rings, posts and ropes where a bridge could go;
  - golden acorns to pick up;
  - the camera shakes when a bomb goes off.
- **Path hints:**
  - chevrons along the way the crowd will go, turning coral if it ends in a fall;
  - point at a fork to see where each way leads;
  - **H** switches between subtle, full and off.
- **Link markers:** a felt badge on a stake wherever a link needs a skill or is a mechanic.
- **Faster loading:** every island comes baked in the build, so a level skips its slowest step.
- **Graphics that adapt:**
  - four tiers (low, medium, high, ultra);
  - on a high-resolution screen, high draws the 3D at up to 4.2 megapixels and scales it up with
    FSR (ultra draws every pixel);
  - if your machine can't hold 45 fps, it steps down a tier by itself and remembers.
  - **F4** picks a tier yourself; then it stays put.
- **F3** now shows the frame times' median and 99th percentile (the slowest 1% of frames, which
  is what you feel as stutter), and each level adds a summary line to the hitch log.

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
- **H**: path hints (subtle, full, off).
- **F3**: frame rate, median and p99 frame times, hitches, the quality tier and how much of the
  window the 3D is drawn at. **F4**: the next tier down (round to ultra after low). **F11**:
  fullscreen.

## The hitch log
Every frame over 33 ms is written down, with what happened just before it, in `hitches.log`:
- **macOS**: `~/Library/Application Support/Godot/app_userdata/Driftlings- Dimensions (Godot test build)/hitches.log`
- **Windows**: `%APPDATA%\Godot\app_userdata\Driftlings- Dimensions (Godot test build)\hitches.log`
- **Linux**: `~/.local/share/godot/app_userdata/Driftlings- Dimensions (Godot test build)/hitches.log`

If it still hangs now and then, that file says when and after what; each level also adds a
summary line (median, p99, worst, load time). Please send it along.

## Worth telling
- Your machine (Mac model / GPU), and on F3: the **p99** and which **tier** it settled on, windowed
  and full screen. Try F4 to ultra too: does it hold?
- **Does it still hang?** When (loading, moving the camera, a skill, at random), and the F3
  hitch count after a level.
- How long a level takes to appear after you pick it (the first time, and a second time: the
  shaders are cached after the first run).
- How the skills look against the web build's.
- How the new mechanics, the path hints and the badges read: clear, too much, too little?
- Any shimmer or crawling (grass, the ground's texture, shadows) while you orbit the camera.
- Anything that breaks, sticks or looks wrong, and on which level.
