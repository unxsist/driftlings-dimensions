#!/usr/bin/env bash
# Rebuild every Driftlings v2 GLB asset headlessly.
#
#   tools/blender/build_all.sh              # export all GLBs
#   PREVIEWS=1 tools/blender/build_all.sh   # also render preview stills into tools/blender/previews/
#   MESHOPT=1 tools/blender/build_all.sh    # lemming.glb with EXT_meshopt_compression (needs MeshoptDecoder)
#   VARIANTS="v1 v3" tools/blender/build_all.sh   # which lemming_vN.glb design variants to build (default: v1 v2 v3 v4; "" = none)
#                                                  # (v4 = lemming_v4.py: face morph targets, stitches, collar, cuffs)
#   COMPARE=1 tools/blender/build_all.sh    # also render previews/variants_compare.png + variants_walk_strip.png
#                                           # and previews/v4_sheet.png (V1 vs V4 + V4 expressions)
#                                           # and previews/v4b_readability.png (V4 as first shipped vs the readable V4;
#                                           # builds the old look to tools/blender/build/lemming_v4a.glb via --v4a)
#   BLENDER=/path/to/Blender tools/blender/build_all.sh
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"

if [[ ! -x "$BLENDER" ]]; then
  BLENDER="$(command -v blender || true)"
fi
if [[ -z "$BLENDER" ]]; then
  echo "Blender not found; set BLENDER=/path/to/blender" >&2
  exit 1
fi

run() {
  local script="$1"
  shift
  echo "==> $script $*"
  local log
  log="$(mktemp)"
  if ! "$BLENDER" -b --factory-startup -P "$HERE/$script" -- "$@" >"$log" 2>&1; then
    cat "$log" >&2
    exit 1
  fi
  if grep -q "Traceback" "$log"; then
    cat "$log" >&2
    exit 1
  fi
  grep -E "^(TRIS|ANIM|EXPORTED|SHEET|WALKFIT|GAIT|MORPHS|BUILD)" "$log" || true
  rm -f "$log"
}

lem_args=()
prop_args=()
if [[ "${PREVIEWS:-0}" == "1" ]]; then
  lem_args+=(--previews --sheet --closeups --strip=walk,cheer)
  prop_args+=(--previews)
fi
if [[ "${MESHOPT:-0}" == "1" ]]; then
  lem_args+=(--meshopt)
fi

run lemming.py ${lem_args[@]+"${lem_args[@]}"}
# design variants: same bones / clips / materials as lemming.glb, written to lemming_vN.glb
var_args=()
if [[ "${PREVIEWS:-0}" == "1" ]]; then
  var_args+=(--previews --sheet --strip=walk)
fi
for v in ${VARIANTS-v1 v2 v3 v4}; do
  run lemming.py --variant "$v" ${var_args[@]+"${var_args[@]}"}
done
# V5, the Driftling the game uses (driftling.glb): the logo's design on V4's rig and clips
run driftling_v5.py ${var_args[@]+"${var_args[@]}"}
# Gate E world outfits, modelled on a V5 rebuilt in the same session (outfits.glb)
run outfits.py ${prop_args[@]+"${prop_args[@]}"}
for s in props_tree.py props_rocks.py props_mushrooms.py props_flowers.py props_bridge.py props_home.py props_portal.py props_galaxy.py props_meadow.py props_clutter.py props_crystal.py props_cloud.py props_mushroom.py props_items.py props_farisles.py; do
  run "$s" ${prop_args[@]+"${prop_args[@]}"}
done

if [[ "${COMPARE:-0}" == "1" ]]; then
  run compare_variants.py
  if [[ -f "$REPO/apps/game/public/assets/lemming_v4.glb" ]]; then
    run compare_v4.py
    run lemming_v4.py --v4a
    run compare_v4b.py
  fi
fi

echo "==> verifying GLBs"
node "$HERE/inspect_glb.mjs" "$REPO"/apps/game/public/assets/*.glb
du -ch "$REPO"/apps/game/public/assets/*.glb "$REPO"/apps/game/public/assets/tex/* | tail -1

# Last: quantize and Meshopt-compress what was exported (after the check above, which reads raw
# GLBs). Blender can't import the compressed files, so scripts that import a GLB must run before this.
echo "==> compressing GLBs"
(cd "$REPO" && node tools/optimize-models.mjs)
