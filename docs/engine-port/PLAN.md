# Driftlings: Dimensions: the engine port plan

How we move the game from the browser (three.js, WebGPU) to a native engine, for desktop, the Steam
Deck and tablets. Written on 3 October 2026 from the code at `a34a297` and the engines' state that
day. The measured inventory is in [inventory.md](inventory.md); section numbers like "§4.5" point
into this plan.

**In one line:** port to **Godot 4 with C#**. The simulation and level rules become a plain .NET
library, shared with the server. Blender keeps building the art, and the look is rebuilt by hand in
Godot shaders. The work runs in nine gates, each with a deliverable and an acceptance check, and
the first gate proves C# on a real iPad before anything else is built.

---

## 1. The recommendation

**Godot 4.7.2 (.NET), moving to 4.8 once it is stable, with C# for all game code.**

| Part | What |
|---|---|
| Engine | Godot 4.7.2, the latest stable release (18 August 2026). 4.8 reached feature freeze on 29 September 2026 and needs .NET 10, so we move at a gate boundary once it is stable. |
| Language | C# everywhere. The rules (`pathsim`, `levels3`, `field`) become plain .NET libraries with no Godot dependency. `dotnet test` tests them, and the server uses them too. |
| Renderers | Forward+ (Vulkan, Direct3D 12, Metal) on desktop and the Steam Deck. Mobile (Metal on iPad, Vulkan on Android) on tablets. |
| Look | Hand-written `.gdshader` materials, our post chain as compositor effects, and three.js's AgX tone curve ported so the colours match. |
| Data | Levels stay JSON5. Saves become JSON files in `user://`, with the same schemas as today's localStorage values. |
| Art | Blender keeps building every kit headlessly. Godot imports plain GLB, so the Meshopt step and its loader workaround go. |
| Server | The Hono API stays as it is. After a shadow period in which both verifiers check every run, its verifier moves from TypeScript to the C# rules, through a small NativeAOT binary. |

### Why Godot, for this game

1. **Everything can be written as text, from a terminal.** Scenes (`.tscn`), resources and
   themes (`.tres`), shaders (`.gdshader`), C#, `project.godot`, `export_presets.cfg` and the
   per-asset `.import` settings are all text that diffs and reviews. In Unreal, materials,
   widgets, Blueprints and maps are binary `.uasset`/`.umap` files that only the editor can
   change and only the editor can diff
   ([Epic on diffing assets](https://www.unrealengine.com/blog/diffing-unreal-assets),
   [Anchorpoint on Git with UE5](https://www.anchorpoint.app/blog/git-with-unreal-engine-5)).
2. **A light toolchain on a machine that is already loaded.** The Godot editor is a few hundred
   megabytes, under 2 GB with every export template. It starts in seconds and runs headless for
   import, export, scripts and tests. Unreal wants 40–80 GB before a project, and much more with
   platform SDKs and its derived-data cache
   ([UE forum](https://forums.unrealengine.com/t/required-disk-space-to-install-ue5-from-source/2742506)).
   Its editor is slow to start and needs many gigabytes of memory.
3. **The look fits.** Our materials are procedural shader code (TSL), and the Godot shading
   language is GLSL-like code in text files, which maps nearly line for line. Godot has
   compositor effects for custom post-processing in Forward+ and Mobile, sky shaders, global
   shader uniforms for shared palettes, and AgX. Unreal's strengths (Lumen, Nanite,
   MegaLights) are aimed at photoreal scale that a felt diorama doesn't need.
4. **Tablets.** The Mobile renderer is built for tile-based GPUs, and Metal is native on Apple
   devices since 4.4. Ubershaders (4.4) and the shader baker (4.5) remove first-use shader
   stutter. Engine builds are tens of megabytes; an Unreal mobile build starts around 80 MB and
   often reaches several hundred
   ([UE forum](https://forums.unrealengine.com/t/what-is-the-minimum-size-of-the-unreal-engine-based-mobile-application/461166)).
5. **Worlds built at runtime.** Every island is generated when it loads (terrain bake, decor,
   homesteads), and Create rebuilds it live. Godot's light node tree, `ArrayMesh` and
   `MultiMesh` suit procedural content. Unreal's pipeline is built around cooked, pre-placed
   assets.
6. **C# is close to TypeScript.** Classes, generics, lambdas, `async`, records and enums make
   the 48,000 lines translate mechanically. `dotnet build` with warnings as errors gives the same safety net `tsc` gives today.
7. **No royalties and no engine break ahead.** Godot is MIT-licensed. Unreal is free below
   $1M lifetime gross per product, then charges 5%. That doesn't matter here, but its timeline
   does: UE 5.8 (17 June 2026) is the last planned UE5 release, and UE6 merges with UEFN, with
   previews from late 2027
   ([UE 5.8 announcement](https://forums.unrealengine.com/t/unreal-engine-5-8-released/2729274),
   [GameFromScratch](https://gamefromscratch.com/unreal-engine-5-8-released/)).
   A port into UE5 now would face a major migration soon after.

### Why C#, and the risk it carries

- **For:**
  - One language for the game, the rules and the server's verifier.
  - The rules are tested without the engine (xUnit, fast, headless).
  - It is fast enough for the terrain bake and the flow preview, which GDScript would not be:
    the bake is millions of SDF samples.
  - It has the best tooling: compiler, analysers, formatter.
- **Against:**
  - Godot's own docs still call C# export to Android and iOS experimental. iOS uses NativeAOT,
    and the bindings aren't fully trim-safe
    ([C# platform support, 4.7 docs](https://docs.godotengine.org/en/stable/tutorials/scripting/c_sharp/index.html),
    [Godot forum](https://forum.godotengine.org/t/is-the-ios-support-good-enough-when-using-the-mono-version-for-a-full-release/128950)).
  - C# projects can't be exported to the web yet.
  - The .NET runtime adds some size to each build.
- **How we handle it:** Gate 0 builds a C# test scene and runs it on a real iPad and
  Android tablet for 15 minutes. It also checks JSON, file IO, HTTPS and threads before a line of
  the game is ported. If iOS fails there, we take **Plan B** before anything depends on C#:
  - GDScript for game code, and the rules as a C++ GDExtension (`godot-cpp`). That is officially
    supported on every platform, including the web.
  - The server verifies runs with the same C++ compiled to WebAssembly.
  - Plan B costs roughly 20–30% more in Gates 1–6 (two languages, native builds per platform,
    strict floating-point flags for C++).

### What would change the decision

- **Towards Unreal:**
  - a goal of photoreal lighting at scale or a console release;
  - a human artist who works daily in an editor GUI;
  - tablets that miss their budgets in Godot when Unreal demonstrably meets them on the same
    content. That is unlikely, since the cost is in the content, not the engine.
- **Towards Plan B:**
  - Gate 0 fails on the iPad;
  - a web build becomes a hard requirement before Godot's C# web export lands.
- **Towards staying on the web (the Electron and Capacitor route in `docs/native/`):**
  - the slice at the end of Gate 2 shows no clear gain on the iPad (frame rate, stutter,
    thermals, load time) over the web build in a WKWebView. Gate 2 ends with that go or no-go.

---

## 2. Godot 4 and Unreal 5, compared for this game

### 2.1 Where the engines stand (3 October 2026)

| | Godot | Unreal |
|---|---|---|
| Latest stable | 4.7.2 (18 Aug 2026); 4.7 shipped 18 June 2026 ([archive](https://godotengine.org/download/archive/)) | 5.8 (17 June 2026), "the last planned major Unreal Engine 5 release" ([announcement](https://forums.unrealengine.com/t/unreal-engine-5-8-released/2729274)) |
| Next | 4.8 at dev 7, feature-frozen; needs .NET 10 ([4.8 dev 7](https://godotengine.org/article/dev-snapshot-godot-4-8-dev-7/)) | UE6 merges with UEFN, previews "late 2027ish" ([GameFromScratch](https://gamefromscratch.com/unreal-engine-5-8-released/), [WN Hub](https://wnhub.io/news/engines/item-51157)) |
| Recent highlights | 4.7: HDR output, AreaLight3D, transform offsets for `Control` nodes, a standalone Android build environment ([4.7 release](https://godotengine.org/releases/4.7/)). 4.5: shader baker, accessibility. 4.4: Metal, ubershaders, AgX ([4.4 release](https://godotengine.org/releases/4.4/)) | 5.8: Lumen Lite, MegaLights production-ready, mesh terrain, PSO precaching, an experimental MCP plugin for LLMs, automated Android SDK setup. 5.7: SMAA on mobile, Substrate production-ready ([5.7](https://www.unrealengine.com/news/unreal-engine-5-7-is-now-available)) |

### 2.2 The comparison

Verdicts: **G** = Godot is better for us, **U** = Unreal is better, **=** = about even.

| Criterion | Godot 4.7/4.8 | Unreal 5.8 | Verdict |
|---|---|---|---|
| Stylised, hand-shaded look | GLSL-like `.gdshader` text, custom `light()` functions, sky and particle shaders, global uniforms; we write it as we wrote TSL | Material graphs (binary), Custom HLSL nodes, Substrate; the Cloth shading model has a fuzz lobe that suits felt | G (we author in text) |
| Post-processing | Built in: glow, depth of field, SSAO (Forward+), TAA (Forward+), adjustments and LUT, AgX. Custom: `CompositorEffect` (compute) in Forward+ and Mobile, still marked experimental ([docs](https://docs.godotengine.org/en/stable/classes/class_compositoreffect.html)) | Mature post-process volume, post-process materials (on mobile too), light shafts, Gaussian DoF on mobile ([features reference](https://dev.epicgames.com/documentation/unreal-engine/rendering-features-reference?lang=en-US)) | U on maturity, G on control and text |
| Tablets | Mobile renderer for tile GPUs; native Metal; MetalFX upscaling; shader baker; engine builds in the tens of MB | Proven by Fortnite; builds from about 80 MB to several hundred; heavier memory; long cooks | G for our size |
| Steam Deck and desktop | Native Linux Vulkan export; Forward+ on desktop | Native Linux or Proton; strong desktop rendering | = |
| Language | C# (.NET 8/10), GDScript, C++ GDExtension. C# on iOS and Android is experimental; no C# web export | C++ (UHT macros, long compiles, Live Coding) and Blueprints (binary graphs); Verse arrives with UE6 | G (C# ≈ TS) |
| Text formats | `.tscn`, `.tres`, `.gdshader`, `.cs`, `.import`, `.uid`, `project.godot`: all text | `.uasset`/`.umap` binary (One File Per Actor splits maps); configs `.ini`; C++ | G, decisively |
| Headless CLI | `--headless`, `--import`, `--export-release`, `-s script`, `--check-only`, `--write-movie`, `--fixed-fps` ([command line, 4.7](https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html)) | `UnrealEditor-Cmd` with commandlets, `-nullrhi` for tests, RunUAT BuildCookRun | G (seconds, not minutes) |
| Screenshots without a person | No off-screen rendering: `--headless` turns rendering off, so captures need a window (or Xvfb on Linux); off-screen rendering is a proposal ([#5790](https://github.com/godotengine/godot-proposals/issues/5790)) | `-RenderOffscreen` renders with a GPU and no window ([notes](https://github.com/ibbles/LearningUnrealEngine/blob/master/Offline%20rendering.md)) | U |
| Tests | xUnit for the rules (no engine); gdUnit4 for scenes (GDScript and C#, headless runner, JUnit XML) ([gdUnit4](https://github.com/godot-gdunit-labs/gdUnit4)) | Automation Spec, functional tests, screenshot comparison, Gauntlet ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/configure-automation-tests-in-unreal-engine)) | = |
| UI rebuild | `Control`, containers, `Theme`, `StyleBoxTexture` and `NinePatchRect` 9-slices, `RichTextLabel` BBCode, transform offsets (4.7) for sway without moving layout | UMG widget Blueprints (binary), CommonUI, Slate in C++ (verbose) | G |
| Languages (i18n) | `TranslationServer` with PO plurals (`tr_n`) or CSV ([docs](https://docs.godotengine.org/en/stable/tutorials/i18n/localization_using_gettext.html)), or our own formatter | A full pipeline: gather, PO, `.locres`, ICU plurals in `FText::Format` | U on features; our needs are small |
| Create and runtime levels | `ArrayMesh`, `SurfaceTool`, `MultiMesh`, threads; JSON5 through our own reader | Procedural or Dynamic Mesh components, async tasks; no JSON5 either | G (lighter) |
| Assets from Blender | glTF 2.0 import with skeletons, clips, blend shapes; options in text `.import` files; post-import scripts | Interchange glTF import; IK Retargeter; assets become binary `.uasset` | G |
| Licence and cost | MIT, free | Free below $1M lifetime gross per product, then 5% ([CG Channel](https://www.cgchannel.com/2024/10/epic-games-to-cut-royalty-rate-on-unreal-engine-games/)) | = for us |
| On disk | A few hundred MB; under 2 GB with every export template | 40–80 GB plus caches and SDKs | G |
| Web fallback | Web export via the Compatibility renderer (WebGL2); not for C# yet ([web export](https://docs.godotengine.org/en/latest/tutorials/export/exporting_for_web.html)) | None: HTML5 left the engine in 4.24 ([forum](https://forums.unrealengine.com/t/html5-support/1172997)); only Pixel Streaming | G, a little |
| AI tooling | Community MCP servers | An official MCP plugin (experimental, 5.8) | U, but still editor-bound |

### 2.3 Mapping our look

How each current technique lands in each engine. **Easy**: built in or a direct port.
**Medium**: custom work with a clear path. **Hard**: custom work that fights the engine.

| Today (three.js TSL) | Godot | Unreal |
|---|---|---|
| Felt: sheen, fibre noise, fuzzy rim (`actors/felt.ts`) | Spatial shader: Lambert-wrap diffuse, a sheen lobe in a custom `light()`, fibre noise from a MaterialX noise include, rim. **Medium** | Cloth shading model with fuzz, plus a noise function. **Medium** (graph) |
| Procedural terrain: noise layers, path dirt from a distance map, strata, cut faces (`terrain/terrainMaterial.ts`) | Spatial shader with the same branches; the path map as a texture uniform. **Medium** | Material graph with Custom HLSL. **Medium/Hard** (binary) |
| Grass from a compute pass: per-blade wind, trample, craters, cutaway (`world/grass.ts`) | `MultiMesh` blades. Per-blade work in a particle process shader (a per-instance GPU program) or a small trample texture; wind in the vertex shader. **Medium** | Instanced foliage with world-position offset and a render-target trample. **Medium** |
| Brook, waterfalls, tide water following the sim (`world/water.ts`, `path/tideWater.ts`) | Spatial shaders reading the depth and screen textures; the tide height is a uniform set from the sim tick. **Easy** | Single-layer water material. **Easy/Medium** |
| Cavern glow, spirit glass, runes, beams, portals | Emission from vertex colour alpha and uniforms; additive materials. **Easy** | Emissive materials. **Easy** |
| Critters posed in the vertex shader, one instanced draw per kind | `MultiMesh` with `INSTANCE_CUSTOM`, colour and a data texture; the TSL vertex code ported to `vertex()`. **Medium** | Vertex animation textures or world-position offset on instances. **Medium** |
| Sky and galaxy atmosphere | Sky shader (`shader_type sky`). **Easy** | Sky atmosphere or sky-sphere material. **Medium** for a stylised sky |
| 32 pooled local lights (`gfx/localLights.ts`) | `OmniLight3D`: clustered, many per view in Forward+. Mobile allows 8 per mesh and 256 per view ([renderers](https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html)), so big merged meshes must be split by area. **Easy** on desktop, **Medium** on tablets | Many lights on desktop; limited dynamic lights on mobile. **Medium** |
| Ambient occlusion (GTAO) | SSAO in Forward+ only. On tablets, AO baked into vertex colours (kits) and computed by the terrain mesher. **Medium** | SSAO, limited on mobile. **Medium** |
| TRAA, MSAA, FXAA, SMAA | TAA in Forward+; MSAA in all renderers (cheap on tile GPUs); FXAA. **Easy** | TSR or TAA; SMAA on mobile (5.7). **Easy** |
| God rays | Forward+: volumetric fog shafts, or our own radial pass. Mobile: our radial compositor pass. **Medium** | Light shafts. **Easy** on desktop |
| Bloom | Built-in glow, or our own if the order must match. **Easy/Medium** | Built in. **Easy** |
| Tilt-shift (two blur levels in a band) | A compositor compute pass. **Medium** | A post-process material. **Medium** |
| Grade (vibrance, contrast, warmth, echo tone, vignette) and AgX | A compositor pass with three.js's AgX ported, so the curve matches; Godot's own AgX is a simplified fit. **Medium** | Post-process material and a LUT; Unreal's filmic curve differs too. **Medium** |
| The demo window inset into the frame | `SubViewport` with its own `World3D`, shown in the card. **Easy** (simpler than today) | Scene capture into a render target. **Medium** |
| Merge static props | `ArrayMesh` merging per material in C#, or `MultiMesh` for repeats. **Easy** | Instanced static meshes, HLODs. **Easy** |
| Shader warm-up behind the loading screen | Mostly unneeded: ubershaders plus the shader baker ([pipeline compilations](https://docs.godotengine.org/en/stable/tutorials/performance/pipeline_compilations.html)). **Easy** | PSO precaching (better in 5.8). **Medium** |

Nothing is impossible in either engine. The difference is how: in Godot every row is text that can be read and compared. In Unreal half the rows are editor graphs.

### 2.4 The points that decide it

- **The way of working.** With Godot, everything except the art is text, and Blender
  already writes the art. That gives one loop on the command line:
  1. `dotnet build` and `dotnet test`;
  2. `godot --headless --import`, then the gdUnit4 tests;
  3. a windowed capture run.

  Godot's one gap is off-screen rendering, so captures open a window: fine on the Mac, Xvfb on
  Linux. Gate 0 checks that macOS keeps rendering when that window is in the background.

  Unreal can render off-screen. But every material, widget and level change goes through the
  editor, through its Python API or the experimental MCP plugin, with a heavy editor in the
  loop each time. That is decisive.
- **Tablets.** Godot's Mobile renderer gives up SSAO, TAA, FSR2 and volumetric fog. Tablets
  start on `medium`, where AO and TAA are already off today (`PRESETS` in `ui/settings.ts`), and
  our compositor passes replace the rest. Unreal's mobile path is more proven at scale, but its
  builds, cooks and memory are heavier than this game needs.
- **Determinism and the server.** Both engines can run an integer sim. C# makes the cleanest
  shared implementation: one .NET library for the game, the server and the tests (§3).
- **Risk.** Godot's risk is C# on iOS, which Gate 0 settles in days. Unreal's risks are the
  workflow, the toolchain weight and the UE6 transition, and those last the whole project.
- **A web build as a fallback.** Unreal has none. Godot exports to the web only through its
  Compatibility renderer (WebGL2), which can't run our compositor passes, and not for C# yet.
  So the fallback is the current three.js build itself, kept frozen and online until Gate 8
  (open question 3). A Godot web build would only become realistic with Plan B, or once C# web
  export ships upstream, and it would look plainer than today's site.

---

## 3. Determinism and the server

The server re-runs every ranked run and every author's clear with pathsim, and compiles every
published spec itself. A port must keep three things identical, bit for bit:

- the compiled level (and so its fingerprint);
- the sim's ticks (and so its hash);
- the score.

### 3.1 The options

| Option | How | For | Against |
|---|---|---|---|
| (a) Port pathsim and the level compiler to the engine's language; cross-check against TypeScript on a shared corpus in CI | C# rules library; a TS script dumps the corpus; xUnit compares | The engine code is native and debuggable. The port is mechanical (integer TS → C#). The corpus catches every divergence. | Two implementations while both live; every rule change is made twice until the TS one retires |
| (b) Move the server's verifier to the engine's language | The API calls a C# verifier (a NativeAOT CLI in the same container) through the existing `GameRules` interface | Ends with one implementation. The Hono API, its routes and its database stay. | Needs (a) first; a child process to manage |
| (c) One implementation used by both sides | (c1) Keep TS and embed a JS runtime (QuickJS) in the engine. (c2) A Rust or C++ core compiled to a GDExtension and to WebAssembly for Node. | No parity question at all | (c1): an interpreter and a JS↔C# bridge in the game's hottest loop, native builds of the bridge for five platforms, and TS kept forever. (c2): a third language, native builds per platform, floating-point contraction to police (Clang fuses `a*b+c` into FMA by default since Clang 14, which changes results on ARM ([Clang manual](https://clang.llvm.org/docs/UsersManual.html), [notes](https://zenn.dev/mod_poppo/articles/c-fp-contract?locale=en))). Rust's Godot bindings are experimental on Android and iOS too ([gdext](https://github.com/godot-rust/gdext)). |

### 3.2 Recommendation: (a) now, then (b): one C# implementation at the end

1. **Gate 1:** port `pathsim`, `levels3` and `field` to C# (`rules/`), and prove them equal to
   the TypeScript on a shared corpus. TypeScript stays the reference.
2. **Gate 1, also:** the API gains a `GAME_RULES=shadow` mode. Every run and every publish is
   verified by both implementations, the TS verdict counts, and any difference is logged with
   its inputs.
3. **Gate 6:** after a clean shadow period (at least two weeks of live runs with zero
   differences, and the whole corpus green), switch to `GAME_RULES=dotnet`.
4. **Gate 8:** the TS rules retire with the web build. From then on there is one
   implementation, in C#, used by the game, the server and the tests.

Under Plan B (§1) the same steps apply with C++ in place of C#, and a WebAssembly build in place of
the NativeAOT binary.

### 3.3 Porting rules: JavaScript → C#

The sim only uses integers, but they are JavaScript numbers (doubles), and the compiler uses
floats. These are the exact equivalents the port must use. They go into a small `JsMath` helper
with its own tests, and rules code never uses the raw C# operator.

| JavaScript | Port as | Why |
|---|---|---|
| Integer arithmetic on numbers | `long` everywhere in rules code | JS is exact to 2⁵³; products like `(b − a) * t` pass 2³¹ |
| `Math.trunc(a / b)`, `Math.ceil(a / b)` on integers | Exact integer division (`/` truncates toward zero) and an exact ceiling division | Equal while magnitudes stay below 2⁵⁰ (the double quotient never crosses an integer); assert that bound in debug builds |
| `Math.round(x)` | `JsMath.Round`: `f = Math.Floor(x); return x - f >= 0.5 ? f + 1 : f;` | JS rounds halves up (−2.5 → −2); C#'s `Math.Round` rounds halves to even or away from zero |
| `Math.imul`, `>>> 0`, `\| 0` on integers | `unchecked((int)((uint)a * (uint)b))`, `(uint)`, `unchecked((int))` | 32-bit wrap-around |
| `x \| 0` on a double | `JsMath.ToInt32` (ECMAScript ToInt32) | C#'s `(int)double` is undefined out of range |
| `+ - * /`, `Math.sqrt` on doubles | The same `double` operations, one operation per expression in the compiler's hot formulas | IEEE 754, correctly rounded. .NET isn't known to fuse multiply-adds unless asked (`Math.FusedMultiplyAdd`); the on-device self-test (§3.5) checks every runtime anyway |
| `dsin`, `dcos`, `dhypot`, `isqrt` | Ported as they are | They exist to be deterministic |
| `Object.keys` order (node names, beacons) | A JSON5 reader that keeps JavaScript's property order: integer-like keys first in ascending order, then insertion order | `validate` allows names like `"12"`, and node indices come from this order |
| `Object.keys(o).sort()` (fingerprint) | `string.CompareOrdinal` | JS sorts by UTF-16 code units |
| `Array.prototype.sort` with a comparator | `OrderBy` (stable), never `List.Sort` | JS sort is stable; .NET's `Sort` is not |
| `n.toString(36)`, `parseInt(s, 36)` | Ported helpers, canonical lower case | Replay codec |
| `DataView.setFloat64` (big-endian) | `BinaryPrimitives.WriteDoubleBigEndian` | Fingerprint float tags |
| `s.charCodeAt(k)` | `s[k]` (UTF-16) | Fingerprints and text hashes |
| `undefined` fields | Nullable members skipped in the canonical walk; the fingerprint walks a JSON tree built from the compiled level, field names as in TS | The fingerprint hashes the object's shape |

### 3.4 The parity corpus and its check

A corpus in `parity/` that both implementations run. TypeScript writes it in Gate 1, and the C#
tests read it. After retirement it becomes the C# golden data.

| File | What | Generated from |
|---|---|---|
| `parity/levels/<name>.json` | The spec, the compiled level as canonical JSON, the fingerprint, `validate` problems, and the `field.hash()` of its bake | Every level, demo and fixture; every live community level (exported from the server); about 1,000 fuzzed specs from a seeded random graph builder, valid and deliberately broken |
| `parity/runs/<name>.jsonl` | Per run: replay text, then the hash every 60 ticks, the final `Verified` (saved, dead, ticks, complete, score, stars, passed, hash), and a digest of the events | Each level's solution and demos; about 200 seeded random-input runs per level (skills, guides, signposts, rate, nuke); community best runs |
| `parity/codec.jsonl` | Encode and decode round trips, and malformed strings with their expected `ReplayError` codes | Hand-written cases plus a string fuzzer |
| `parity/manifest.json` | `SIM_VERSION`, the generator version, counts | The dump script |

**The check:**

- `scripts/parity/dump.ts` (TS, run once per rules change) and `rules/tests/Parity` (xUnit) run
  in the port's check script (§4.13). A hash-trail mismatch reports the first diverging tick and
  the inputs around it.
- **Acceptance:** zero differences across the whole corpus.
- The terrain bake should match too (`field.hash()`), but terrain is scenery: a difference there
  is investigated without blocking.

There is no CI service today; the "CI" is one local script, run before every commit
on rules code. A GitHub Actions workflow can run the same script later (rules tests need only the
.NET SDK and Node).

### 3.5 What each side plays (keeping floats off the devices)

The sim is integer-only, so it is safe on any device. The compiler uses floats (Catmull-Rom,
`dsin`), so the design keeps compilation off devices wherever it can:

- **Campaign levels** ship precompiled. The build compiles them with the C# rules and checks the
  results against `golden.json`. The game plays that compiled JSON, and the server compiles from
  the same files with the same rules.
- **Community islands** play the server's own compiled level, which `GET /api/levels/:code`
  already returns with its fingerprint. Runs then verify against exactly what was played.
- **Create** compiles on the device, because it must. When publishing, the client compares its
  fingerprint with the server's. If they ever differ, it shows a clear message and asks the
  author to test again on the server-compiled level.
- **A self-test scene** runs the parity corpus on the device (`--self-test`, and a hidden button
  in the settings). It is part of the acceptance on the iPad, Android and the Deck in Gates 0, 1
  and 7, so any difference between the .NET runtimes on desktop, Android and iOS (NativeAOT)
  would show up.

### 3.6 `SIM_VERSION`, the golden tests and the replay codec

- **`SIM_VERSION` stays 4.** The C# sim is the same sim, and the corpus proves it.
  `Rules.SimVersion` is checked against `parity/manifest.json` at test time.
- **Rules are frozen during the port.** From Gate 1 until the TS rules retire, gameplay rules
  don't change unless the change is made in both, the corpus is regenerated and
  `SIM_VERSION` is bumped. Bug fixes in the web build are content and visuals only.
- **The golden file moves.** `golden.json` (fingerprint, hash, score, saved and ticks per
  campaign level) is read by the C# tests from day one. After retirement it moves to
  `rules/tests/golden.json`, and `UPDATE_GOLDEN=1 dotnet test` regenerates it after a
  deliberate rule change, followed by a `SIM_VERSION` bump.
- **The codec doesn't change:** the same text form, the same limits, the same error codes.
  Replays recorded on the web verify in the game and the other way round, and leaderboards carry
  over.

### 3.7 The server switch

- **`driftlings-rules`:** a NativeAOT console app for `linux-x64`, built in a .NET SDK stage of
  `apps/api/Dockerfile` and copied into the `node:24-slim` image (about 10 MB, starts in
  milliseconds).
- **Protocol:** it runs as one long-lived child process speaking JSON lines on stdin and stdout.
  Operations: `verify`, `compile`, `validate`, `decodeReplay`, `fingerprint`, `carryOver`,
  `limits`, `campaignLevel`.
- **The adapter:** `apps/api/src/dotnetRules.ts` implements `GameRules` over it, with a request
  queue, a timeout and a restart on crash. `GameRules` becomes async, a small change in
  `routes/runs.ts` and `routes/levels.ts`.
- **`GAME_RULES` settings:** `real` (TS, today), `shadow` (both, TS counts, differences logged
  to `/data/shadow.log`), `dotnet` (C# only).
- **Deploys:** `scripts/deploy-api.sh` stays. A `SIM_VERSION` change still means deploying the API
  and the game together.

### 3.8 The client side of the API, in the engine

- **`Net`:** `HttpClient` with the base URL from settings (today `VITE_API_URL`), the device
  token in `user://net.json`, and the same `OfflineError` and `ApiError`.
  - The request and response types are generated from `packages/net/src/types.ts` into C#
    records, with `System.Text.Json` source generation (safe under AOT).
  - If `HttpClient` misbehaves on a device in Gate 0, Godot's own `HTTPRequest` is the fallback.
- **The offline queue:** the same rules (40 runs, five tries, the same non-retryable codes),
  stored in `user://`.
- **Sign-in:** the API already ends email and OAuth sign-in with a one-time `auth=<code>` that
  the game redeems (`POST /api/auth/redeem`).
  - The app opens the system browser with `redirect=app`. The API sends `app` redirects to
    `driftlings://auth#auth=<code>` (iPad, Android).
  - On desktop and the Deck it shows the code on a page to type in, so no URL scheme has to be
    registered.
  - Server change: a few lines in `routes/auth.ts` (`safeRedirect`, `backToGame`).
- **Share links:** `/l/:code` pages offer "Open in Driftlings" (`driftlings://island/<code>`) and
  show the code, which the hub's search accepts.
- **Thumbnails:** a `SubViewport` render, saved with `Image.SaveWebpToBuffer`, uploaded as today.

---

## 4. Target architecture

### 4.1 Repository layout

```
godot/                      The game: a Godot 4 .NET project
  project.godot             Text settings; renderer per platform (forward_plus, mobile)
  export_presets.cfg        macOS, Windows, Linux (Deck), iOS, Android
  Driftlings.csproj         References ../rules/*; nullable on, warnings as errors, AOT-safe
  src/                      C# game code, one folder per area (see §4.2)
  scenes/                   Small hand-written .tscn files (UI layouts, prefabs); worlds are built in code
  shaders/                  .gdshader and .gdshaderinc (felt, terrain, grass, water, glow, critters, sky, post)
  ui/                       lantern.tres (Theme), sprites (from Blender), fonts
  assets/models/            GLB from Blender (plain, uncompressed) with their .import files
  assets/audio/             Rendered stems, SFX and voices (OGG)
  data/                     Generated at build: compiled campaign levels, prebaked fields (gitignored)
  i18n/                     en.json, nl.json, fr.json, de.json
  tests/                    gdUnit4 C# scene tests
rules/                      Plain .NET 8 libraries and tools, no Godot references
  Driftlings.Sim/           pathsim
  Driftlings.Levels/        JSON5 reader, spec, validate, compile, shape, tide, plan, teach
  Driftlings.Levels.Gen/    terrain generator, roots, decor placement (visual only)
  Driftlings.Field/         density field, bake, brushes, surface nets, serialise
  Driftlings.Rules.Cli/     driftlings-rules: server verifier (JSON lines), level tools, corpus runner
  tests/                    xUnit: ported vitest suites, golden, parity
parity/                     The shared corpus (§3.4)
content/levels/             Level and demo files (moved here from packages/levels3 at Gate 8)
apps/api/                   The server (stays; gains dotnetRules.ts)
apps/game/, packages/*      The web build and TS packages: frozen during the port, archived at Gate 8
tools/blender/              Unchanged as the art source; gains an export target for Godot
scripts/port/               check.sh, web and Godot capture, compare, perf, device helpers
docs/engine-port/           This plan, the inventory, gate reviews
```

Godot can't read outside its project folder. Until Gate 8, `rules` tools copy the level files and
the compiled campaign into `godot/data/` as a build step. At Gate 8 the level files move to
`content/levels/` and everything points there.

### 4.2 Modules and how each one ports

**Ported** means translated line by line from TypeScript with its tests. **Rebuilt** means written
again on Godot's nodes and shaders from the TS as a specification. **Dropped** means the job goes
away natively.

| Today | Becomes | How |
|---|---|---|
| `packages/pathsim` | `rules/Driftlings.Sim` | Ported |
| `packages/levels3` (spec, validate, compile, shape, tide, plan, teach) | `rules/Driftlings.Levels` | Ported; plus a JSON5 reader (about 300 lines, tested against the `json5` package on every file) |
| `packages/levels3` (terrain gen, roots, decor) | `rules/Driftlings.Levels.Gen` | Ported (visual only, should match) |
| `packages/field` | `rules/Driftlings.Field` | Ported, with `Span<T>`; bakes on worker threads |
| `packages/net` types | `godot/src/Net/Api*.cs` | Generated records |
| `packages/audio` | Rendered bank plus `godot/src/Audio` | Rebuilt (§4.9) |
| `gfx/renderer`, `pipeline`, `autoQuality`, `stats` | `Gfx/` and the compositor effects | Rebuilt; the auto-quality logic is ported |
| `gfx/cameraRig`, `freeCam`, `twoFinger`, `cutaway` | `Gfx/CameraRig` and others | Ported maths, Godot input |
| `gfx/localLights`, `warmUp`, `assets` (dequantise) | Native lights, ubershaders, the importer | Dropped (a small warm-up stays for skinned and instanced gear) |
| `gfx/mergeStatic` | `Gfx/MergeStatic` | Rebuilt on `ArrayMesh`, with merged meshes split by area so Mobile's 8-lights-per-mesh limit holds |
| `world/*` (shell, dressing, themes, kits, decor, homesteads, backdrop, critters, particles, water, glow) | `World/` with shaders in `shaders/` | Rebuilt; placement and seeding logic ported so props land in the same spots |
| `terrain/*` | `Terrain/` | Rebuilt (chunks, batches, carving); the mesher comes from `rules` |
| `path/*` (path view, link props, arrows, signposts, beams, runes, tides, updrafts) | `Path/` | Rebuilt; `tideWater` pure functions ported |
| `actors/*` | `Actors/` | Rebuilt on `Skeleton3D`; interpolation and state-to-clip logic ported |
| `play/*` | `Play/` | Session, aim, sim events, ranking, controls: ported logic on Godot nodes |
| `hud/*`, `ui/*`, `play/cards.ts` | `Ui/`, `Hud/` | Rebuilt as `Control` scenes; the settings model, saves and progress are ported |
| `ui/hang.ts` | `Ui/Hanging` | Rebuilt (§4.7) |
| `teach/*` | `Teach/` | Rebuilt; demo windows become `SubViewport`s, demo logic ported |
| `galaxy/*`, `menu.ts`, `menuView.ts` | `Galaxy/`, `Menu/` | Rebuilt; layout data ported |
| `create/*` | `Create/` | Document, ops, geometry, tools' logic, problems and flow ported; overlay, labels, minimap and shell rebuilt |
| `hub/*`, `net/*` | `Hub/`, `Net/` | Rebuilt UI; client logic ported |
| `i18n/*` | `I18n/` and `i18n/*.json` | Tables converted by script once; the formatter ported |
| `graph/*` (old 2D editor) | – | Dropped |
| `hub/mod.ts` (moderation page) | Stays web, served by the API | Moved, not ported |
| `apps/native` (Electron), the Capacitor research | – | Dropped |

### 4.3 Data formats

- **Levels:** JSON5 stays the authoring format (comments matter).
  - Compiled levels are canonical JSON, as the server already stores them.
  - Prebaked campaign fields use the existing `.lrf` byte format, about 180 KB a level, so the
    first load on a tablet skips the bake.
  - Create and community islands bake at runtime, cached in `user://cache/fields/`, keyed by
    text hash and build (as IndexedDB is today).
- **Replays:** the same text codec.
- **Saves:** `user://settings.json`, `progress.json`, `auto-quality.json`, `net.json`,
  `islands/<id>.json5` with a `<id>.webp` thumbnail. Same schemas as today, so an import from
  the web build is a straight copy (open question 4).
- **Look data:** world palettes and light (`world/theme.ts`), `GRADE` and the presets become
  C# records in `World/Themes.cs` and `Gfx/Presets.cs`. They are code, typed and reviewable, and
  push into global shader uniforms.

### 4.4 Renderer per platform

| Target | Renderer | Driver | Notes |
|---|---|---|---|
| macOS, Windows, Linux desktop | Forward+ | Metal on macOS, D3D12 or Vulkan on Windows, Vulkan on Linux | All presets |
| Steam Deck | Forward+ to start, Mobile if Gate 7 measures it faster | Vulkan (RADV) | A Deck preset at 1280×800 |
| iPad | Mobile | Metal | MSAA rather than TAA; AO baked; MetalFX upscaling |
| Android tablets | Mobile | Vulkan | Compatibility as the fallback for GPUs without Vulkan |

`project.godot` sets `rendering/renderer/rendering_method` with `.mobile` overrides, so one project
serves every target. The shader baker is on for Apple and D3D12 exports
([4.5 dev 5](https://godotengine.org/article/dev-snapshot-godot-4-5-dev-5/)).

### 4.5 Rendering

- **Shared uniforms:** palettes, wind, the clock, the haze and the reduced-motion flag are global
  shader uniforms, the TSL `uniform()` pattern. Changing a world never recompiles a shader.
- **Shaders, one per family:**
  - `felt`, `terrain`, `grass`, `water`, `tide`, `glow` (cavern, spirit glass, runes),
    `critter`, `farisle`, `sky`, `galaxy`, `particle`.
  - MaterialX noise (Perlin, fractal, Worley) is ported once into `shaders/noise.gdshaderinc`,
    from the same MaterialX GLSL three.js uses, so the patterns match.
- **The post chain,** as compositor effects. Order as today, in linear HDR before the tone map:
  1. built-in SSAO and TAA (Forward+ only) or MSAA (Mobile);
  2. god rays (our radial pass);
  3. bloom;
  4. tilt-shift (two blur radii, band mask);
  5. grade (vibrance, contrast, warmth, echo tone, vignette);
  6. AgX (three.js's, ported);
  7. FXAA or SMAA;
  8. grain.

  Godot's own tone mapper is set to Linear, and its glow stays off if our bloom is needed to keep
  the order. Gate 0 checks exactly where compositor callbacks fall relative to Godot's TAA, glow
  and tone map, and the effects are placed accordingly.
- **Lights:**
  - The sun is a `DirectionalLight3D` with PSSM shadows, with presets mapped from the settings.
  - Lanterns, signposts, the portal and campfires are `OmniLight3D` with a limited range. On
    Mobile, merged meshes are split by area so no mesh sees more than 8 lights.
- **Level of detail:** Godot's automatic mesh LOD (generated on import), visibility ranges for the
  far isles and critters, and the per-preset counts already in the code (grass density, critters,
  far isles every other one on `low`).
- **Budgets:** draw calls, triangles, GPU time and memory per scene and preset, measured by the
  perf runner (§4.13) from Gate 2, with device budgets in Gate 7.

### 4.6 Terrain and runtime generation

- **Generate and bake:** `Generated` (spec → compiled + terrain SDF + decor) runs on a .NET `Task`.
  The field bakes on `Parallel.For` over blocks, and chunks mesh in parallel. Results come back
  to the main thread with `CallDeferred`, and meshes are built as `ArrayMesh` per batch (2×2×2
  chunks, as today).
- **Carving:** a basher, digger or bomb applies the same brushes, remeshes the dirty chunks off
  the main thread and swaps the batch.
- **Picking:** a C# ray test over the chunk triangles (as `Raycaster` does today), so no physics
  shapes are rebuilt on every carve.
- **Create:** rebakes are cancellable (`CancellationToken`): a newer edit stops a bake still
  running, as the worker is let go today.

### 4.7 UI

- **Theme:** `ui/lantern.tres` holds the colour tokens (from `--lf-*`), fonts (Fredoka, Nunito,
  Fraunces through `FontVariation`, Patrick Hand) and one `StyleBoxTexture` per sprite class in
  `sprites.css`, with the same 9-slice margins. The sprites stay rendered by
  `tools/blender/ui_sprites.py`.
- **The hanging system:**
  - `RopeAnchor` and `Hanger` are small `Control` classes. The same attributes become exported
    properties: anchor name, tie height, eyes, eye height, drop, sway, eyelets, ends.
  - A `Rigging` node per screen measures anchors and hangers after layout (`resized`,
    `sort_children`) and draws ropes, knots and eyelets inside each hanger with `_Draw`, so
    they sway with it.
  - Sway uses the transform offsets new in 4.7, so it never moves the layout. Reduced motion
    sets sway to 0.
  - `CheckRigging()` is a gdUnit4 test run on every screen at every capture size.
- **Screens:** HUD, cards (intro, pause, results, ranking), settings (five tabs, key
  rebinding), loading, toasts, the "How it works" library with live demos, the galaxy overlay,
  menu, Create's shell, hub and sheets. They are built as `.tscn` layouts plus C# behaviour,
  kept small enough to read whole.
- **Scaling:** stretch mode `canvas_items` with aspect `expand`. The UI scale setting drives
  `content_scale_factor`, and safe areas come from `DisplayServer`.
- **Markup:** `<b>` and `<br>` in messages become BBCode in `RichTextLabel`.

### 4.8 Languages

- **Tables:** converted once by script from `en.ts`, `nl.ts`, `fr.ts` and `de.ts` (and the level
  and demo tables) into `i18n/<lang>.json`. The JSON files are then the source.
- **Formatter:** ported as is (`{name}`, `{tap:Tap|Click}`, `{flag:yes|no}`, plural objects).
  - Plurals come from a small CLDR rule table for our four languages. French is "one" for 0 and
    1, and has "many" for very large round numbers.
  - Numbers are formatted per language (1,250 / 1.250 / 1 250).
  - It doesn't use .NET culture data, so trimmed builds behave the same everywhere.
- **Engine integration:** a custom `Translation` resource per language registers with
  `TranslationServer`, so `tr()` and automatic translation of `Control` text work.
- **Checks:** the i18n tests (key parity, placeholders, markup) are ported. The contact sheets
  (four languages at 1440×900, 1280×720, 1180×820 and 820×1180) come from the capture director,
  with an automatic overflow check (text wider than its box).

### 4.9 Audio

- **Pre-rendered, not synthesised live.** Gate 5 renders a bank from the existing Web Audio code
  in one capture run (an `OfflineAudioContext`):
  - per world, several eight-bar sections of each of the five stems;
  - stingers;
  - every SFX in a few variations;
  - Driftling voices in variations;
  - the ambient beds.
- **Playback in Godot:**
  - `AudioStreamSynchronized` keeps the stems in step, and `AudioStreamInteractive` handles
    sections and transitions
    ([4.3 docs](https://docs.godotengine.org/en/4.3/classes/class_audiostreaminteractive.html)).
  - `AudioStreamPlayer3D` plays spatial SFX.
  - Buses carry the volumes and a reverb.
- **Why:** it is cheaper and safer on tablets than a sample-by-sample C# synth, and it sounds
  the same. What we lose is infinite variation. A C# synth (`AudioStreamGenerator`) can come
  back later if the variety is missed (open question 5).

### 4.10 Input

- **Actions:** the 27 actions become `InputMap` actions, and rebinding saves overrides to the
  settings.
- **Touch:** tap, drag, pinch and twist come from our ported two-finger recogniser over
  `InputEventScreenTouch`/`Drag`; long press opens the library. Trackpads get pinch and pan
  gestures on macOS.
- **Gamepad (Gate 7b):**
  - focus navigation through every screen;
  - an aim cursor that snaps to the nearest Driftling;
  - the camera on the sticks;
  - Steam Input on the Deck. Glyphs can come later.

### 4.11 Settings, accessibility and saves

- **Settings:** the model ports as is: presets, values and merging over defaults.
  `ApplySettings` maps each value to Godot (render scale → `scaling_3d_scale`, upscaler →
  FSR1, FSR2 or MetalFX, anti-aliasing → MSAA, TAA, FXAA or SMAA, fps cap →
  `Engine.MaxFps`, and so on).
- **Reduced motion:** a global flag and a global shader uniform. Every system that moves reads
  it, and a test walks the scene to check.
- **Screen readers:** Godot's AccessKit support (4.5+) gives screen-reader names for the UI,
  which the web build only has through `aria` labels.
- **Saves:** `user://` files, written atomically (write to a temporary file, then rename).

### 4.12 The asset pipeline

- **Godot export target:** `tools/blender/build_all.sh` gains `TARGET=godot`. It exports plain
  GLB into `godot/assets/models/`, with no quantisation and no Meshopt (Godot can't read the
  custom dequantisation extras, and compresses meshes itself on import).
  `tools/optimize-models.mjs` keeps serving the web build until Gate 8.
- **Import settings:** each GLB's `.import` file (text, committed) sets mesh compression, LOD
  generation, shadow meshes and the root type.
- **Post-import script:**
  - it keeps `*_hub` markers where they are and moves other parts to the origin (today's
    `loadKit`);
  - it swaps materials named `felt*` and `thread` for the felt shader;
  - it moves material colours into vertex colours where `kitLife` and `cavernGlow` do that now.
- **Rigs and clips:** the Driftling's skeleton and clips import as an `AnimationLibrary`. V5
  already uses V4's rig, so no retargeting is needed. Outfits import as skinned meshes on the
  same skeleton.
- **UI art:** sprites and icons (WebP) import as textures. Their 9-slice margins live in the theme.
- **Kept as is:** `tools/blender` stays the only source of art, run headlessly, and nothing is
  ever edited in Godot's editor.

### 4.13 Tooling and conventions

- **`scripts/port/check.sh`, the one command to run before committing:**
  1. `dotnet build -warnaserror` and `dotnet test` (rules and parity);
  2. `godot --headless --path godot --import`;
  3. gdUnit4 tests (headless);
  4. a capture smoke test (one scene to PNG, not blank);
  5. on rules changes, the parity dump and compare.
- **The capture director (`godot/src/Tools/Capture.cs`):**
  - Run as `godot --path godot --resolution 1440x900 --fixed-fps 60 --disable-vsync -- --shots <plan.json> --out <dir>`.
  - It loads a level or screen, plays a replay to tick T, freezes the world clock, sets the
    camera pose, waits N frames and saves the viewport to PNG.
  - `--write-movie` makes the tour videos.
  - It replaces `scripts/shot.mjs` and the `window.__v2` globals: `--eval`-style hooks become
    named commands.
- **Performance:**
  - `--perf <scene>` records frame times (CPU and GPU), draw calls, triangles and memory to
    JSON. `scripts/port/perf-compare.mjs` compares runs, as `perf.mjs` does.
  - `--hitch` reports the worst frame after each kind of event.
  - F3 shows the same numbers in the game.
- **Conventions:**
  - Pin the Godot version (`godot/.godot-version`, binary from `$GODOT`).
  - One Godot instance at a time, never a test run during a capture.
  - Never edit `godot/.godot/`. Commit `.import` and `.uid` files.
  - Build worlds in C#; keep `.tscn` files small and hand-written.
  - Rules code has no Godot references and uses `JsMath` (§3.3).
  - C# is AOT-safe: no reflection-based serialisation, no `dynamic`, no runtime code
    generation.
  - Shader values that vary between materials are uniforms, not constants.
  - Godot work doesn't deploy to Cloudflare. Device builds are the deliverable, and changes to
    the web build (capture hooks) still deploy as today.

---

## 5. The phases, as gates

Sizes are ranges, because the look needs several rounds.

| Gate | Deliverable | Size (days of work) |
|---|---|---:|
| 0 | Toolchain spike: CLI build, test and capture; C# proven on iPad, Android and the Deck | 3–5 |
| 1 | The rules in C#, the parity corpus, server shadow mode | 6–9 |
| 2 | Vertical slice: First Steps playable with the felt look, a Driftling, the guide, the HUD | 10–14 |
| 3 | Every world rendered and every campaign level playable | 20–28 |
| 4 | UI kit, every screen, and four languages | 12–16 |
| 5 | Galaxy, menu, progress and sound | 10–14 |
| 6 | Create and Community, and the server switch | 18–24 |
| 7 | Tablet and Deck builds, performance budgets, touch; then gamepad (7b) | 10–14 (+5–7) |
| 8 | Parity sign-off and retiring the web build | 6–10 |
| | **Total** | **95–134 (+5–7)** |

**Order and overlap:**
- Gates 0 → 1 → 2 run in strict order.
- After Gate 2, Gate 3 (worlds) and Gate 4 (UI) can run side by side.
- Gate 5 needs Gate 4's kit, and Gate 6 needs Gates 3–5.
- Gate 7's device checks start in Gate 2: every gate's acceptance includes "runs on the iPad",
  so tablet problems surface early. Gate 7 is where budgets are signed off.

**The web build during the port:**
- It stays live and deployed as today, but frozen for gameplay (§3.6).
- It gains only the capture hooks (Gate 2), content fixes and bug fixes.
- New features wait for the port, or are built natively.

### Gate 0: toolchain spike (3–5 days of work, plus time on the devices)

- **Goal:** prove the whole loop from a terminal, and prove C# on the target devices, before
  porting anything.
- **Deliverables:**
  - `godot/` on Godot 4.7.2 .NET, with export presets for macOS, Windows, Linux, iOS and Android.
  - `rules/` with the first ported pieces: `detMath`, the replay codec, the fingerprint, the
    JSON5 reader and `JsMath`, with their xUnit tests.
  - A first TS dump of every campaign level's compiled JSON and fingerprint, for the C# side
    to check against before the compiler is ported.
  - `scripts/port/check.sh`.
  - A test scene:
    - `driftling.glb` imported, skinned and walking on a plane in felt (a first felt shader);
    - a sky shader;
    - AgX from three.js;
    - one compositor effect (tilt-shift) and built-in glow;
    - 30 omni lights.
  - The capture director writing that scene to PNG from the CLI.
  - Device builds:
    - an iPad build installed through Xcode;
    - an Android tablet APK installed with `adb`;
    - a Linux build run on the Steam Deck in desktop mode.
  - On each device the test scene also:
    - parses a level with `System.Text.Json` and our JSON5 reader under trimming;
    - writes and reads `user://`;
    - calls `GET /api/health` over HTTPS;
    - runs a `Task` on a worker thread;
    - reads every campaign level with the JSON5 reader, fingerprints the dumped compiled
      levels, and round-trips their solutions through the replay codec.
  - A note on where compositor callbacks fall against TAA, glow and the tone map in both
    renderers.
  - A note on whether macOS keeps rendering a background capture window.
- **Acceptance:**
  1. `check.sh` passes from a clean clone in one command, with no prompts.
  2. The capture is produced with no person at the keyboard.
  3. The iPad and Android builds run the scene for 15 minutes at 60 fps without a crash, with
     frame times logged to a file and pulled off the device.
  4. Every device produces the same fingerprints and replay texts as TypeScript.
- **Decision:** C# stays, or Plan B (§1). It is written down in `docs/engine-port/gate0.md`.

### Gate 1: the rules in C# and the parity corpus (6–9 days of work)

- **Deliverables:**
  - `Driftlings.Sim`, `Driftlings.Levels` (with `.Gen`) and `Driftlings.Field`, with every
    vitest case ported (pathsim's 87, levels3's 40, field's 7) and the golden test reading
    `golden.json`.
  - `scripts/parity/dump.ts` and the `parity/` corpus (§3.4), including an export of live
    community levels and best runs from the server.
  - `driftlings-rules` (NativeAOT, JSON lines).
  - `apps/api` with `dotnetRules.ts`, async `GameRules`, `GAME_RULES=shadow` and a multi-stage
    Dockerfile, deployed to the server in shadow mode.
  - The on-device self-test scene.
- **Acceptance:**
  1. Zero differences across the corpus: fingerprints, canonical compiled JSON, problem lists,
     hash trails, verdicts and codec errors.
  2. `golden.json` passes in C#.
  3. The API's tests pass with the C# rules behind `GameRules`.
  4. Shadow mode is live, with no differences logged so far. (The switch waits for the clean
     period in Gate 6.)
  5. The C# bake hash matches for all campaign levels; a mismatch is investigated but doesn't
     block.
  6. Verifying the longest campaign solution takes no longer than in TypeScript.

### Gate 2: vertical slice: First Steps (10–14 days of work)

- **Deliverables:**
  - **Level and terrain:**
    - First Steps (Meadow 1) generated and baked in C# on threads;
    - terrain chunks with the terrain shader, path dirt and the brook;
    - grass (first version);
    - the meadow kits: tree, rocks, flowers, home tree, portal;
    - the meadow sky, light and fog from its theme.
  - **Driftlings:** V5 driven by the sim, interpolated between ticks, with the clips for walk,
    fall, splat, arrive and exit.
  - **Play:** the guide skill (assign, point, signposts, branch arrows, hover ring), the camera
    rig (orbit scheme) with mouse and touch, the minimal HUD in the felt and wood sprites (skill
    shelf, counters, clock against par, pause, speed, rewind, nuke), a simple intro card and a
    results card.
  - **Look and ranking:** post chain v1 (AgX, bloom, tilt-shift, grade, vignette, MSAA or SMAA),
    and ranking (the run goes to the server in shadow mode).
  - **Parity tooling:**
    - the web build's capture hooks: `?pose=`, `?freeze=` and `?seek=` (deployed);
    - the Godot capture director's matching options;
    - `scripts/port/compare.mjs`;
    - the first side-by-side review page (§6).
- **Acceptance:**
  1. First Steps plays from start to finish with a mouse and on the iPad by touch.
  2. A Godot run ranks on the server, and the TS and C# verdicts agree.
  3. Six side-by-side poses are reviewed as "the same game".
  4. No frame over 33 ms after the first skill or the first signpost (hitch report).
  5. Desktop high at 1440×900@2× holds 90 fps or more (the web holds 62). The iPad at `medium`
     holds 60.
- **Go or no-go:** is the port worth continuing? (§1).

### Gate 3: every world, every level (20–28 days of work)

Five sub-gates, each with its own captures and review: 3a Meadow complete, 3b Crystal Caverns,
3c Cloud Sea Ruins, 3d Mushroom Forest, 3e Coral Cove. Gate 4 can run alongside it.

- **Deliverables:**
  - **Every link prop and skill view:** bridges and planks, tunnels and carving, digs, blasts,
    floaters, climbers, crumbles, gates, lifts and stones, wisps, spirit glass and lanterns,
    prisms, light beams and doors, mine carts, gusts and umbrellas, updrafts and kites, runes,
    tides and lagoons, rafts.
  - **Every world system:** homesteads and rims, villages, far isles, roots, critters per world,
    particles, petals, cavern glow, cloud sea, forest life, lighthouse, campfires.
  - **Driftlings:** outfits and gear, and every sim event shown.
  - **Quality:** the presets wired to Godot (low, medium, high, ultra), plus a desktop
    performance pass.
- **Acceptance:**
  1. All 26 campaign levels play their reference solution in Godot from the CLI
     (`--play <level> --solution`) and end on their golden hash.
  2. Every level has at least three side-by-side poses and every mechanic one close-up, reviewed
     per sub-gate.
  3. Geode Deeps (the heaviest) holds 60 fps on desktop ultra and 90 on high at 1440×900@2×.
  4. The iPad holds 60 on `medium` on Brookside Stroll and Lantern Glade.

### Gate 4: UI kit, every screen, four languages (12–16 days of work)

- **Deliverables:**
  - **UI kit:** `lantern.tres` (theme, fonts, every 9-slice), the hanging system with its rigging
    check, and a widget gallery scene for review.
  - **Screens:** the full HUD; cards (intro with its demo window, pause, results with stars,
    score lines and ranking); settings (graphics, audio, controls with rebinding, gameplay,
    accessibility, language); loading and toasts; the "How it works" library with live demos
    (`SubViewport` stage).
  - **Languages:** the JSON tables, formatter, plurals, tap or click wording by input device,
    and BBCode markup. Contact sheets come from the capture director.
  - **Accessibility:** reduced motion, UI scale, screen shake, high contrast, colour-safe.
- **Acceptance:**
  1. The ported i18n tests pass.
  2. Every screen has every key in all four languages, with no overflow at the four sizes.
  3. The rigging check passes on every screen and size.
  4. With reduced motion on, nothing sways or drifts (scene walk test).
  5. The UI pass is reviewed side by side with the web.

### Gate 5: galaxy, menu, progress and sound (10–14 days of work)

- **Deliverables:**
  - **Menu:** the main menu over the live title island (strolling Driftlings, campfire friends,
    the signpost menu).
  - **Galaxy:** islands, shrines, threads, unlock state, the atmosphere, comet ring, waterfalls,
    fly-to, and the unlock-all option.
  - **Progress and flow:** saves (best per level, stars, seen), and the full flow from menu to
    galaxy to level to results to the next level.
  - **Sound:** the rendered audio bank (§4.9) with adaptive stems by intensity, stingers,
    spatial SFX, voices, ambience, the settings volumes and mute in the background.
- **Acceptance:**
  1. The whole campaign plays from the menu with no web involved.
  2. Galaxy and menu captures are reviewed.
  3. A listening review against the web build, from a list of moments to compare.
  4. Load times on desktop: menu ≤ 1.5 s, galaxy ≤ 1 s, a campaign level ≤ 2 s (the web takes
     0.5–3.3 s on a local server, `docs/perf/README.md`). They are recorded on the iPad.

### Gate 6: Create and Community (18–24 days of work)

- **Deliverables:**
  - **Create:**
    - the document, undo and ops;
    - the eleven tools;
    - the overlay gizmos, labels and minimap;
    - live island regrowth on threads with cancellation;
    - the flow preview ("left alone, 12 of 20 get home");
    - test play in place;
    - the checklist and problems in four languages;
    - drafts and thumbnails in `user://`;
    - publishing.
  - **Hub:** tabs, search, world chips, paging, the level sheet (play, like, share, report,
    leaderboard), and Mine.
  - **Accounts:** anonymous, email and OAuth through the app link or a typed code, merging.
  - **Runs:** the offline run queue.
  - **Server changes:**
    - the app redirects and the share pages' "Open in Driftlings";
    - the moderation page served by the API;
    - the switch to `GAME_RULES=dotnet` once the shadow log is clean.
- **Acceptance:**
  1. On the iPad by touch and on desktop: build an island from scratch, clear it, publish it,
     open it on another device from its share link, play it and rank on it.
  2. A port of `api-smoke.mjs` passes against the live server.
  3. Create's capture set is reviewed.

### Gate 7: tablets, the Deck, budgets and input (10–14 days of work, plus 7b gamepad 5–7)

- **Deliverables:**
  - **Builds:** signed builds for an iPad, Android tablet and Steam Deck, and desktop
    builds for macOS, Windows and Linux.
  - **Quality:** per-device presets, and auto quality ported to measure real frame rates.
  - **Touch polish:** long press, safe areas, hit targets, two-finger rotate.
  - **Measurement:** an on-device perf recorder pulled off with `adb`, Xcode or `scp`, and a
    20-minute soak per device.
- **Proposed budgets (devices still to be named):**

  | Device | Preset | Frame rate | Other |
  |---|---|---|---|
  | A Mac at 1440×900@2× | high / ultra | ≥ 90 / ≥ 60 fps | Load ≤ 2 s |
  | iPad | medium | 60 fps held over 20 minutes | Memory ≤ 1.5 GB; app ≤ 200 MB |
  | Android tablet | low or medium | 45 fps held (the auto-quality floor) | Memory ≤ 1.2 GB; APK ≤ 150 MB |
  | Steam Deck at 1280×800 | Deck preset | 60 fps held | |

- **Gate 7b, gamepad:** focus navigation everywhere, the aim cursor, the camera on sticks, and
  Steam Input on the Deck.
- **Acceptance:** every budget met, or a recorded decision to relax it. A soak report per device.

### Gate 8: parity sign-off and retiring the web (6–10 days of work)

- **Deliverables:**
  - Every row of the parity checklist (§7) ticked or explicitly dropped.
  - A full side-by-side sweep, and its fixes.
  - The TypeScript rules out of the server image (`GAME_RULES=dotnet` only).
  - The web game replaced at `driftlings.example` by a page with the builds and share-link
    handling (or kept frozen at a `/classic` path, open question 3).
  - `apps/game`, `packages/*` and `apps/native` archived on `archive/web-threejs`.
  - Level files moved to `content/levels/`.
  - `README.md` rewritten for the native game.
- **Acceptance:** the review page is signed off, and the API runs on the C# rules alone with
  the corpus green.

---

## 6. Visual parity: how it is checked

A side-by-side review needs both builds to draw the same moment. That takes four things:

1. **The same moment in the sim.**
   - Both builds play the level's reference solution (or a stored replay) to tick T: `?seek=T`
     on the web, `--seek T` in Godot.
   - The sim is identical, so every Driftling stands in exactly the same spot.
2. **The same world clock.**
   - The web gains `?freeze=<seconds>`, and Godot `--freeze <seconds>`. Wind, water, critters,
     sway and particles are posed at that time.
   - Critters and decor are seeded by the island in both builds, and placement logic is ported
     as is, so props stand in the same places.
3. **The same camera.**
   - A pose is `{goal, yaw, pitch, zoom}` in the rig's own terms (`?pose=` on the web, `--pose`
     in Godot).
   - The rig's maths is ported, so distance, pitch and field of view come out the same.
   - Shots use a fixed size and pixel ratio (1440×900 at 1×, and 1180×820 at 2× for the tablet
     view).
4. **The same settings.** The same preset, with TAA off in parity shots (SMAA in both), because
   temporal jitter differs.

**Shot lists:** `docs/engine-port/shots/<gate>.json`, a list of
`{id, level, seek, freeze, pose, preset, size, ui}`. Each gate adds its own: about six in Gate 2,
three per level and one per mechanic in Gate 3, and every screen in four languages in Gate 4.

**Capture and compare:**

- `scripts/port/web-shots.mjs` (Playwright, as today) and the Godot capture director both read
  the list.
- `scripts/port/compare.mjs` writes, per shot, `web.png`, `godot.png`, a difference heat map and
  an edge overlay.
- It also writes the metrics:
  - **SSIM on luminance:** structure.
  - **Mean ΔE2000 in CIELAB, in the whole frame and in sky, land and path regions:** palette.
  - **Edge IoU:** silhouettes line up, which means the camera and geometry match.
  - **Luminance histogram distance:** exposure and grade.

**The review page:** `docs/engine-port/review/<gate>/index.html`, the gate pattern. It shows each
shot with a slider, an onion skin, a blink toggle and the metrics. 

**What the numbers do:**

- Metrics flag shots for review; they don't pass or fail the look.
- The structural check is strict. Below 0.85 edge IoU (a starting threshold, tuned in Gate 2)
  means the camera or the geometry is wrong, and that is fixed first.
- Colour and structure scores rank the shots so the review starts with the worst.
- Where the native build is deliberately better (sharper shadows, more lights, MSAA), the shot is marked "better, accepted" and leaves the list.

---

## 7. Parity checklist

Every feature of the web game and its port task. **P** = port the logic, **R** = rebuild on the
engine, **D** = drop or replace. Numbers are gates.

| Area | Feature | Port task | Gate |
|---|---|---|---|
| Rules | Path sim: 12 skills, 19 edge kinds, 21 states, 33 events | P `Driftlings.Sim` | 1 |
| Rules | Replay codec, `verifyReplay`, limits, error codes | P | 1 |
| Rules | Fingerprint, `SIM_VERSION`, hash, snapshots | P | 1 |
| Rules | Scoring (`score3`), stars, score lines | P | 1 |
| Rules | JSON5 levels, `validate` (59 problem codes), `compile`, shapes, tides, light graph | P `Driftlings.Levels` + JSON5 reader | 1 |
| Rules | Plans, solutions, demos (`teach`) | P | 1 |
| Rules | Golden campaign test | P (reads `golden.json`) | 1 |
| Rules | Terrain generator, roots, decor placement | P `Levels.Gen` | 1 |
| Rules | Density field, bake, brushes, surface nets | P `Driftlings.Field` | 1 |
| Server | Verifies runs and authors' clears | Shadow, then switch to `driftlings-rules` | 1, 6 |
| Play | Session: attach and detach, 60 Hz, interpolation | P | 2 |
| Play | Fast-forward 1×/2×/4×, pause with assigning, rewind 3×5 s, release rate, nuke | P | 2, 3 |
| Play | Aim: nearest Driftling in reach, hover ring, aim slow-motion | P | 2 |
| Play | Guide, signposts, branch arrows, junction defaults chevrons | R | 2 |
| Play | All link props and skill views (§5 Gate 3) | R | 3 |
| Play | Collectibles | R | 3 |
| Play | Results, stars, score lines, ranking, offline queue | R + P | 2, 4, 6 |
| Play | Cozy rules: time never fails, quiet start before release (onboarding) | P | 2 |
| Camera | Rig (zoom drives distance, pitch, FOV, miniature strength), three schemes, edge pan, invert Y | P maths, R input | 2 |
| Camera | Follow a Driftling, look at the spot (double-click) | P | 2 |
| Camera | Free camera, cutaway | P | 3 |
| Input | 27 rebindable actions | R `InputMap` | 4 |
| Input | Touch: tap, drag, pinch, twist, long press | P recogniser | 2, 7 |
| Input | Gamepad | R | 7b |
| Look | Felt material | R shader | 0, 2 |
| Look | Terrain material (dirt, moss, strata, cut faces, crumble) | R shader | 2, 3 |
| Look | Grass (wind, trample, craters, cutaway) | R | 2 |
| Look | Brook, waterfalls, tide water, lagoons | R | 2, 3 |
| Look | Sky per world, time of day | R sky shader | 2, 3 |
| Look | Haze chain (theme × level × slider × grade) | P | 2 |
| Look | Post: AO, AA modes, god rays, bloom, tilt-shift, lens DoF, grade, vignette, AgX, sharpen, grain, render scale and FSR | R compositor + built-ins | 2, 3 |
| Look | Local lights (lanterns, signposts, portal, campfires) | R `OmniLight3D` | 2, 3 |
| Look | Shadows (presets, soft) | R | 2 |
| Worlds | Meadow (homesteads, village, rims, critters, petals, brook) | R | 3a |
| Worlds | Crystal Caverns (cavern glow, gems, beams, prisms, doors, carts, glimmer, bats) | R | 3b |
| Worlds | Cloud Sea Ruins (cloud sea, temple, updrafts, gusts, kites, balloons, sky whale) | R | 3c |
| Worlds | Mushroom Forest (night, spirit glass, lanterns, forest life, bounce) | R | 3d |
| Worlds | Coral Cove (tides, lagoons, rafts, lighthouse, gulls, crabs) | R | 3e |
| Worlds | Far isles, roots, the echo grade | R | 3 |
| Actors | V5 Driftling, clips, fear wobble, pick wave, whisk home | R + P | 2 |
| Actors | Outfits per world, gear (tools, kite, prism, lantern, raft, kit) | R | 3 |
| Actors | Campfire friends, menu parade | R | 5 |
| Perf | Merge static, LOD, presets, auto quality, F3 stats | R + P | 2, 3, 7 |
| Perf | Shader warm-up | D (ubershaders, shader baker) plus a small warm-up | 2 |
| Perf | Terrain bake cache, prebaked campaign | R | 2 |
| UI | Tokens, 9-slice felt and wood, fonts | R theme | 4 |
| UI | Rope hanging system and rigging check | R | 4 |
| UI | HUD (lantern HUD) | R | 2, 4 |
| UI | Cards: intro, pause, results | R | 2, 4 |
| UI | Settings: five tabs, presets, rebinding | R + P model | 4 |
| UI | Loading screen, toasts | R | 4 |
| UI | "How it works" library with live demos | R `SubViewport` + P demo logic | 4 |
| Screens | Main menu over the title island | R | 5 |
| Screens | Galaxy map | R | 5 |
| Screens | Progress, unlocks, `?unlockAll` | P (`--unlock-all`) | 5 |
| Create | Document, undo, ops, geometry | P | 6 |
| Create | Eleven tools | P logic, R interaction | 6 |
| Create | Overlay, labels, minimap, thumbnails | R | 6 |
| Create | Live regrowth, flow preview, test in place | R threads + P | 6 |
| Create | Problems and checklist, kept clear, drafts, publish | P + R | 6 |
| Community | Hub tabs, search, chips, paging, sheet, likes, plays, reports, leaderboards | R UI + P client | 6 |
| Community | Accounts: anonymous, email, OAuth, merge | R (app link or code) | 6 |
| Community | Share links `/l/:code` | API change | 6 |
| Community | Moderation page | Moved to the API (web) | 6 |
| Languages | English, Dutch, French, German; vars, tap or click, plurals, numbers, markup | P formatter, D TS tables → JSON | 4 |
| Languages | Level names, hints, demo captions | P tables | 4 |
| Access | Reduced motion everywhere, UI scale, screen shake, high contrast, colour-safe | P + R | 4 |
| Saves | Settings, progress, auto quality, net token and queue, drafts | P to `user://` | 2–6 |
| Audio | Adaptive music, stingers, SFX, voices, ambience, reverb, volumes | R (rendered bank) | 5 |
| Tooling | Captures and gate reviews | R capture director | 0, 2 |
| Tooling | Perf, profile, hitch, scene census | R `--perf`, `--hitch`, F3 | 2 |
| Tooling | API smoke and seeding | P | 6 |
| Dropped | WebGL fallback, Electron and Capacitor shells, the old 2D graph editor, the Meshopt loader hack, `lr.*` save migration, URL look overrides (replaced by CLI options and a dev console) | D | 8 |

---

## 8. Risks and mitigations

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| 1 | **C# on iOS** (NativeAOT, experimental in Godot) crashes, trims away bindings or performs poorly | Medium | High | Gate 0 on a real iPad before any porting; AOT-safe coding rules; Plan B (GDScript + C++ GDExtension) decided in Gate 0, when it costs nothing |
| 2 | **The look doesn't carry over:** felt sheen, the AgX curve, post order, noise, grass | Medium | High | Port three.js's AgX and MaterialX noise exactly; side-by-side captures from Gate 2; a review at every sub-gate; "better, accepted" as an explicit outcome |
| 3 | **Tablet performance and thermals:** 6–16M triangles a frame on desktop today; 8 lights per mesh on Mobile; compute post at retina | Medium | High | iPad acceptance in every gate from 2; budgets (Gate 7); LOD and visibility ranges; render scale with MetalFX or FSR; lights split by area; presets per device |
| 4 | **Determinism drift** between C# and TS (rounding, key order, sort stability, floats on the mobile .NET runtimes) | Low | High | `JsMath` rules; corpus with fuzzing; shadow mode on the live server; campaign precompiled; community islands play the server's compile; on-device self-test |
| 5 | **Friction in the way of working:** no off-screen rendering, files the editor rewrites, the import cache, `.uid` files, Godot's hot-reload limits for C# | Medium | Medium | Gate 0 builds the CLI loop first; worlds in code and small `.tscn`; the capture director; written conventions; one Godot instance at a time |
| 6 | **Scope of Create and Community** (9,000 lines, interaction-heavy, touch) | Medium | Medium | Logic ported, not redesigned; generous sizing; the old graph editor dropped; touch tested from Gate 2 |
| 7 | **Two builds to maintain** for months | High | Medium | Gameplay frozen on the web; the rules change only in both with the corpus; the web retires as soon as Gate 8 signs off |
| 8 | **Audio loses its life** when rendered | Low | Medium | Several sections per stem and variations per sound; a listening review; a C# synth later if missed |
| 9 | **Sign-in and deep links** differ per platform | Medium | Low | The typed-code fallback works everywhere; app links on iPad and Android only |
| 10 | **Engine churn:** 4.8 with .NET 10 mid-port; compositor still experimental | Medium | Low | Pin the version; upgrade only at a gate boundary with the check script and a capture sweep; compositor effects kept in one folder behind one interface |

---

## 9. What we drop, simplify, and gain

**Dropped or simplified:**

- The WebGL2 fallback and its reduced path. Godot's Compatibility renderer covers old Android
  GPUs instead.
- `LocalLight` pooling, most of `warmUp`, and the quantisation and dequantisation hack in model
  loading.
- The old 2D graph editor (`graph.html`): Create and a text editor replace it.
- Electron, Capacitor and the WebGPU flag research for the Deck (`docs/native/`).
- Procedural audio at runtime, in favour of a rendered bank (§4.9).
- Phone layouts (already out of scope).
- The `lr.*` save migration, and URL look overrides (replaced by CLI options and the F3 panel).
- The moderation page leaves the game and moves to the API.

**Gained natively:**

- **No first-use shader stutter:** ubershaders, plus the shader baker for Metal and D3D12.
- **Many lights** on desktop through Forward+'s clustered lighting, without a custom pool.
- **Cheap MSAA** on the iPad's tile-based GPU; **MetalFX** upscaling; **HDR output** (4.7) where
  the display supports it.
- **Real threads** for baking and the flow preview, with the frame rate unaffected.
- **No WebGPU uncertainty:** the Deck no longer needs Chromium flags, and Android no longer
  depends on whether its WebView exposes WebGPU.
- **Storage that doesn't vanish** with a browser's site data; **offline play** by default.
- **Screen-reader support** through AccessKit; real gamepad support and Steam Input.
- **Demo windows as `SubViewport`s,** with no compositing inside the post chain.
- **One rules implementation** for the game, the server and the tests.

---

## 10. Open questions

1. **Devices:** which iPad, which Android tablet and which Steam Deck (LCD or OLED) should the
   budgets name? Gate 0 needs at least the iPad.
2. **Installing on the iPad:** a free personal team in Xcode (apps expire after 7 days) or a paid
   Apple developer account for TestFlight? This is about installing, not a store release.
3. **The web after Gate 8:** retire the game page entirely, or keep the frozen three.js build at a
   `/classic` path?
4. **Progress from the web:** offer a one-time export code in the web build to carry progress and
   settings into the app, or start fresh?
5. **Audio:** is a rendered music bank (§4.9) fine, or is infinite procedural variation worth a C#
   synth?
6. **Godot 4.8:** move to it (and .NET 10) as soon as it is stable, at the next gate boundary?

---

## Sources

Engine state and features (all retrieved 3 October 2026):

- Godot download archive (4.7.2 stable, 4.8 dev 7): https://godotengine.org/download/archive/
- Godot 4.8 dev 7 (feature freeze, .NET 10): https://godotengine.org/article/dev-snapshot-godot-4-8-dev-7/
- Godot 4.7 release: https://godotengine.org/releases/4.7/
- Godot 4.4 release (Metal, ubershaders, AgX): https://godotengine.org/releases/4.4/
- Godot 4.5 dev 5 (shader baker): https://godotengine.org/article/dev-snapshot-godot-4-5-dev-5/
- Reducing pipeline-compilation stutter: https://docs.godotengine.org/en/stable/tutorials/performance/pipeline_compilations.html
- Renderer comparison (Forward+, Mobile, Compatibility): https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html
- `CompositorEffect` (experimental): https://docs.godotengine.org/en/stable/classes/class_compositoreffect.html
- C# platform support (4.7 docs): https://docs.godotengine.org/en/stable/tutorials/scripting/c_sharp/index.html
- C# platform state in 4.2 (NativeAOT on iOS): https://godotengine.org/article/platform-state-in-csharp-for-godot-4-2/
- Godot forum on C# for iOS releases: https://forum.godotengine.org/t/is-the-ios-support-good-enough-when-using-the-mono-version-for-a-full-release/128950
- Command-line reference (4.7): https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html
- Off-screen rendering proposal: https://github.com/godotengine/godot-proposals/issues/5790
- Localisation with gettext (plurals): https://docs.godotengine.org/en/stable/tutorials/i18n/localization_using_gettext.html
- `AudioStreamInteractive`: https://docs.godotengine.org/en/4.3/classes/class_audiostreaminteractive.html
- Web export: https://docs.godotengine.org/en/latest/tutorials/export/exporting_for_web.html
- Android export size issue: https://github.com/godotengine/godot/issues/104137
- gdUnit4: https://github.com/godot-gdunit-labs/gdUnit4
- godot-rust (gdext): https://github.com/godot-rust/gdext
- Unreal Engine 5.8 released: https://forums.unrealengine.com/t/unreal-engine-5-8-released/2729274
- UE 5.8 overview and UE6 timing: https://gamefromscratch.com/unreal-engine-5-8-released/ and https://wnhub.io/news/engines/item-51157
- Unreal Engine 5.7: https://www.unrealengine.com/news/unreal-engine-5-7-is-now-available
- Unreal rendering features by platform: https://dev.epicgames.com/documentation/unreal-engine/rendering-features-reference?lang=en-US
- Unreal mobile depth of field: https://dev.epicgames.com/documentation/unreal-engine/mobile-depth-of-field-in-unreal-engine
- Unreal automation tests: https://dev.epicgames.com/documentation/en-us/unreal-engine/configure-automation-tests-in-unreal-engine
- Unreal tests from the command line: https://craftedcart.gitlab.io/unrealbookoftips/building_and_testing/test_from_the_command_line.html
- Unreal off-screen rendering: https://github.com/ibbles/LearningUnrealEngine/blob/master/Offline%20rendering.md
- Diffing Unreal assets: https://www.unrealengine.com/blog/diffing-unreal-assets
- Git with Unreal Engine 5: https://www.anchorpoint.app/blog/git-with-unreal-engine-5
- Unreal mobile build sizes: https://forums.unrealengine.com/t/what-is-the-minimum-size-of-the-unreal-engine-based-mobile-application/461166 and https://georgy.dev/posts/reducing-mobile-build-size/
- Unreal disk space: https://forums.unrealengine.com/t/required-disk-space-to-install-ue5-from-source/2742506
- Unreal royalty: https://www.cgchannel.com/2024/10/epic-games-to-cut-royalty-rate-on-unreal-engine-games/
- Unreal HTML5 support ended: https://forums.unrealengine.com/t/html5-support/1172997
- Clang floating-point contraction: https://clang.llvm.org/docs/UsersManual.html and https://zenn.dev/mod_poppo/articles/c-fp-contract?locale=en

In this repository: `docs/native/research.md` (the WebGPU wrapper research of 1 October 2026),
`docs/perf/README.md` (today's frame rates and load times) and `docs/art/ART_DIRECTION.md` (the
look).
