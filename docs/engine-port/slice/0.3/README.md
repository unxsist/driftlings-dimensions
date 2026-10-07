# Test build 0.3: the Meadow complete

The third test build of the Godot port (branch `godot-slice`). It draws every mechanic the
Meadow's ten levels use. It also takes on four lessons from another native project: ship baked
data, judge smoothness on the 99th percentile, pick quality tiers by measurement, and check the
look against goldens.

| | |
|---|---|
| ![](crumbling-crossing.jpg) | Crumbling Crossing: the old plank bridge, a felt knot per crossing left, its lilac markers |
| ![](wisp-lights.jpg) | Wisp Lights: the lifts' columns, the gate, link markers |
| ![](knock-and-dig.jpg) | Knock and Dig mid-play: the dig and drop markers, the crowd's chevrons, a guide's signpost |
| ![](first-steps-play.jpg) | First Steps: once the guide stands at the fork, the chevrons lead home |
| ![](low-tier.jpg) | The low tier: no shadows, a quarter of the grass, no bloom or tilt-shift |

## The mechanics

- **Link props** (`Play/LinkProps.cs`, from `path/linkProps.ts`):
  - lifts: a column of light, with motes drifting up it, faint for a wisp's and strong for a
    float-stone's; the float-stone's rune hangs from the cloud kit over its pedestal;
  - climbs: rope ladders with vines;
  - digs: cracked rings;
  - a bridge-to-be's posts and ropes;
  - crumbling bridges: knots, loosening planks, the fall;
  - garden gates with their glowing switch stones;
  - golden acorns.
- **Path hints** (`Play/PathHints.cs`, `Play/Flow.cs`, from `path/pathHints.ts`, `path/flow.ts`):
  - the crowd's route as chevrons, coral where it ends in a fall;
  - the running stitch along every walkable path (full mode);
  - each way out of the junction under the pointer, traced to where it leads.
- **Link markers** (`Play/LinkMarkers.cs`, from `path/linkMarkers.ts`): one atlas of badges,
  painted at load from the UI kit's discs and icons (the mechanics' icons from their SVG
  strokes); stakes and badges are two draws.
- **Explosions** shake the camera (`Gfx/CameraRig.Shake`), as the web build does.

All ten Meadow levels end their solutions on the TypeScript's run hashes.

## The four lessons

| Lesson | In the port |
|---|---|
| Bake expensive static data ahead, keyed by a hash of its inputs, so a stale bake is never used | `World/BakedIslands.cs`. The release bakes every island (`--bake-islands`). The key is the level file plus a hash of the rules' sources, made at build time (`Driftlings.csproj`'s `RulesStamp`), so debug, release and precompiled builds agree. A miss bakes at load and keeps it in `user://baked/`. The release then checks its own build (`--check-islands`). Three Hollows here: bake 4.4 s → 26 ms, ready in 3.1 s instead of 7.4 s. |
| Gate on p99, not the mean | `Tools/HitchLog.cs` keeps the last 1,200 frames (for F3) and a histogram over the level. On close, the level writes a summary line (median, p99, worst, hitches, load time) to `hitches.log`. |
| Quality tiers as a table of knobs, render below native and upscale, a measured ladder | `Gfx/Quality.cs`: low, medium, high, ultra. Each sets the 3D's pixel budget (FSR 1 up to the window), SSAO, shadows, bloom, tilt-shift, grass and AA. The ladder steps down while the median frame is over 22 ms or the p99 over 40 ms, and remembers the tier per machine. F4 picks one by hand and turns the ladder off. |
| Golden images, seeded effects, a lock for shared machines | `scripts/port/golden.sh`: eight captures on a fixed clock (`--fixed-fps 10`), compared by SSIM and mean Lab difference with `docs/engine-port/golden/`. Run to run they differ by SSIM 0.997, ΔE 0.07; the limits are 0.97 and 1.5. The dirt's random numbers are seeded. `godot-shot` takes a lock so heavy runs queue. |
