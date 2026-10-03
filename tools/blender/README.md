# Blender asset pipeline (Driftlings v2)

Everything here is procedural Python run headless in **Blender 5.2 LTS**: no hand-edited `.blend` files.
The GLBs are written to `apps/game/public/assets/`.

## Rebuild

```bash
tools/blender/build_all.sh                 # all GLBs (~25 s), then prints a verification summary
PREVIEWS=1 tools/blender/build_all.sh      # also renders EEVEE preview stills to tools/blender/previews/
MESHOPT=1 tools/blender/build_all.sh       # lemming.glb with EXT_meshopt_compression (474 KB -> 284 KB)
BLENDER=/path/to/blender tools/blender/build_all.sh

# single scripts
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/lemming.py -- [flags]
#   --sheet            pose contact sheet          --previews     rest-pose stills (3/4, side, face, back)
#   --closeups         side close-up pose sheet    --strip=walk,cheer   frame strips of those clips
#   --only=walk,idle   bake only some clips        --no-anim / --no-export / --model-preview / --seam-debug
node tools/blender/inspect_glb.mjs apps/game/public/assets/*.glb   # names, tris, bones, clips, bytes
```

| file | what |
| --- | --- |
| `common.py` | shared helpers: metaball→voxel-remesh→smooth→decimate, lathe, tubes, vertex colours, AO bake, export, preview lighting and contact sheets |
| `lemming.py` + `lemming_anims.py` | lemming model, rig, skin weights, 16 clips, umbrella and tools; `--variant vN` builds a design variant |
| `lemming_variants.py` + `lemming_variant_model.py` | variant design data (v1/v2/v3) and their generic builder (shape, hair locks, face, skin, colours) |
| `compare_variants.py` | renders the variant comparison sheet + walk strip from the exported GLBs |
| `lemming_v4.py` + `compare_v4.py` | V4 "crafted plush" (V1 + fluff, stitches, collar/cuffs, face morph targets) and its V1-vs-V4 sheet |
| `compare_v4b.py` | V4 readability check: the first V4 (`--v4a`) vs the readable V4 at in-game size (`previews/v4b_readability.png`) |
| `props_tree.py` | tree + `tex/leaf.png` |
| `props_rocks.py`, `props_mushrooms.py`, `props_flowers.py` (flowers + butterfly), `props_bridge.py` | props |
| `props_farisles.py` | the far islands in the sky (`farisles.glb`): castle village, windmill hamlet, temple, spire, forest isle and small ones, each with `*_window` glass and `*_fall<k>` waterfall lips; `COLOR_0` = albedo × occlusion, alpha = surface class |
| `inspect_glb.mjs` | GLB verifier (plain Node, no deps) |

## Conventions

* **Units:** 1 unit = 1 lemming height. **Orientation (glTF):** +Y up, models face **+Z**, origin at the base/feet.
  (In Blender they are authored Z-up facing -Y; the exporter converts.)
* **Materials** are plain glTF PBR (`baseColorFactor` + roughness). The game swaps in its own felt shader.
* **`COLOR_0` (vec4)** is on every mesh except the lemming's eyes and mouth.
  `rgb` is a *multiplicative tint* (glTF rule: `albedo = baseColorFactor * COLOR_0.rgb`). It carries the baked
  soft occlusion, blush and per-part variation. `a` is an **asset-specific mask**:

| asset | `COLOR_0.rgb` | `COLOR_0.a` |
| --- | --- | --- |
| lemming | per-part tint, baked crevice occlusion, cheek **blush** (pink), darker feet | **seam mask**: 1 at stitch seams (face/hair rim, neck, shoulders, wrists, ankles, body side seams), soft ~2 cm falloff |
| umbrella | white | seam mask along the ribs |
| tools | white (mallet: darker bands) | mallet head bands (0 elsewhere) |
| tree `trunk`/`canopy`/`leaves` | canopy darker inside and lighter/warmer at the tips; bark darker at the roots | **wind weight**: 0 at the trunk base up to 1 at the canopy rim (for vertex sway) |
| rocks | mottling + contact darkening | **moss mask** (tops) |
| mushrooms | tint | **emissive mask**: 1 on the gills, 0.35 on the cap dots (glow at dusk) |
| mushroom kit, `vfelt` / `vsoft` / `vglow` parts | the colour itself (× baked AO, except on `vglow`) | **sway**, inverted: 1 still, lower sways more (the game moves it in the vertex shader, `world/kitLife.ts`) |
| flowers | tint | **wind weight**: 0 at the root up to 1 at the head |
| bridge / plank | per-plank tint, grain | **edge mask**: 1 at plank edges and ends |
| butterfly wings | the full wing pattern (the wing material is white) | 0 |

Three.js: `GLTFLoader` enables `vertexColors` automatically. `COLOR_0` has 4 components, so a stock
material would also multiply opacity by `a`. Harmless while opaque, but custom shaders should read `.a` as the mask.

## lemming.glb (474 KB, 8.0k tris)

Meshes: `lemming` (skinned body, 6.7k tris, materials `felt_blue`, `felt_peach`, `felt_green`), `eye_L`/`eye_R`
(glossy button domes, `eye_black` + `eye_shine` catch-lights), `mouth` (embroidered smile, `thread`).
The eyes and mouth are **rigid meshes parented to bones** (child nodes of `eye_L`, `eye_R` and `mouth`, which are children of `head`).
Bounds: x ±0.30, y 0 … 1.05 (the head/hair top is ~0.93 and the tuft reaches 1.05), z ±0.26.

**Bones (23):** `root` → `hips` → `spine` → `chest` → `head` → {`tuft`, `hat`, `eye_L`, `eye_R`, `mouth`};
`chest` → `upperarm_L/R` → `forearm_L/R` → `hand_L/R`; `hand_R` → `prop`;
`hips` → `thigh_L/R` → `shin_L/R` → `foot_L/R`. (`_L` = the lemming's own left = glTF +X.)

* `prop` sits in the right mitten. Its **rest world rotation is identity**, so a tool node added as a child of the
  `prop` bone with an identity transform is held correctly. Tools are modelled with the grip at the origin and the shaft along +Y.
  Clips re-aim the prop where needed: `float` keeps the umbrella upright, `dig` points the shovel down and forward,
  and `bash` swings the mallet forward.
* `hat` is on top of the hair (y ≈ 0.93) with an identity rest rotation. Parent hats to it.
* `eye_L/R` and `mouth` are scaled by the clips (blinks, squints, yawns). Local Z = up.
* Squash & stretch is baked as scale on `root` (pivot at the feet). The head counter-scales so it keeps ~60% of its shape.
* Skin: procedural part-aware weights (distance to bone segments per sewn part, smoothed), max 4 influences.
  This deforms more cleanly than bone-heat for plush parts.

**Animations** (30 fps, in place: no XZ root motion, only vertical bob; loops are seamless, first key == last key):

| clip | len | loop | notes |
| --- | --- | --- | --- |
| `walk` | 1.0 s | ✓ | one full stride cycle (two steps) per second, waddle rock, bounce, arm swing |
| `idle` | 2.0 s | ✓ | breathing, sway, blink |
| `idle_look` | 3.0 s | ✓ | looks left, then right, blinks |
| `idle_yawn` | 2.5 s | once | big stretch, eyes shut, mouth stretches, head shake |
| `fall` | 0.67 s | ✓ | arms flailing, legs kicking, eyes wide, hair streaming |
| `float` | 2.0 s | ✓ | right arm up holding the umbrella (via `prop`), legs dangle, pendulum sway |
| `land` | 0.6 s | once | squash and recover |
| `dig` | 1.0 s | ✓ | two-handed scooping, crouched |
| `bash` | 0.8 s | ✓ | alternating punches with a body twist |
| `build` | 1.33 s | ✓ | reach to the side, lay a plank in front, pat it, straighten |
| `block` | 2.0 s | ✓ | arms out wide, stern squint, right foot tapping |
| `climb` | 1.0 s | ✓ | alternating reach and pull |
| `cheer` | 1.33 s | once | anticipation, jump (~0.2 up), arms up, happy squint, land |
| `wave` | 1.5 s | once | right-hand wave |
| `shrug` | 1.2 s | once | shoulders and palms up, head tilt |
| `poof` | 0.67 s | once | squish, stretch, shrink to ~0 (hide the mesh afterwards) |

The tuft has spring-simulated follow-through baked into every clip.
Walk speed: at `timeScale = 1`, one cycle covers two footfalls of roughly 0.1 units each. Match `timeScale` to the move speed.

## Lemming design variants (lemming_v1/v2/v3.glb)

Three refinements, less clumsy and less like a cartoon. Every variant keeps the **exact lemming.glb contract**:
same 23 bones and hierarchy, the same 16 clip names and durations (30 fps, in place), the same material names
(`felt_blue`, `felt_peach`, `felt_green`, `eye_black`, `eye_shine`, `thread`), `COLOR_0` (tint + seam mask) on
the body only, origin at the feet, +Z forward, height ~1.0. Swap the URL in `LemmingParade.load(...)` to try one.
`lemming.glb` (v0) is still built by the original code path and is not touched by the variants.

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/lemming.py -- --variant v1 [--previews --sheet --strip=walk --model-preview]
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/compare_variants.py
COMPARE=1 tools/blender/build_all.sh      # everything + previews/variants_compare.png, variants_walk_strip.png
```

| variant | look | tris | size | walk |
| --- | --- | --- | --- | --- |
| `lemming_v1.glb` **Refined plush** | same character, tightened: head ~38% of height, longer torso and legs, arms to mid-thigh; smaller glossy button eyes (one catch-light) set wider; torso, arms and legs are one blended felt surface (sewn-looking shoulders and neck, no stacked shells); hair = rounded felt clumps from a crown whorl + a small 3-lobe tuft | 8.3k | 477 KB | calm, upright, planted heel-toe steps; bob ~0.5 cm (~40% of v0), ~1.5° roll, gentle 13° arm swing, level gaze |
| `lemming_v2.glb` **Woodland spirit** | slimmer bean body with short legs, dusty blue / moss green / soft peach; smooth felt cap with a soft scalloped hem and a sprout-like tuft curling forward; small black oval dot eyes (matte, no visible catch-light), tiny stitched mouth, rosy cheeks | 6.6k | 427 KB | light-footed toe-first pitter-patter, forward lean, soft arms, delayed head bob |
| `lemming_v3.glb` **Classic crafted** | taller, narrower: blue robe widening to a hem (the hem follows the thighs), thin arms, small feet on short legs; small peach face with a nose bump and small dark eyes; big green crest swept back over the crown with a flick behind | 8.4k | 479 KB | brisk upright heel-toe walk, 24° arm swing, counter-twisting chest |

Notes
* **Walk = IK, planted feet** (`lemming_anims.walk_ik`): the stance foot slides back at exactly the travel speed, so
  the character covers `D` units per cycle with no foot skating: **v1 D=0.42, v2 D=0.28, v3 D=0.40** (v0 ≈ 0.2).
  `fit_walk()` deepens the crouch (then shortens the stride) until every contact is reachable; it logs `WALKFIT`.
  In the game `timeScale = v / STRIDE * 0.5`, i.e. one cycle covers `2 * STRIDE`; the current `STRIDE = 0.55`
  (1.1 units per cycle) makes every lemming's feet skate. Feet stay planted with **STRIDE = D / 2**:
  v1 0.21, v2 0.14, v3 0.20. At the current ~1 unit/s that is a brisk 2.4-2.5 steps per foot per second
  (v2 ~3.6); a calmer, more "purposeful" read comes from ~0.6 units/s walking speed.
* All other clips are the v0 clips with squash & stretch scaled down (`squash` 0.45-0.55 per variant).
* V2 keeps `eye_shine` in the file (same material set) but only on a tiny buried sphere behind each eye.
* Hair is built from swept "locks" (`lock_mesh`): `(azimuth, polar, lift)` paths over the head, or
  `("s", u, s, lift)` sagittal bands that stay parallel over the crown (the v3 crest). Blunt fingertip ends, then
  voxel-unioned with a thin scalp cap. Arms/legs use stiff metaball fields (`kfac(stiffness)`) so they don't web
  into the torso; skin weights come from the per-group field share (`group_fractions`).

## lemming_v4.glb: V4 "Crafted plush" (V1, fluffier, more detailed, expressive)

```bash
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/lemming_v4.py -- [--previews --sheet --strip=walk --faces --model-preview --look=cx,cy,cz,tx,ty,tz,lens]
#   (lemming.py -- --variant v4 delegates to it; build_all.sh builds it by default)
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/compare_v4.py   # previews/v4_sheet.png
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/lemming_v4.py -- --v4a   # first V4 look -> tools/blender/build/lemming_v4a.glb
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/compare_v4b.py  # previews/v4b_readability.png
```
(`--out=path.glb` overrides the output file of either look.)

V1's proportions, joints and palette with:
* **Fluff:** hair as 4 shingled rows of short felt tufts (50 locks, flat "soft" tips that flick out at the hem),
  morphologically closed (grow, re-voxelise, shrink) so there are no dark pockets under the tips; a curled cowlick
  on the `tuft` bone; low-frequency stuffing lumps on every felt part; plumper mitten hands (with a thumb) and feet.
* **Craft:** the suit pillows between stitch grooves (centre front/back, sides, shoulders, collar edge, cuffs);
  rolled cuffs at wrists and ankles and a two-lobe collar (both unioned into the body); ~73 tone-on-tone
  running-stitch dashes (part of the body mesh, `felt_blue`); felt blush patches (`felt_peach`, `COLOR_0` pink
  gradient); embroidered brows, a satin-stitch 3-strand eye highlight (`eye_shine`, matte) and satin button eyes.
  Seams also darken `COLOR_0.rgb` slightly, so they read without a seam-aware shader.
* **Face:** one rigid mesh **`face`** (child node of the `head` bone; materials `eye_black`, `eye_shine`, `thread`)
  replaces `eye_L`/`eye_R`/`mouth` (those bones remain, with nothing attached). **10 morph targets**
  (`mesh.extras.targetNames`, in this order): `eye_blink eye_happy eye_wide brow_worried brow_determined brow_raised
  mouth_smile mouth_oh mouth_line mouth_frown`. The keys are built parametrically on the head surface, so they
  combine sensibly (e.g. `mouth_smile` + `mouth_oh` = open grin, a partial `eye_blink` = focused squint).
* **Morph animation:** every clip keys the face; each glTF animation has a `weights` channel on the `face`
  node next to the bone channels (Blender: the KEY slot of the clip's action, pushed to an NLA track on the
  shape keys, which is how the exporter's ACTIONS mode picks them up). three.js `AnimationMixer` plays them with
  the clip. Rest weights are all 0. Expressions: walk content + an occasional blink, fall wide/"oh!", float
  relieved smile, dig/bash/build determined, block stern, climb effort, cheer happy squint + grin, shrug raised
  brows + small frown, land surprised, poof scared, idle blinks/glances, wave friendly smile.
* **Acting:** a gentler walk (bob 4 mm, softer heel/toe, arm follow-through, a contented head sway, a glance with
  raised brows). **`walk` is 4 identical stride cycles (4.0 s)**, so the blink only happens every 4th stride.
  One stride cycle is still 1 s, so the game's `timeScale = v / STRIDE * 0.5` is unchanged.
  Head acting was added to float, fall, shrug, climb, block, wave, dig and build.
* **Stride:** planted-foot travel D = 0.42 per cycle, so **STRIDE = 0.21** (same as V1). `compare_v4.py` measures it
  from the exported GLB (`GAIT ... planted-foot travel`).
* **Readable at play distance (current default).** At play zoom the lemming is ~80-140 px tall, where the
  first V4's face only read in close-ups. Without making it cartoonier:
  * features: button eyes ~20% larger (rx 0.0325, rz 0.0355), a touch lower (z 0.7405) and wider apart (x 0.0915),
    and a little more satin (`eye_black` roughness 0.42); brows thicker (0.0036 at the ends, 0.0132 in the middle)
    and longer (0.043); a darker thread (`#3b1a12`) for brows and mouth; a thicker mouth (0.0076); stronger blush.
  * shape keys pushed for distance: `eye_happy` a real ^ crescent, `eye_wide` 1.25x, `brow_determined`
    steeper, `brow_worried`/`brow_raised` higher, `mouth_oh` larger, `mouth_frown` more curved,
    `mouth_smile` wider, `eye_blink` a thicker lid stroke. All numbers are in `V4["face"]` (`eye_morph`,
    `brow_morph`, `mouth_morph`).
  * per-clip weights (`readable_face`): scared clips (fall, poof) get inner-up worried brows and a bigger "oh";
    work clips (dig, bash, build, block, climb) steeper brows and a narrowed squint; shrug full raised brows and
    a clear frown; cheer a wider open grin.
  * posture (`readable_body`): dig/bash/build a hunched lean (spine +4, chest +8 deg) with the chin brought up so
    the face stays level (from the game's 35 deg camera a face tipped down is just hair); shrug +8 deg head tilt
    with forearms turned out and palms up; cheer arms wider and the face tipped up; fall arm flailing kept out to
    the sides, face up; block chest out. `walk` is unchanged apart from a slightly warmer smile (stride identical).
  * `--v4a` rebuilds the first V4 byte-for-byte (`V4A` in the script, `readable=False`).
  * Check sheet: `compare_v4b.py` renders six expressions old vs new at 1:1 in-game size (~110 px tall,
    camera 35 deg down, fov 32, cropped from a 1080p frame), a 2x zoom and close-ups. At that size the face
    reads through the eye shapes (dots / ^ ^ / slits / big buttons / closed lines) plus the body pose;
    brows and mouth are 1-3 px and only support it.
* **Budget:** 5.9k tris (body 5.3k incl. hair 1.9k, face 0.54k), 574 KB. The head faces buried under the hair are
  culled, and decimation keeps the face region ~2.5x denser. No fuzz shell: the silhouette comes from geometry,
  and sheen/rim/fibre noise comes from the game's felt shader.

## Props

| file | nodes / meshes | tris | size / notes |
| --- | --- | --- | --- |
| `umbrella.glb` | `umbrella` | 2.1k | canopy Ø 0.76, grip at the origin, shaft +Y, top at y 0.68, J-hook below. Red/cream felt panels |
| `tools.glb` | `shovel`, `mallet` | 0.8k / 0.6k | grip at the origin, working end +Y (shovel 0.36 long, blade faces +Z; mallet 0.27, head axis along Z) |
| `tree.glb` | `trunk`, `canopy`, `leaves` | 2.6k / 3.4k / 0.85k | ~6.9 tall, canopy ~5.3 wide. Roots dip ~0.5 below y=0 (sink them into terrain). `leaves` = alpha-card clusters, material `leaves` (alphaMode MASK, double-sided, embedded copy of `tex/leaf.png`) |
| `rocks.glb` | `rock_a` … `rock_d` | 700 / 520 / 360 / 640 | a: 1.4×1.05 boulder, b: 0.8, c: 0.5 pebble, d: 1.7×0.47 slab; flat-ish bottoms at y=0 |
| `mushrooms.glb` | `mush_a` (red toadstool), `mush_b` (tall cream, red dots), `mush_c` (wide squat red) | 1.1–1.5k | 0.26–0.45 tall |
| `flowers.glb` | `flower_a` daisy, `flower_b` buttercup, `flower_c` bluebells | 0.8–1.3k | 0.2–0.24 tall, for instancing |
| `butterfly.glb` | `butterfly` → `body`, `wing_l`, `wing_r` | 1.6k | span ~0.2, faces +Z. The wing nodes pivot at the wing roots: flap by rotating each wing about its local **Z** (opposite signs) |
| `bridge.glb` | `bridge`, `plank` | 7.0k / 76 | bridge 4.1 (X) × 1.35 (Z). Walkable deck top `y = 0.32·(1-(x/2)²)` for \|x\| ≤ 2. `plank`: 0.5 × 0.11 × 0.36, bowed, origin at the bottom centre |

Total: ~1.3 MB for all GLBs plus the texture.

## Look-dev notes

Preview renders use a felt-ish preview shader: sheen, fibre noise and seam grooves driven by `COLOR_0.a`.
They show the intended look for the game's felt shader, which should add sheen/fuzz and stitch dashes where the seam mask is above ~0.5.

## Gate E art (outfits, mechanics, worlds)

Review sheets: `docs/gateE/art/*.jpg`. Scripts print `TRIS` and `HUB` lines; hubs are top-level empties
(`kits.ts` keeps their position). Glowing parts carry an emissive colour and `COLOR_0 = 1`.

| file | new parts | notes |
| --- | --- | --- |
| `outfits.py` → `outfits.glb` | `cloud_scarf` (slot_neck), `cloud_goggles` (hat), `crystal_helmet` + `crystal_helmet_lens` (hat), `mushroom_hood` (hat), `mushroom_lantern` + `mushroom_lantern_glass` (slot_back) | Rebuilds V5 in-session and fits each piece to it. Origin = the bone head, geometry in the Driftling's rest space. Parent to the bone with the node's `extras.attach_quaternion` (hat: identity; slot_neck `(0, .7071, .7071, 0)`; slot_back `(.7071, 0, 0, .7071)`). `extras.light` = glow centre. Materials `outfit_felt` (white; colour in COLOR_0), `outfit_brass`, `outfit_glass`, emissive `outfit_lamp_glow`, `outfit_lantern_glow`. All ≤ 615 tris. |
| `props_crystal_e.py` (via `props_crystal.py`) | `prism_pedestal` + `prism_hub`, `prism`, `crystal_door` + `crystal_door_leaf`, `light_source` + `beam_hub`, `light_receiver` + `light_receiver_glow` + `receiver_hub`, `rune_stone` + `rune_glyph`, `stalactite_a/b/c`, `floating_shard_a/b`, `cave_shell` | Emissive: `prism_glow`, `door_crystal`, `source_glow`, `receiver_glow`, `rune_glyph`. Stalactites pivot at their root and hang to -y; shards and the shell pivot at the centre. |
| `props_cloud_e.py` (via `props_cloud.py`) | `updraft_vent` + `vent_hub`, `kite_post` | Rune swirls use the kit's emissive `rune`. |
| `props_items.py` | `kite`, `kite_back` | `kite`: grip at the origin like the other hand items. `kite_back`: origin at V5's slot_back head (outfit convention). |
| `props_mushroom_e.py` (via `props_mushroom.py`) | `mushroom_house_a/b/c` + `*_window`, `lantern_string_frame` + `lantern_string_bulbs`, `lantern_string_a_hub` / `_b_hub`, `glow_fence` | Window parts share the house's pivot (emissive `window_glow`, lantern paper `glow`). `lantern_string` itself is unchanged. |
| `props_mushroom_f.py` (via `props_mushroom.py`) | `toadstool_indigo`, `toadstool_amber`, `toadstool_trio`, `parasol_mushroom`, `shelf_trunk`, `puffballs`, `coral_fungi`, `fairy_ring`, `mossy_log`, `moss_curtain`, `glow_flowers`, `glow_vines`, `cap_cluster`, `frog` + `frog_sac`, `snail`, `moth_body` + `moth_wing` | Drawn with three shared materials: `vfelt` (felt), `vsoft` (felt with a soft glow), `vglow` (glow), all coloured by COLOR_0, so a whole island of them is three batches. Temporary per-colour materials (`tm()`) are baked into COLOR_0 by `finish_t()`. |
| `props_mushroom_g.py` (via `props_mushroom.py`) | `hollow_tree`, `treehouse`, `market_stall`, `tea_table`, `well`, `little_bridge`, `lantern_garland`, `firefly_jar`, `wind_bells`, `lily_pond` + `lily_pond_pad_hub` | The same three materials. Lanterns, chimes and moss strands carry sway weights. |
