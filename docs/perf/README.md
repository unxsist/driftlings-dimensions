# Performance

Measured with `scripts/perf.mjs`: headless Chrome with WebGPU on this Mac (an M4 Pro), a
1440×900 window at 2× (retina), vsync off, with an 8-second sample after warm-up. `baseline.json`
is before the performance pass (2026-09-30), `after.json` is after the first pass, `after2.json`
after the second (2026-10-01), and `final-before.json` → `final-after.json` the third
(2026-10-03, below). The ultra-preset screenshots in `shots/` were compared by eye scene by
scene: nothing changed apart from animation timing.

## Third pass (2026-10-03): after the homesteads, roots, far islands, critters and art passes

`final-before.json` is main on 2026-10-03, with everything that landed since the second pass
(homesteads and lush rims, deep island roots, far islands, critters, the Crystal, Cloud and
Mushroom art passes, Coral Cove and its lighthouse, the vivid UI and noon sky, i18n);
`final-after.json` is after this pass. Medium is now measured too (a touch screen starts on it),
and two scenes were added: Coral Crown (`cove`) and the title island played as a level (`title`).

### Before → after (fps, median)

| Scene | Ultra | High | Medium |
|---|---|---|---|
| Main menu | 70 → 90 | 79 → 103 | 87 → 112 |
| Galaxy | 105 → 122 | 115 → 133 | 122 → 143 |
| Brookside Stroll (meadow) | 56 → 70 | 65 → 83 | 74 → 94 |
| Geode Deeps (crystal) | 56 → 74 | 64 → 85 | 72 → 98 |
| Lantern Glade (mushroom, night) | 67 → 89 | 75 → 101 | 83 → 115 |
| Temple of Winds (cloud) | 54 → 70 | 65 → 81 | 74 → 98 |
| Glowcap Village (mushroom) | 62 → 82 | 70 → 89 | 79 → 108 |
| Coral Crown (cove) | 77 → 93 | 83 → 102 | 90 → 115 |
| Title island (played) | 66 → 86 | 75 → 99 | 83 → 111 |

Every scene now runs at about 70 fps or more on ultra at retina resolution (Temple of Winds
69.9; 54–77 before), 80 or more on high and 94 or more on medium. Against Gate D (`--compare gateD final-after`), the scenes it
has are 13–31% faster on ultra and 17–33% on high, with everything added since.

| Scene, ultra | Load (to first frame) | Triangles | Frame p95 |
|---|---|---|---|
| Main menu | 1.7 → 1.3 s | 8.3M → 5.5M | 37.4 → 15.5 ms |
| Galaxy | 0.8 → 0.8 s | 0.9M → 0.9M | 13.4 → 12.4 ms |
| Brookside Stroll | 2.3 → 1.8 s | 15.4M → 9.4M | 26.1 → 25.4 ms |
| Geode Deeps | 6.2 → 3.3 s | 13.5M → 8.7M | 31.9 → 26.5 ms |
| Lantern Glade | 2.1 → 1.8 s | 6.4M → 4.3M | 22.4 → 14.0 ms |
| Temple of Winds | 4.6 → 2.5 s | 16.8M → 11.2M | 46.4 → 25.1 ms |
| Glowcap Village | 2.9 → 2.1 s | 7.0M → 4.8M | 24.0 → 24.7 ms |
| Coral Crown | 2.0 → 1.8 s | 2.0M → 1.6M | 21.7 → 20.7 ms |
| Title island | 2.1 → 1.8 s | 8.3M → 5.5M | 22.9 → 14.8 ms |

Draw calls are unchanged (440–840 a frame; a few more Driftlings were out during some samples).

### How to read the numbers

On this Mac the game is bound by the GPU at retina resolution, and that shows in an odd way:
Chrome's WebGPU calls block when the GPU is behind (in a trace, the scene pass's `Queue::Submit`
on the GPU process's `CrGpuMain` takes ~7 ms, and halves when the scene pass's pixels do; on the
page, `queue.writeBuffer` waits). So:

- **fps is the number to trust.** "cpu ms" is the time from the start of a frame to its last
  WebGPU call, waiting included: it follows the frame time, not the JavaScript.
- **"gpu ms" (timestamp queries) reads low**: halving the scene pass's pixels saved 4 ms of
  frame time but only 1.5 ms of "gpu".
- What the JavaScript costs is in `scripts/profile.mjs` (self time per function). Work saved
  there turns into waiting on this machine, but counts on a slower CPU (a tablet).
- The machine was also busy with other work, so single runs vary by
  ±5–10%. Each change below was measured A/B, interleaved (A B B A A B, fresh page each time),
  medians of three runs.

### Where the time went (Brookside Stroll, ultra, before)

Found by switching things off one at a time (fps; 56 with everything):

- **Post:** god rays 56 → 63 (but their march barely mattered, 60 → 32 steps gave +1), TAA
  → SMAA 61, AO off 61, tilt-shift off 58.
- **The scene pass at half resolution:** 74. Grass 0.2 → 65, the flowers hidden → 65 (11.2M of
  15.4M triangles were flowers: 11,000 of them at about a thousand triangles each), the terrain
  hidden (later) +9 fps, environment lighting off +5 fps.
- **Shadows off:** 68 (god rays go too); a frozen shadow map (no shadow pass) only 57, so the
  shadow pass itself is cheap, and the cost is in sampling it.
- **Nothing measurable:** homesteads (`?homestead=0`), critters (`?critters=0`), the far islands,
  the roots and hanging life, the root strata in the terrain shader, the buds, butterflies and
  merged statics. Same on the Cloud, village, cove and menu scenes.
- **The main thread** (profile): 55% in `queue.writeBuffer` (waiting, see above, but also 1,196
  buffer writes a frame), 5–9% recomputing material cache keys, 5–15% in matrix updates.
- **Load:** Geode Deeps took 6.2 s, mostly the terrain bake (2.8 s in one worker), then meshing
  (0.6 s, on the critical path) and the dressing's distance-to-path queries (0.3 s).

### What changed

Fps gains are A/B on Brookside Stroll unless said otherwise.

- **Terrain drawn without its cut-outs where they can't reach** (`Terrain.cutAround`): its
  material can discard (the planks' wood, the cutaway window), and a shader that can discard keeps
  the GPU from skipping hidden pixels, so all the terrain under the grass was shaded in full. Each
  frame, the batches the cutaway's tube can reach, or with a plank in them, use the cut material;
  the rest a solid twin (same nodes, no discard). A hidden stand-in of each is drawn in the warm-up.
  +5.5% ultra, +6.4% medium; +4% Coral Crown, +7% main menu.
- **God rays' blur on their own texture:** handed the god rays node, the bilateral blur copied it
  into a full-retina texture every frame and blurred that (two full-resolution passes), and the
  copy refused the blur's horizontal pass (the `rtt()` error in the console, 60 a second): only
  the vertical one ever showed. It now blurs the quarter-resolution shafts in steps of one screen
  pixel (the same footprint). +6% ultra, +8% medium, +8% main menu; looks the same.
- **Tilt-shift's heavy blur at half resolution** in half steps (41 taps a pixel and pass; the same
  blur on screen). +9% ultra, +15% medium. The soft blur at half resolution gave nothing; kept.
- **Lighter flowers** (`world/decor.ts`): the scattered flowers drawn with a third of their
  triangles (meshoptimizer, within 2% of each part's size), 11.2M → 5.2M triangles a frame. +5%
  ultra, +4% medium. Within 4% they lost the bells' arched stems, so 2% it is. The buds keep
  the full model.
- **Local lights' slots in the render group:** the pool's two arrays were in three's per-object
  group, so every lit mesh drawn uploaded them again: 912 → 459 buffer writes a frame.
- **Cut-outs without `material.alphaTest`** (`cutOut()` in `gfx/tslUtil.ts`): three's shadow pass
  copies each caster's `alphaTest` onto one shared depth material, and crossing zero bumps its
  version, so every shadow caster after it rebuilt its material cache key, every frame (5–9% of
  the main thread). An alpha-test node leaves `alphaTest` at 0; leaf cards keep their shadows'
  cut-out through `maskShadowNode`.
- **Matrices once a frame:** three updated every object's matrices for each pass that draws the
  scene (the shadows, then the picture); the shell now does it once. Hidden Driftlings are taken
  out of the scene (a level makes all of them at the start: the main menu's scene went from 5,297
  objects to 889). The menu's matrix work went from 21% of its main thread to 2%.
- **Loading:**
  - The island is baked in shares by several workers at once (`bake(scene, share)`, chunk lines
    dealt round), byte for byte the whole bake (`packages/field/test`): Geode Deeps 6.1 → 3.8 s,
    Temple of Winds 4.6 → 3.3 s.
  - The first meshing is shared with helper workers too (in chunk order after, as before): Geode
    Deeps 3.6 → 3.1 s.
  - Distance to the paths from a grid (`world/nearest.ts`, exactly the same answers, tested):
    Geode Deeps 3.9 → 3.5 s.
  - No second meshing of the island when a level starts: the session put the terrain back "as
    baked" on its first start, which meshed the whole island again in the worker and rebuilt every
    batch a second after the level appeared. Now only when something was dug or built.
- `scripts/hitch.mjs brookside-stroll`: 0 new shaders after every event, worst frame 17 ms.

### Tried and left out

- God rays with 32 steps instead of 60: +2%, within noise (the cost was the blur, above).
- AO at quarter resolution: +3%, but the grass lost its fine contact shading.
- Squared distances in the local lights' loop: +1%, within noise.
- Flowers simplified within 4%: see above.

### Not done, and why

- Homesteads, critters, far islands and roots cost nothing measurable, so there was nothing to
  win there. Shadow casters were checked: far islands, roots and hanging life don't cast; of the
  critters only the bigger ones on the ground do; the clutter's four merged meshes do. The shadow
  pass costs about 0.3 ms.
- The game's own per-frame JavaScript (critters, kit movers, forest life, backdrop, HUD) is under
  1% of the main thread each: throttling it would not show.
- Butterflies are 14 × 3 meshes (84 draws with their shadows) but cost nothing measurable here.
- What's left is look-defining GPU work: grass (2.3 ms on ultra), terrain shading (1.6 ms),
  flowers (1.4 ms), shadow filtering (~1.3 ms), AO (1.3 ms), TAA (0.9 ms), environment light
  (0.75 ms). Fewer flowers on the lower presets would be the next easy step, but it changes the
  look. A depth pre-pass for the grass is still the next big one.

## Before → after, first and second passes (fps, median)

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
- `node scripts/scenecensus.mjs <path> [preset]` lists what's in the scene: meshes by where they
  hang (two levels deep) and material, triangles, and which cast shadows.
- `node scripts/uniforms.mjs <path> [preset]` counts the uniform buffers written each frame, by
  group and by uniform, and the draws by object.
- All of them take `BASE=http://localhost:<port>`; `perf.mjs --query`, `--eval` and `--set`
  switch things off to see what they cost.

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
