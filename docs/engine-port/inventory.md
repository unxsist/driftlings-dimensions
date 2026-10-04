# Engine port: what the web game is made of

The measured inventory behind [PLAN.md](PLAN.md). Measured on 3 October 2026 at commit `a34a297`
(`main`). Lines are `wc -l` over git-tracked files, so they include comments and blank lines. The
code is heavily commented, so the logic is somewhat smaller than these numbers suggest.

## Size at a glance

| Area | Files | Source lines | Test lines | Tests | Notes |
|---|---:|---:|---:|---:|---|
| `packages/pathsim` | 9 | 2,122 | 1,675 | 87 | The deterministic sim, replays, fingerprints, scoring |
| `packages/levels3` (code) | 14 | 2,229 | 765 | 40 | Spec, validate, compile, generator, plans, demos; several tests loop over every level |
| `packages/levels3` (content) | 52 | 3,304 | – | – | 28 level files and 24 demo files (JSON5); besides these, `golden.json` and one pre-baked field |
| `packages/field` | 7 | 851 | 74 | 7 | SDF bake, brushes, surface nets, serialisation |
| `packages/audio` | 13 | 3,636 | 60 | 4 | Procedural Web Audio: music, SFX, voices, ambience |
| `packages/net` | 2 | 456 | – | – | Shared API types (requests, responses, error codes, limits) |
| `apps/api` | 31 | 2,979 | 1,572 | 77 | Hono on `node:sqlite`, about 30 routes |
| `apps/game/src/v2` | 187 TS, 21 CSS | 42,268 | 473 | 37 | The client; 6,009 of these lines are the i18n tables |
| `apps/game` pages | 7 HTML | 175 | – | – | `index`, `galaxy`, `play`, `create`, `community`, `mod`, `graph` |
| `tools/blender` | 48 | 32,508 | – | – | Headless Blender: prop kits, Driftling models, outfits, UI sprites |
| `scripts` | 61 | 5,929 | – | – | Captures, perf, hitch, smoke tests, seeding, deploy |
| `apps/native` | 2 | 71 | – | – | The Electron prototype (`docs/native/`) |

In all: about 48,000 lines of TypeScript and CSS in the game and its packages, 3,000 in the
server, 32,500 lines of Blender Python, and 252 test cases. The repository's history starts on
28 September 2026: 360 commits in six days.

**Assets:** 29 GLB files, 11 MB after Meshopt compression (`apps/game/public/assets`), 104 UI
sprites and a logo, 2 MB (`apps/game/public/ui`), and four Google Fonts (Fredoka, Nunito,
Fraunces, Patrick Hand), all under the OFL. There is no recorded audio: every sound is
synthesised at runtime.

### The client by area

| Area (`apps/game/src/v2/…`) | Files | Lines | What it is |
|---|---:|---:|---|
| `world` | 48 | 9,961 | Shell (sky, light, fog, camera, post), dressing, themes, kits and decor per world, homesteads, far isles, roots, critters (2,210), particles, water, glow |
| `create` | 38 | 7,278 | The Create island editor: document, ops, 11 tools, overlay, labels, minimap, island regrowth, flow preview, publish |
| `i18n` | 9 | 6,196 | Message tables for English, Dutch, French and German (5,688), the formatter (321), tests (187) |
| `path` | 14 | 2,701 | Path ribbons, link props (bridges, tunnels, doors, carts…), branch arrows, signposts, light beams, runes, tides, updrafts |
| `ui` | 13 | 2,227 | UI kit: tokens, sprites, the rope hanging system, settings model and panel, saves, progress, loading |
| `galaxy` | 6 | 1,790 | The world map and its atmosphere |
| `hub` | 10 | 1,733 | The community hub, level sheets, account chip, moderation page |
| `play` | 10 | 1,621 | The play session, aiming, cards, HUD sync, sim events, ranking, controls |
| `teach` | 7 | 1,434 | "How it works": demo stage, demo player, demo windows, the library |
| `gfx` | 13 | 1,390 | Renderer, post pipeline, camera rig, free camera, local lights, merge static, warm-up, auto quality, stats |
| `actors` | 7 | 1,238 | Driftlings driven by the sim, felt material, outfits, gear, campfire friends |
| `graph` | 2 | 1,181 | The old 2D developer editor (saves level files) |
| `hud` | 3 | 1,031 | The lantern HUD and its cards |
| `net` | 9 | 1,040 | The community client: API calls, account, offline run queue, health |
| `terrain` | 5 | 571 | Terrain chunks, terrain material, bake and mesh workers |
| (root) | 5 | 874 | `menu.ts`, `menuView.ts`, `play3.ts`, `audio.ts` |

## Systems a port must carry

Each entry says how it works today, what it depends on, and how it ports (see PLAN.md §4 for
the target).

### 1. The simulation (`packages/pathsim`)

- **What:** Driftlings walk authored path graphs (nodes and edges), not the terrain. All
  positions are integer Q10 fixed point (1024 = one Driftling height). It steps at 60 ticks a
  second (`TPS`) and is pure: no clocks, no `Math.random`, no floats from rendering.
- **Content:** 12 skills (`SKILLS`, an append-only list whose index is stored in replays), 19 edge
  kinds (`EDGE_KINDS`, append-only, stored in fingerprints), 21 Driftling states, 33 event kinds
  for the renderer, light graphs with prisms and beams, tides, crumbling paths, gates, doors and
  runes.
- **Replays:** a compact text codec (`"<v>;<seed>;<ticks>;<inputs>"`, inputs as base-36 tokens),
  strict decoding with stable error codes, and `verifyReplay()`, which re-runs a replay on a
  fresh sim and scores it.
- **Fingerprint:** two FNV-1a passes over a canonical walk of the compiled level (keys sorted,
  `undefined` skipped, numbers tagged as integer or float64, big-endian float bytes). Names and
  hints are left out.
- **`SIM_VERSION`:** currently 4. Bumped whenever the same inputs could play out differently;
  the server then sets old replays aside instead of calling them cheats.
- **Hash and snapshots:** `sim.hash()` mixes the state with `Math.imul`; `snapshot()` and
  `restore()` power rewind and the tests.
- **Golden tests:** `packages/levels3/test/golden.json` holds, for every campaign level, the
  fingerprint and the end of its reference solution (hash, score, saved, ticks).
  `UPDATE_GOLDEN=1` regenerates it after a deliberate rule change.
- **Determinism tools:** `dsin`, `dcos` (fixed polynomials), `dhypot` and `isqrt` replace the
  browser's approximate maths wherever a written level becomes sim integers.
- **Depends on:** nothing.
- **Port:** line by line, with every test, and proven equal on a shared corpus.

### 2. Levels (`packages/levels3`), the field and the terrain bake

- **Level files:** `levels/*.level.json5`: 28 files (26 in the campaign, `CAMPAIGN3`, plus the
  title island and Sunset Meadow), each with nodes, edges, defaults, lands, brooks, decor,
  weather and a reference `solution`. There are 24 skill demos in `demos/*.demo.json5`, and
  fixtures in tests.
- **Spec → level:** `parseSpec` (the `json5` package), `validate()` with 59 stable problem codes
  (error, warn, info) that the editor and server show, and `compile()`. Compile shapes edges
  (`shape.ts`, Catmull-Rom with deterministic maths), bakes them into integer points, and
  builds the light graph, tides and defaults. Node order comes from `Object.keys`, which puts
  integer-like names first: names like `"12"` are legal.
- **Generator:** `TerrainGen` turns the graph into an island SDF scene (`terrain.ts`, 368 lines),
  `root.ts` hangs the rock under it, and `decor.ts` places seeded scenery.
- **Plans and teaching:** `runPlan()` turns a solution plan into inputs; `teach.ts` drives the demos.
- **Field (`packages/field`):** an int8 density field in ¼-unit cells, baked from the SDF with
  coarse-block skipping, carved by brushes (spheres, planks), and meshed per 32-cell chunk by
  surface nets with per-vertex material weights. The terrain is scenery: the sim never reads it.
- **Bake at runtime:** a web worker bakes a level's field (up to a couple of seconds on the
  heaviest island) and IndexedDB caches it per level text and build. A second worker meshes
  chunks, thins the root rock with meshoptimizer, and remeshes dirty chunks when a basher or
  digger carves. Create has its own bake worker and a flow worker.
- **Port:** spec, validate, compile, plan and teach port line by line (they feed the sim). The
  generator, field and mesher port line by line too, but only have to look the same.

### 3. Audio (`packages/audio`)

- **What:** everything is synthesised in Web Audio: an adaptive score per world (five stems:
  base, rhythm, melody, tension, triumph, composed eight bars at a time from a motif), stingers,
  spatial SFX, Driftling voices, a convolution reverb and ambient beds (wind, cave, night, Coral
  Cove's surf).
- **Depends on:** the Web Audio API.
- **Port:** render a bank of stems, SFX variations and voices offline from this code, then play
  them with Godot's synchronised and interactive streams. See PLAN.md §4.9.

### 4. Rendering

- **Renderer:** three.js r186 `WebGPURenderer` with a WebGL2 fallback, AgX tone mapping at
  exposure 1.05, PCF shadows, and pixel ratio capped at 2.
- **Materials:** 45 files use TSL, with about 100 node-material constructor calls across 37 of
  them (some in loops). They use MaterialX noise
  (`mx_noise_float`, `mx_fractal_noise_float`, `mx_worley_noise_vec2`) and many shared uniforms.
  - Felt is physical with sheen, fibre noise and a fuzzy rim.
  - The terrain material is procedural: grass tops, soil banks, mossy stone, wet sand, path
    dirt from a distance map, root strata and a cut-face cross-section.
  - Grass gets per-blade wind, trampling, craters and cutaway from a compute pass.
  - Water covers brook ribbons, waterfalls and tide water whose height follows the sim's tide
    cycle exactly.
  - The rest: cavern glow (vertex-colour glow, shimmer, twinkle), spirit glass, light beams,
    runes, updrafts, portals and bubbles, the sky, the galaxy atmosphere, far-isle drift, and
    critters posed in the vertex shader (one instanced draw per kind).
- **Post chain (`gfx/pipeline.ts`):** scene (MSAA, or MRT with normals and velocity) → GTAO →
  TRAA → god rays (bilateral blur) → bloom → tilt-shift (two Gaussian levels) or lens depth of
  field → the inset demo window → grade (vibrance, contrast, warmth, the echo tone, vignette) →
  tone map → FSR1 or bilinear upscale → FXAA or SMAA → sharpen → film grain.
  - The live `look` uniforms can also be set from the URL.
  - `GRADE` in `ui/applySettings.ts` is the fixed art grade under the player's sliders.
- **Performance systems:**
  - `mergeStatic` merges static props into one mesh per material.
  - `LocalLight` pools up to 32 point lights into one shader loop, so lights come and go
    without recompiles.
  - `warmUp` draws everything in the first frame so shaders compile behind the loading screen.
  - `autoQuality` picks a preset on first launch, then steps down until the game holds 45 fps.
  - The F3 stats show draw calls, triangles and GPU timestamps.
  - Today's numbers (`docs/perf/README.md`): 58–62 fps on the heaviest levels at ultra/high,
    1440×900 at 2× on this Mac, with 400–600 draw calls and 6–16 million triangles per frame.
- **Worlds:** Meadow, Crystal Caverns, Cloud Sea Ruins and Mushroom Forest at night, plus Coral
  Cove.
  - Palettes and light are in `world/theme.ts`, props per world in `themeDecor.ts`,
    `crystalDecor.ts`, `cloudDecor.ts` and `forestLife.ts`.
  - Homesteads and lush rims are in `homestead.ts`, villages in `village.ts`.
  - About 150 far islands (`backdrop.ts`) float round each open-sky level.
  - The haze is the product of the theme, the level's weather, the player's slider and the grade.
- **Depends on:** three.js and WebGPU, the GLB kits, `levels3` (heights, decor) and `field`.
- **Port:** rebuilt in Godot: shaders by hand in the Godot shading language, the post chain as
  compositor effects. See PLAN.md §4.5.

### 5. Actors and animation

- **Driftlings:** `driftling.glb` (V5 on V4's rig) is cloned per actor with `SkeletonUtils` and
  given its own `AnimationMixer`. Positions are interpolated between sim ticks, yaw eases toward
  the heading, and each sim state picks a clip.
  - On top: a wobble of fear at cliff edges, a wave when picked, and a whisk up into the home.
  - At most 100 Driftlings per level.
- **Outfits and gear:** per-world outfits (`outfits.glb`, `outfits_cove.glb`) are skinned meshes
  on the same skeleton: one draw per Driftling. Tools (shovel, mallet, umbrella), the kite, the
  prism, the lantern, the raft and the visible kit (planks, rope, sign) attach to bones.
- **Campfire friends** and the menu's strolling parade reuse the same rig.
- **Port:** rebuilt with `Skeleton3D`, `AnimationPlayer`/`AnimationTree` and bone attachments.
  The interpolation and state-to-clip logic port as is.

### 6. Playing (`play/`, `path/`)

- **The session:** `PlaySession.attach()`/`detach()` puts a level in play on a world.
  - The sim runs at 60 Hz, with fast-forward (1×, 2×, 4×), rewind (5 s, three charges, from
    snapshots), pause (skills can still be assigned), release rate and the double-press nuke.
  - Results and stars come from `score3`: speed against par, technique, braver routes,
    treasures and everyone home.
  - A passed run is sent to the server for ranking (`play/ranking.ts`).
- **Aiming:** a click or tap gives the selected skill to the nearest Driftling within reach. The
  guide's signposts go on the junction arrows. Aim slow-motion is optional.
- **Camera:** one zoom scalar drives distance, pitch, field of view and the strength of the
  miniature effect. There are three schemes (strategy, orbit, glade), edge pan, invert Y,
  follow-a-Driftling and two-finger gestures (pan, pinch, twist).
- **Controls:** 27 rebindable actions (`DEFAULT_KEYS`), stored in the settings.
- **Sim events → view** (`simEvents.ts`): planks laid, tunnels carved (terrain carving), bridges
  lit, crumbles, gates, doors, light beams, tides, warps…
- **Port:** the session logic ports nearly as is. The views are rebuilt on Godot nodes.

### 7. UI (`ui/`, `hud/`, `play/cards.ts`, `teach/`)

- **Kit:** colour tokens (`--lf-*` in `ui/lantern.css`) and 9-slice felt and wood sprite classes
  (`ui/sprites.css`, 79 lines). The sprites are rendered by `tools/blender/ui_sprites.py`, and
  `ui/kit.ts` holds the helpers.
- **The rope hanging system (`ui/hang.ts`, 296 lines):** every sign, button and lantern hangs on
  real ropes from a named anchor (the beam, a branch, a frame log).
  - Rope lengths come from the layout, so nothing floats at any size or UI scale.
  - Hangers sway about their anchor, and eyelets and knots are drawn.
  - `checkRigging()` lists dangling ropes for the capture scripts.
- **Screens:**
  - The HUD (lantern HUD: skills shelf, counters, clock against par, buttons).
  - Cards: intro with hint and demo, pause, results with stars and ranking.
  - Settings (graphics, audio, controls with rebinding, gameplay, accessibility, language).
  - The loading screen, toasts, and "How it works" with live demos in an inset window drawn
    into the post chain.
- **Port:** rebuilt as Godot `Control` scenes with a `Theme`, `StyleBoxTexture` 9-slices and a
  custom hanging layout.

### 8. Galaxy and menu

- **Galaxy (`galaxy/`):** five worlds as clusters of floating islands over a cloud sea, a lantern
  shrine per level joined by golden threads, a castle in a violet vortex, a comet ring,
  waterfalls and particles. Drag, zoom, fly to a world, play a shrine. `?unlockAll` lights every
  shrine.
- **Menu (`menu.ts`, `menuView.ts`):** the live title island (Driftlings strolling home,
  campfire friends) with the menu as a signpost on its own islet.
- **Port:** rebuilt scenes, with the same layout data.

### 9. Create (`create/`, 7,278 lines)

- **Model and tools:** a document model with undo (`doc.ts`, `ops.ts`) and eleven tools (paths,
  ways, links, land, shape, light, dress, sky, rules, inspect, checklist).
- **Feedback:** an overlay of handles and lines, labels and a minimap, plus the problems list
  from `validate()` in the player's language.
- **Live island:** the island regrows in a worker about 400 ms after an edit settles. A flow
  worker plays the level "left alone" and shows how many get home.
- **Test and publish:** test play in place, a kept clear (the author's replay, keyed by a
  gameplay fingerprint), drafts and thumbnails (WebP), and publishing to the server.
- **Input:** touch is supported (`scripts/create-touch.mjs`).
- **Port:** the logic (document, ops, geometry, validation, flow) ports as is. The interaction
  and UI are rebuilt.

### 10. Community

- **Client (`net/`):** one `api()` call with a device token and two error kinds (offline,
  server).
  - An offline queue holds up to 40 runs and retries them later.
  - Accounts can be anonymous, use an email magic link, or OAuth (Google, Discord). Both of the
    last two return through a one-time code that the game redeems.
- **Hub (`hub/`):** tabs (new, top, hot, featured, mine), search, world chips, infinite scroll,
  level sheets (play, like, share, report, leaderboard). There is also a moderation page.
- **Server (`apps/api`):** Hono on `node:sqlite` in Docker on a server, behind the proxy.
  - It verifies every ranked run and every author's clear by re-running pathsim
    (`gameRules.ts` behind the `GameRules` interface).
  - It compiles and validates published specs, stores the compiled level and its fingerprint,
    and recompiles old levels after a `SIM_VERSION` change.
  - It also serves leaderboards, replays, likes, reports, moderation, thumbnails and share
    pages (`/l/:code`, which forward to `play.html?ugc=<code>`).
  - `GET /api/levels/:code` already returns the server's `compiled` level and `fingerprint`.
- **Port:** the client is rebuilt on `HttpClient`, with the same types. The server stays; only
  its verifier and its redirects change.

### 11. Languages (`i18n/`)

- **Tables:** English is the source (`en.ts`, about 1,200 keys) and Dutch, French and German load on
  demand. Level names, hints and demo captions have their own tables.
- **Messages:**
  - `{name}` values, with numbers written the language's way.
  - `{tap:Tap|Click}` picks by input device, and `{flag:yes|no}` by a value.
  - Plural objects (`{ one, other }`) are chosen by `Intl.PluralRules`.
  - A little markup (`<b>`, `<br>`).
- **Checks:** tests check key parity and placeholders. `scripts/i18n-capture.mjs` makes contact
  sheets of every screen in four languages at four sizes.
- **Port:** convert the tables to JSON once and port the formatter as is. See PLAN.md §4.8.

### 12. Settings, accessibility and saves

- **Settings (`ui/settings.ts`):**
  - Graphics: preset, render scale, upscaler, anti-aliasing, shadows, AO, bloom, depth of field,
    god rays, vignette, sharpen, grain, colour, grass, haze, wind, fps cap, stats.
  - Audio: six volumes and toggles.
  - Controls: camera prefs and keys.
  - Gameplay: aim slow-motion, defaults, hints, auto-pause, fast start, language.
  - Access: UI scale, reduce motion, screen shake, high contrast, colour-safe.
- **Applying them:** `ui/applySettings.ts` applies them live. Everything that moves respects
  reduced motion (`:root.lf-still` in CSS).
- **Saves:** localStorage keys under `driftlings.`: settings, progress (best per level, last
  played, seen), auto quality, the net token and queue. Create's drafts are stored separately.
  IndexedDB caches baked terrain.
- **Port:** JSON files in `user://`, with the same schemas.

### 13. Asset pipeline (`tools/blender`)

- **Build:** `build_all.sh` runs headless Blender (`-b --factory-startup -P`) for each script:
  the Driftling (V5 on V4's rig, with clips and face morphs), outfits, and 29 prop-kit scripts
  (tree, rocks, flowers, bridge, home, portal, galaxy, meadow, clutter, crystal, cloud,
  mushroom, items, far isles, critters, cove, raft…). `ui_sprites.py`, `ui_icons.py` and
  `ui_scenes.py` render the UI art.
- **Optimise:** `tools/optimize-models.mjs` then quantises and Meshopt-compresses every GLB. It
  keeps node transforms and stores the dequantisation in the mesh extras, which
  `gfx/assets.ts` undoes on load.
- **Kits:** `world/kits.ts` moves each part to the origin except `*_hub` markers, and
  `world/kitCatalog.ts` names the parts.
- **Port:** Blender stays the source and keeps running headlessly. Godot imports plain GLB, so
  the custom quantisation step and its loader hack go.

### 14. Tooling and the review gates

- **Captures:** `scripts/shot.mjs` drives headless Chrome with WebGPU at 1440×900
  (`TABLET=1` for 1180×820 touch). Debug globals let scripts drive the game: `window.__v2`,
  `__galaxy`, `__menu`, `__create`.
- **Gate scripts:** `scripts/<gate>-capture.mjs` write `docs/<gate>/` with a review page.
- **Performance tools:**
  - `perf.mjs` measures fps with a baseline and comparisons.
  - `profile.mjs` and `gpucalls.mjs` show where the time goes.
  - `hitch.mjs` reports the worst frame after each kind of event.
  - `scenecensus.mjs` counts what is in the scene.
- **Server scripts:** `api-smoke.mjs` runs an end-to-end against the server,
  `seed-community.mjs` seeds islands, and `deploy-api.sh` deploys.
- **Port:** the same pattern with a Godot capture director. See PLAN.md §6.

### 15. Platform shells (superseded by the port)

`docs/native/` recommends Electron for desktop and the Deck, and Capacitor for tablets.
`apps/native/main.mjs` is a working Electron prototype. The port replaces both.
