# Driftlings: Dimensions — Godot test build 0.1.0

A trial of the game in Godot 4.7 (C#), not the real game. The web build at
https://driftlings.example stays the game. The point of this build is to see whether Godot
is the way to go, so what works and what doesn't is exactly what's wanted.

## Starting it
- **macOS** (Apple Silicon or Intel): unzip and open `Driftlings- Dimensions (Godot test build).app`. It isn't notarised: the first time, right-click it,
  choose Open, then Open again. (Or in a terminal: `xattr -dr com.apple.quarantine Driftlings*.app`.)
- **Windows**: unzip and run `Driftlings.exe`. SmartScreen may ask: "More info", then "Run anyway".
- **Linux / Steam Deck (desktop mode)**: unzip and run `./Driftlings.x86_64`.

## Playing
- The menu lists the Meadow's ten levels. **First Steps is the finished one**; the others play by
  the real rules, with some of their mechanics not drawn yet (the note beside each says what).
- **Space**: let them out, then pause. **1–9**: pick a skill. **F**: speed. **R**: restart.
  **N N**: nuke. **Esc** or the red home button: back to the menu.
- **Drag**: orbit. **Right-drag** (or Shift-drag): pan. **Wheel**: zoom.
- To give a skill: pick it on the shelf, then click a Driftling. The guide: bring the pointer near
  a fork, its arrows open, click one to plant a signpost.
- **F3**: frame rate and what a frame costs. **F4**: step the quality down (high, medium, low).
  **F11**: fullscreen.

## Worth telling
- Your machine (Mac model / GPU) and the **fps on F3** at high quality, windowed and full screen.
- How long a level takes to appear after you pick it.
- Does First Steps look and feel like the web build's? Anything off (colours, blur, scale, the
  Driftlings, the camera, the HUD)?
- Anything that breaks, sticks or looks wrong, and on which level.
