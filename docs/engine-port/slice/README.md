# The Godot slice: First Steps

A vertical slice of the port in [PLAN.md](../PLAN.md): the first level of the Meadow, playable in
Godot 4.7.2 with C#, built to judge whether the port is worth going on with. It takes
Gate 2's slice (the level, the look, a Driftling, the guide, the HUD) and leaves out what needs
devices or the server. Branch `godot-slice`.

**In short:**
- The rules are in C#, and they are the same rules, bit for bit. 1505 runs, 56 level files, 1500
  mutated levels and every island's terrain match the TypeScript with zero differences.
- First Steps plays from start to finish, by mouse, through the C# sim. Played through the
  pointer, it ends with the same tick, score and run hash as the web build's own check.
- The look is the web build's look, ported shader by shader. It needed three.js's tone curve and
  bloom ported as well; with those, the colours match.
- Everything here was written as text from a terminal, and every picture was taken without a
  person at the keyboard. That was the main reason to pick Godot.
- What this machine can't tell you: how fast it runs on a real GPU, and whether C# holds up on an
  iPad (Gate 0's open risk). There's no GPU in a virtual machine, so all rendering here is software.

## Look at it

| | |
|---|---|
| ![](side-by-side-opening.jpg) | The opening view: Godot (left), the web build (right, `docs/polish/view/after`), both 1440×900 |
| ![](play.jpg) | Mid-play: the Driftlings out of the portal, on their way to the fork |
| ![](fork.jpg) | Close up at the fork: the signpost the player planted, felt Driftlings, the well, ivy over the rim |
| ![](results.jpg) | The results: 7 of 8 home, three stars, 7,436 (the same score as the web build) |
| ![](underside.jpg) | Low down: the island's layered root, the far isles and the cloud sea |
| ![](compatibility.jpg) | The OpenGL Compatibility renderer (Godot's low-end and web path): no compositor, so Godot's own tone mapping and glow |

[play.webm](play.webm) is a whole game, played through the pointer: a click on the fork's arrow
home, then everyone walks home. It was rendered frame by frame with Godot's movie maker.

### Run it yourself

The toolchain can live in user space (no root):
- Godot 4.7.2 .NET in `~/.local/opt`;
- the .NET 10 SDK in `~/.dotnet` (`dotnet10`);
- lavapipe (software Vulkan) and Xvfb.

```bash
scripts/port/sync-data.sh                 # copy the level files into godot/data
dotnet10 build godot/Driftlings.csproj    # (Godot builds it too, on start)
godot-net --path godot                    # play: Forward+ on lavapipe, ~7 fps here
GODOT_GL=1 godot-net --path godot         # play: OpenGL on virgl, quicker, plainer
godot-net --path godot -e                 # the editor
```

In play:
- **Space**: let them out, then pause.
- **F**: speed.
- **R**: restart.
- **N N**: nuke.
- **Drag**: orbit. **Right-drag** or **Shift-drag**: pan. **Wheel**: zoom.
- With the guide in hand, bring the pointer near the fork: its arrows open, and a click plants the
  signpost.

On a Mac or a PC with a GPU, install Godot 4.7.2 .NET and the .NET 10 SDK, then run
`godot --path godot` from a checkout of this branch. That's the run that would show the frame
rate.

Captures run off-screen at an exact size:
- `godot-shot --path godot -- --shot out.png [--solve|--bot] [--at <seconds>] [--zoom …]`
- `scripts/port/slice-capture.sh` writes this folder.

## What's in it

| Area | Godot | Ported from |
|---|---|---|
| Rules | `rules/`: sim, compiler, validate, replay codec, scoring, terrain generator, field bake and mesher (C#, 9,000 lines, 382 tests) | `packages/pathsim`, `levels3`, `field` |
| Level load | `World/LevelWorld.cs`: the level file → compiled level, island, bake, chunk meshes, scenery, all in C# at load | `path/levelWorld.ts`, the bake worker |
| Terrain | `shaders/terrain.gdshader` (grass, soil, stone, moss, path dirt from the path map, crumble, the root's strata), `Terrain/TerrainView.cs` | `terrain/terrainMaterial.ts` (nearly line for line) |
| Noise | `shaders/noise.gdshaderinc`: MaterialX Perlin, fractal and Worley, the same hash as three.js's | three's `mx_noise` |
| Sky, light, haze | `shaders/sky.gdshader`, `World/WorldShell.cs`: the sky, the sun (shadows), the hemisphere and environment light, the time of day | `world/sky.ts`, `world/shell.ts` |
| Post | `Gfx/PostChain.cs` (a compositor effect): bloom, tilt-shift, grade, vignette, three.js's AgX, in the web build's order | `gfx/pipeline.ts` |
| Grass | `shaders/grass.gdshader`, `World/Grass.cs`: ~100,000 blades, wind, trampling, backlit tips | `world/grass.ts` |
| Scenery | `World/Decor.cs` (trees, rocks, the Meadow's scatter, flowers), `World/Homestead.cs` (yard, mailbox, bench, garden, well, shrubs, ferns, ivy), `World/Stage.cs` (portal, home tree), `World/Backdrop.cs` (far isles, cloud sea) | `world/decor.ts`, `themeDecor.ts`, `homestead.ts`, `home3d.ts`, `backdrop.ts`, `farIsleLook.ts`, `cloudSea.ts` |
| Driftlings | `Actors/DriftlingView.cs`, `shaders/felt.gdshader`: the V5 model, a clip per state, stride-matched walking, the whisk into the home | `actors/simDriftlings.ts`, `felt.ts` |
| Play | `Play/PlaySession.cs` (fixed 60 Hz, speed, pause, the calm start, inputs, events), `Play/Junctions.cs` (arrows, signposts), `Play/OpeningView.cs`, `Gfx/CameraRig.cs` | `play/session.ts`, `path/branchArrows.ts`, `play/openingView.ts`, `gfx/cameraRig.ts` |
| UI | `Ui/UiKit.cs` (the felt and wood sprites as 9-slices, Fredoka and Nunito, the colour tokens), `Ui/Hud.cs`, `Ui/ResultsCard.cs` | `ui/lantern.css`, `sprites.css`, `hud/lanternHud.ts` |
| Tools | `Tools/Capture.cs` (captures, `--bot`), `scripts/port/*` (models, parity dump, checks, captures) | `scripts/shot.mjs` |

About 4,500 lines of C# and shader code for the game, and 9,000 for the rules. The models are
the web build's, decoded to plain GLB (`scripts/port/models.mjs`); the UI sprites are the same
files.

## Parity

**Rules: identical.** From the rules port's report (`rules/README.md`):

| Compared | Result |
|---|---|
| 56 level files: compiled JSON, fingerprint, validate problems | 0 differences |
| 1505 runs (every solution, noisy and random inputs): the hash every 60 ticks, verdict, score, replay text | 0 differences |
| 1500 mutated levels, 3353 replay codec cases, 40,027 numbers printed | 0 differences |
| Every island's maps, scenery and baked field; chunk meshes for First Steps and the demos | Bit-exact |

To get the terrain exact, the port had to match JavaScript itself:
- V8's `Math.hypot`;
- fdlibm's `sin` and `cos`;
- float32 maps and `-0`;
- every formula evaluated in the same order.

**The game: identical.** Planting the guide by mouse ends First Steps on tick 2621 with 7 home, a
score of 7,436 and run hash 2068542787. The TypeScript gets the same. So a run played in Godot
would rank on today's server unchanged.

**The look: close.** See the side-by-side.
- The same island, the same scenery in the same places:
  - the windmill at the back;
  - the bench by the fork;
  - the well in the meadow.
- The same light and the same colours.
- What differs, mostly things not yet ported:
  - the path stitches;
  - the hint tags over the portal and home;
  - the mist banks between the island and the far isles;
  - waterfalls;
  - butterflies and birds;
  - finer grass shading.

## How it went

**What Godot made easy:**
- **The look ports nearly line for line.** TSL node code became GLSL-like `.gdshader` text with
  the same structure: the terrain shader is 120 lines against the web's 200. Global shader
  uniforms carry the palette, as the web's `uniform()`s do.
- **Compositor effects give full control of the post chain.** Bloom, tilt-shift, the grade and
  three's AgX run as compute passes in the web build's order. That's what made the colours match.
  Godot's own tone mapper and glow were close, but not the same picture.
- **Procedural worlds suit it.** ArrayMesh for the terrain chunks, MultiMesh for 100,000 blades of
  grass, the flowers, the plants and the far isles.
- **C# is fast.** First Steps' island takes 12 ms to generate, 176 ms to bake and 48 ms to mesh
  (warm). The TypeScript takes 141 ms, 5.5 s and 351 ms. Verifying the longest solution takes
  3.8 ms against 13.8 ms.
- **All of it can be done from a terminal:**
  - build, test and import headless;
  - capture at an exact size off-screen;
  - render deterministic video with `--write-movie --fixed-fps`;
  - play by pointer (`--bot`).

**What got in the way (all solved, but worth knowing):**
- **Writing to the picture rules out MSAA.** A compositor pass can't write to a multisampled
  colour buffer. The slice uses SMAA, as the web's high preset does.
- **Godot's glow runs after any compositor pass.** Bloom had to move into the post chain to keep
  the web build's order.
- **The Compatibility renderer has no compositor effects.** That's Godot's OpenGL path, for weak
  GPUs and for a web export. It gets Godot's own AgX and glow instead, a visibly plainer picture.
- **There's no off-screen rendering.** Captures need a window. On Linux, Xvfb with lavapipe works.
- **The first load is slow, and quitting can hang.** The JIT makes the first generate and bake
  slow (0.6 s and 1.5 s against 12 ms and 176 ms warm); a shipped build wants ReadyToRun or
  NativeAOT. Quitting with many MultiMeshes sometimes hung; the capture tool doesn't wait on it.

## Numbers

| | |
|---|---|
| Load (a virtual machine, the JIT cold) | generate 0.2–0.6 s, bake 0.6–1.5 s, mesh 0.1–0.4 s; 1.4–4.5 s to a dressed island (warm, the rules alone: 12 + 176 + 48 ms) |
| A frame, the opening view | 378 draw calls, 652 objects, 1.7 M triangles, 205 MB video memory |
| A frame, close up at the fork | 486 draw calls, 657 objects, 1.8 M triangles (most of it grass), 206 MB video memory |
| Frame time here | ~133 ms at 1440×900, all of it software rendering on the CPU (lavapipe); it says nothing about a GPU |

Gate 2's acceptance asks for 90 fps or more at 1440×900@2× on desktop high, and 60 on the iPad.
That needs real hardware to measure.

## What's not in it

Against Gate 2's list:
- The touch controls and the iPad build.
- The run going to the server.
- The web build's capture hooks and `compare.mjs`.
- The hitch report and the frame budgets.
- The intro card.

Against the web build's First Steps:
- **Path cues:** path hints and stitches, the link badges, the hover cursor's tooltips.
- **Driftlings:**
  - feet fitted to the drawn ground (they walk on the sim's lines);
  - their contact shadows;
  - the calm start's tags;
  - the bubble from the portal;
  - outfits;
  - the fear wobble at the cliff.
- **Air and water:**
  - critters, butterflies, birds and motes;
  - god rays;
  - the brook's water;
  - waterfalls and mist on the far isles.
- **Everything outside play:** sound, settings, languages, the galaxy, the menu, Create and
  Community.

## Before deciding

1. **Run it on a real GPU.**
   - `godot --path godot` on the Mac.
   - Check the frame rate at retina with everything on. F3-style stats are a small addition.
2. **Gate 0's device check**, the plan's own go/no-go for C#: export the slice to the iPad and to
   Android and play it for 15 minutes. C# on iOS is still marked experimental upstream.
3. **Then the plan's question:** does it look and feel like the same game, and is it clearly better
   on a tablet than the web build in a WKWebView? On this evidence the first part is yes, and
   cheaply. The second part this machine can't answer.
