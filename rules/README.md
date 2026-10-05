# rules/: the game's rules in C#

The TypeScript rules (`packages/pathsim`, `packages/levels3`, `packages/field`) ported line by line
to C# for the Godot build (docs/engine-port/PLAN.md §3, §4.1). TypeScript stays the reference until
Gate 8; the parity corpus in `parity/` proves the two equal.

| Project | Port of |
|---|---|
| `Driftlings.Js` | JavaScript semantics: `JsMath` (round, ToInt32, imul, base 36, stable sort, V8's `Math.hypot`, fdlibm sin/cos), JS number formatting, a JSON5 reader that keeps JS property order, a `JSON.stringify`-exact writer |
| `Driftlings.Sim` | pathsim: `PathSim`, light, graph (`bakeEdge`), score, replay codec, fingerprint |
| `Driftlings.Levels` | levels3: spec, validate, compile, shape, tide, plan, teach, decor placement |
| `Driftlings.Field` | field: density field, trig table, brushes, bake (parallel), surface-nets mesher, LRF bytes |
| `Driftlings.Levels.Gen` | levels3's terrain.ts and root.ts, and `generate()` |

All net10.0, nullable on, warnings as errors, AOT and trim analyzers on, no reflection.

## Checking

```bash
scripts/port/check.sh                                     # build -warnaserror, then every test
apps/api/node_modules/.bin/tsx scripts/port/dump.ts       # regenerate parity/ after a rules change
apps/api/node_modules/.bin/tsx scripts/port/dump.ts --terrain   # also the islands (slow: ~30 min)
```

The corpus: every level, demo and fixture (compiled JSON, fingerprint, validate problems, JSON5
read); per level its solution, 6 noisy solutions and 20 seeded random runs (hash and an event
digest every 60 ticks, verdict, score, replay text); 1500 mutated specs; the codec's round trips,
malformed strings and bad replays; 40,000 numbers as `String(n)` writes them; each island's maps,
root, scenery, baked field hash, and for first-steps and the demos every chunk's mesh. Acceptance
is zero differences; a run that differs reports the first 60-tick window and the inputs before it.

Float notes: the compiler and generator evaluate every formula in the TypeScript's order (.NET
never fuses multiply-adds on its own). `Math.hypot` is V8's (scaled, Kahan-summed), `Math.sin` and
`Math.cos` are fdlibm's (glibc's differ in the last bit for ~3% of inputs). `Math.pow` uses the C
runtime's: identical to V8 on Linux for every value tested; on other platforms only scenery could
move. Typed-array semantics are kept: float32 maps, Int8/Int16/Uint8 wrap-around, JS `-0`.

## Using it from Godot

```csharp
using Driftlings.Sim; using Driftlings.Levels; using Driftlings.Levels.Gen; using Driftlings.Field;

// A level file → everything (spec, compiled level, terrain, SDF scene, decor), as levels3's generate().
Generated g = LevelGen.Generate(File.ReadAllText("first-steps.level.json5"));
// Or just the rules: Compiled c = Compiler.Compile(text);  (c.Level, c.NodeNames, c.Edges, c.Fingerprint)
// Or a precompiled level (server JSON): PathLevel lv = PathLevel.FromJson(Json5.Parse(json));

var sim = new PathSim(g.Level, seed: 1);
sim.Push(Input.Assign(sim.Tick, i, Skill.Guide));   // also Point, Release, Post, Unpost, SetRate, Nuke
List<SimEvent> events = sim.Step();                 // 60 per second (PathSim.TPS); Settle() at tick 0

DensityField field = LevelGen.Bake(g);              // parallel; or FieldBytes.Deserialize(lrfBytes)
foreach (var (chunk, mesh) in Mesher.MeshField(field)) { /* mesh.Positions, Normals, Mats, Indices */ }
```

- **Meshes** (`MeshData`): `float[] Positions` (xyz per vertex, world units, origin baked in),
  `float[] Normals` (xyz), `float[] Mats` (4 per vertex: soil, stone, wood, sand weights summing
  to 1; crumble is half stone, half sand), `int[] Indices` (triangles, counter-clockwise front
  faces seen from outside; the web draws the terrain double-sided. Swap two indices per triangle
  for Godot's clockwise front faces).
  After a carve: `field.TakeDirty()`, then `field.Quiet(ci)` / `Mesher.MeshChunk(field.Extract(ci))`.
  Brushes: `Brushes.CarveSphere`, `CutPlank`, `AddSphere`, `AddPlank` (cell16 units).
- **Scenery**: `g.Decor`: `Trees` (X, Z, Height, Rot, Seed), `Rocks` (X, Z, Scale), `Mushrooms`
  (X, Z, Count), `Lanterns` (X, Y, Z), `Brooks` (water points X, Y, Z), `Island` (Cx, Cz, Rx, Rz).
  Ground heights: `g.Terrain.HeightAt(x, z)`, `EdgeAt`, `PathDist`, `WaterLevel`.
- **Driftlings**: `sim.Lem` (`Driftlings`), arrays indexed by Driftling, the first
  `sim.Stats.Spawned` live: `Edge`, `S` (Q along the edge from A), `Dir` (±1), `State` (`LState`),
  `Timer`, `Speed`, `Vel`, `Flags` (`PathSim.FLAG_*`), `Kit` (`Kit`), `Fuse`, `Cause`, `Route`,
  `GNode`, `GEdge`, `PendingGuide`, `Work`, `WorkN`, `Shore`. Position: `sim.PosOf(i)` (a `QVec`,
  1024 = one unit) or `PathSim.EdgePoint(sim.Level.Edges[e], s)`.
- **World state**: `sim.Open`, `Used`, `Taken`, `Posts`, `Prisms`, `LitBeam`, `LitPoint`,
  `Skills`, `Rate`, `Nuked`, `Finished`, `Tick`; queries `CanAssign`, `WhyNot`, `Left`, `GuideAt`,
  `GuideNode`, `EdgesAt`, `Flooded`, `Powered`, `LightPointAt`, `Active`, `Hash`; `Snapshot()` and
  `Restore()` for rewinds.
- **Runs**: `Scoring.Score(level, sim.Stats, sim.Tick, sim.Skills)`; `ReplayCodec.Encode`,
  `Decode`, `Verify`; `Plan.RunSolution(compiled)` plays a level's (or demo's) own solution.
