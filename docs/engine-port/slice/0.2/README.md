# Test build 0.2: smooth, and the first mechanics

The second test build of the Godot port (branch `godot-slice`). After 0.1 the frame rate was good
on a real GPU, but the game hung now and then (loading, moving the camera) and the levels' effects
were missing. This build goes after the hangs and draws the Meadow's first five levels in full.

## The hangs

What was found, and what was done:

| Cause | Fix |
|---|---|
| A render pipeline is built the first time a material is drawn a given way, and the frame waits. Here (software Vulkan) a single one stalled for minutes; on a GPU it's tens to hundreds of ms. Turning the camera to something not yet seen, or the first plank, signpost or Driftling, did it. | `Gfx/WarmUp.cs`: under the loading card, one of everything play can add is held in front of the camera while the camera looks round the island from every side. First Steps compiles its pipelines there, then none in play. The export bakes the shaders (`shader_baker/enabled`), and Godot caches pipelines on disk after the first run. |
| The post chain made ~31 KB of garbage a frame (uniform sets, arrays, names), so .NET collected every second or so. | `Gfx/PostChain.cs` builds its passes once per size and refills its push constants in place; the HUD only formats text that changed; shader parameter names are cached. Steady play: 1.6 KB a frame, most of it the sim's own event lists at 4×. |
| Each Driftling was built (a skinned scene) the moment it spawned. | Every Driftling the level releases is built while it loads. |
| The whole level was built in one frame, the kits and UI sprites thrown away and reloaded for every level, the post chain's shaders recompiled with each one. | `Main.Load`: the island is grown, baked and meshed, and its grass scattered, on a worker thread behind a loading card (`Ui/LoadingCard.cs`); the scene is then built a piece a frame. Kits and sprites live for the game (`Lifetime.cs`); the post chain's shaders are compiled once. MultiMeshes are filled in one call. |
| The code was JIT-compiled on first use. | `PublishReadyToRun` in the project: exported builds ship precompiled. |

`Tools/HitchLog.cs` records every frame over 33 ms with what happened just before it (spawns,
skills, carves) into `user://hitches.log`; F3 shows the count. `--alloc-check` prints the garbage
and pipelines every five seconds.

## The first mechanics

| | |
|---|---|
| ![](floater.jpg) | A floater from behind: the umbrella furled on its back (Up and Over) |
| ![](bridge.jpg) | Mind the Gap: the builder's planks, sprung out to their size |
| ![](brook.jpg) | Garden Gate: the brook in its channel and its fall over the rim |

- **Driftlings** (`Actors/DriftlingView.cs`, from `actors/simDriftlings.ts`): the tools in hand on
  the model's `prop` bone (shovel, pickaxe, umbrella), the kit on the back (furled umbrella, rope
  coil, plank stack, fuse spark, lantern), a signpost held up by a guide, the umbrella's swing, the
  wobble at a cliff, the squash on landing, the bomber's swell, the portal's bubble.
- **Where they're drawn** (`Play/PlaySession.cs Place`, from `path/pathView.ts`): the loose
  single file, guides at their junction facing their way, arrivals drifting down from the portal.
- **Water** (`World/Water.cs`, `shaders/water.gdshader`, from `world/water.ts`): the ribbon down
  the brook's channel and over the rim, with three's centripetal Catmull-Rom ported to walk it.
  Only Garden Gate and Lantern Terraces have brooks the web draws (First Steps' brook runs off
  the island in the TypeScript too, so neither build draws it).
- **Particles** (`World/Particles.cs`, from `world/particles.ts` and `world/dirt.ts`): one
  MultiMesh of camera-facing glows per system; dirt for bashing and digging, puffs on landings and
  splats, sparkles home and at signposts, the waterfall's mist.
- **Planks** spring into place (`World/Planks.cs`, from `world/levelProps.ts`).
