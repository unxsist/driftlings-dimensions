# Performance

Measured with `scripts/perf.mjs`: headless Chrome with WebGPU on this Mac, a 1440×900 window at
2× (retina), vsync off, with a 10-second sample after warm-up. `baseline.json` is before the
performance pass (2026-09-30), `after.json` is after the first pass, and `after2.json` is after
the second (2026-10-01). The ultra-preset screenshots in `shots/`
were compared by eye scene by scene: nothing changed apart from animation timing.

## Before → after (fps, median)

Both passes together: `baseline.json` → `after2.json`. Single runs vary by about ±5%.

| Scene | Ultra | High | Low |
|---|---|---|---|
| Main menu | 41 → 67 | 49 → 71 | 122 → 161 |
| Galaxy | 77 → 101 | 77 → 108 | 94 → 227 |
| Brookside Stroll (meadow) | 31 → 58 | 39 → 62 | 90 → 135 |
| Geode Deeps (crystal, heaviest terrain) | 27 → 58 | 34 → 61 | 78 → 125 |
| Lantern Glade (mushroom, night) | 42 → 66 | 49 → 70 | 128 → 159 |

The galaxy now also follows the graphics settings (it used to always draw a fixed middling
chain), so on ultra it adds TAA and ambient occlusion, and is still faster.

Load time, to the first frame on screen, is on a local server, so downloads cost nothing and
this measures work only:

| Scene | Before | After |
|---|---|---|
| Main menu | 1.6 s | 1.2 s |
| Galaxy | 1.7 s, then about 8 s of shader-compile stutter | 0.5 s (0.85 s until fully ready) |
| Brookside Stroll | 1.7 s | 1.4 s |
| Geode Deeps | 3.8 s | 3.3 s (a repeat visit skips the bake: see below) |

On the live site (Cloudflare, a warm edge, headless Chrome with no shader cache), the menu is
ready in 2.3 s, the galaxy in 2.2 s (0.7 s on a return visit) and Brookside Stroll in 2.0 s.
Right after a deploy the first visits are slower, while Cloudflare's edge fills its cache.

Models went from 9.4 MB to 4.2 MB.

## What changed

- **Grass:** a compute pass works out each blade's wind, trampling and craters once per blade,
  instead of at all 12 vertices (64 texture reads per vertex). The camera cutaway also moved into
  the compute pass, per blade, so the blades draw without `discard` and keep early depth
  rejection. This was the biggest single win.
- **Terrain shader:** the cell noise for crumbly rock runs only where there is crumble, and the
  cut-face noise only on back faces. These are real branches rather than `select`, so the colours
  are identical and the work is much lower.
- **Static props:** rocks, the worlds' big props and the scattered kit props are merged into one
  mesh per material (`gfx/mergeStatic.ts`). Terrain chunks draw as merged 2×2×2 batches. Draw
  calls fell from 700–1,500 to 400–600 per frame, in the main pass and the shadow pass alike.
- **Lights:** the four lantern lights only exist on levels with lantern-bearers. Every point light
  costs every lit pixel, even at intensity zero.
- **God rays** march at half the CSS resolution, so retina doesn't pay 4× for soft shafts.
- **Far islands** (`world/backdrop.ts`, the farisles kit): about 150 islands round each open-sky
  level (fewer, every other one, on `low`), merged into three meshes (rock and buildings,
  windows, waterfalls), none casting shadows: +3 draw calls and about 330k triangles in the main
  pass, 2–5% of a frame's 6–16M. Their colours are in the vertex colours (one material for
  every world), the drift is in the vertex shader. Building them takes well under 60 ms while the
  level loads. On Brookside Stroll (ultra) frames matched the idle lookdev baseline with them on
  (cpu 17.6 against 18.1 ms, gpu 12.5 against 12.9 ms); other runs that day were too noisy to
  tell (the machine was busy), see `backdrop.json` and `backdrop-off.json`.
- **Galaxy:**
  - Colours, phases and speeds are uniforms rather than baked constants, so its hundreds of
    materials share a handful of shaders. That took shader compile from 8.5 s to 0.3 s.
  - Materials are shared, and each island's static parts are merged.
  - The strolling Driftlings' paths are snapped to the ground with 160 samples instead of 1,200.
  - The graphics settings now apply.
- **Loading:**
  - A loading screen (logo, felt progress bar, what's happening) shows from the HTML before any
    script runs, and stays up until the first frame is drawn, so shader compilation happens
    behind it.
  - Every model on a page starts downloading at once (`gfx/assets.ts`), each file only once.
  - Model parsing overlaps with the terrain meshing.
  - The island's terrain is baked in a worker (`terrain/bakeWorker.ts`) and cached in IndexedDB
    per level and build. The main thread only generates the level's layout.
- **Models** are quantized and Meshopt-compressed (`tools/optimize-models.mjs`, run by
  `tools/blender/build_all.sh`). Node transforms are kept, and the loader widens the geometry
  back to floats.
- **Caching:** hashed scripts and styles are cached for a year. Models and UI art are cached for
  a day, then refreshed in the background (`apps/game/public/_headers`).

## Tools

- **Stats in the game:** press **F3** (or Settings › Graphics › Performance stats, or add
  `?stats`). It shows FPS, CPU and GPU frame time, draw calls, triangles, memory, where load time
  went, and a frame-time graph (gold is frame, cyan CPU, pink GPU; the line is 60 fps). Scripts
  can read `window.__perf()`.
- `node scripts/perf.mjs <label> [--presets …] [--scenes …] [--shots] [--set key=value] [--eval js]`
  measures, and `node scripts/perf.mjs --compare baseline after` prints the table.
- `node scripts/profile.mjs <path> [preset] [seconds] [--load]` gives a CPU profile, by function
  and file.
- `node scripts/gpucalls.mjs <path>` counts WebGPU calls per frame (buffer writes, draws, passes).
- `node scripts/scenecensus.mjs <path>` lists what's in the scene: meshes by origin and material,
  and which cast shadows.

## Second pass: the leftovers (2026-10-01)

- **Mid-game hitches:**
  - Planting a signpost used to stall for 0.3 s or more. With real point lights, the first
    Driftlings walking out could stall for 2 s.
  - Every Driftling clones its materials, so each one compiled its shaders the first time it
    walked out. Junction rings and arrows did the same the first time they showed.
  - Now all of a level's Driftlings are made at load. The first frame, behind the loading screen,
    draws the whole scene with everything that is hidden for now shown, plus every Driftling with
    all its gear, a planted signpost and a laid plank.
  - Background kits finish loading before the game starts.
  - `scripts/hitch.mjs` counts the shaders compiled after each event (walking out, planting and
    pulling up a signpost, each skill). It's 0 on every level, and the worst frame is 17–50 ms.
    The count doesn't depend on the machine's shader cache, so it also holds for a first visit.
- **Point lights:** all of them are one pooled light (`gfx/localLights.ts`). The shader loops over
  the lights in uniforms and skips, with one distance test, every light that doesn't reach the
  pixel. The shading matches three's point lights (checked against `?classiclights`). Lights cost
  about 0.5 ms on ultra now, against about 5 ms before, and lights coming and going never
  recompile anything.
- **Homesteads and lush rims** (`world/homestead.ts`, the clutter kit): a couple of hundred
  shrubs, ferns, ivy curtains and bits of clutter per Meadow level cost +9 draw calls in all. The
  clutter kit keeps its colours in the vertex colours, so everything shares three materials and
  merges into five meshes (four of them cast shadows). On Brookside Stroll that is about 350k
  triangles in the main pass and 140k in the shadow pass, about 3% of the frame's 15.5M. No new
  shaders mid-game (`hitch.mjs`: 0). `?homestead=0` leaves them out, to compare.
- **Far islands** (`world/backdrop.ts`, the farisles kit): about 150 islands round each open-sky
  level (fewer, every other one, on `low`), merged into three meshes (rock and buildings,
  windows, waterfalls), none casting shadows: +3 draw calls and about 330k triangles in the main
  pass, 2–5% of a frame's 6–16M. Their colours are in the vertex colours (one material for
  every world), the drift is in the vertex shader. Building them takes well under 60 ms while the
  level loads. On Brookside Stroll (ultra) frames matched the idle lookdev baseline with them on
  (cpu 17.6 against 18.1 ms, gpu 12.5 against 12.9 ms); other runs that day were too noisy to
  tell (the machine was busy), see `backdrop.json` and `backdrop-off.json`.
- **Galaxy:**
  - Each world's island parts are merged into one mesh per material, and they bob in the vertex
    shader on each island's own phase. Draw calls went from 730 to 326.
  - The cloud puffs read their shape from a noise atlas baked once at start-up, instead of
    computing four octaves of 3D noise per pixel over big overlapping quads. Their very slow
    internal churn is gone; they still drift and sway.
  - Ultra: 71 → 101 fps.

## Still to do

- The levels are now limited by the scene itself on ultra: grass and terrain shading, shadows, and
  the post chain at retina resolution. The next steps would be a depth pre-pass for the grass, or
  rendering the scene at a lower internal resolution with a temporal upscaler.
