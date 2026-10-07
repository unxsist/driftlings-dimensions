#!/usr/bin/env bash
# The port's look, checked against baselines (docs/engine-port/golden/): a fixed set of captures,
# each on a fixed clock (Godot's --fixed-fps, effects seeded), compared with its baseline by SSIM
# and by the mean colour difference in Lab. A capture that strays fails the check.
#   scripts/port/golden.sh            check against the baselines
#   GOLDEN_RECORD=1 scripts/port/golden.sh [name …]   record them again (on purpose, say why in
#                                     the commit; never to turn a red check green unseen)
set -uo pipefail
cd "$(dirname "$0")/../.."
BASE=docs/engine-port/golden
OUT=build/golden
mkdir -p "$BASE" "$OUT"
# SSIM at least this, mean Lab difference (0…100 scale) at most this.
MIN_SSIM=0.97
MAX_DE=1.5

# name | level | capture options
SHOTS=(
  "first-steps|first-steps|--frame 0"
  "first-steps-play|first-steps|--solve --frames 5 --at 14"
  "mind-the-gap-bridge|mind-the-gap|--solve --frames 5 --at 9 --focus 19,24 --zoom 0.8 --yaw 0.5"
  "up-and-over-floater|up-and-over|--solve --frames 5 --at 9 --focus 13,24 --zoom 1 --yaw 5.0"
  "crumbling-crossing|crumbling-crossing|--focus 30,16 --zoom 0.75 --yaw 2.6 --pitch 0.25"
  "garden-gate-brook|garden-gate|--focus 32,15 --zoom 0.55 --yaw 3.3 --pitch 0.1"
  "wisp-lights|wisp-lights|"
  "knock-and-dig|knock-and-dig|--solve --frames 5 --at 30"
)

want=("$@")
fail=0
for row in "${SHOTS[@]}"; do
  IFS='|' read -r name level opts <<<"$row"
  if [ ${#want[@]} -gt 0 ] && [[ ! " ${want[*]} " =~ " $name " ]]; then continue; fi
  shot="$PWD/$OUT/$name.png"
  # shellcheck disable=SC2086
  SHOT_SIZE=960x600 timeout 900 godot-shot --path godot --fixed-fps 10 -- --level "$level" --warm 0 --quality high --hints subtle $opts --shot "$shot" >"$OUT/$name.log" 2>&1
  if [ ! -f "$shot" ]; then
    echo "FAIL $name: no capture (see $OUT/$name.log)"
    fail=1
    continue
  fi
  if [ -n "${GOLDEN_RECORD:-}" ] || [ ! -f "$BASE/$name.png" ]; then
    cp "$shot" "$BASE/$name.png"
    echo "recorded $name"
    continue
  fi
  # (ImageMagick 7 reports SSIM as a distance, normalised in brackets: 0 for the same picture.)
  ssim=$(magick compare -metric SSIM "$BASE/$name.png" "$shot" null: 2>&1 | awk '{gsub(/[()]/, "", $2); printf "%.4f", 1 - $2}')
  de=$(magick "$BASE/$name.png" "$shot" -colorspace Lab -compose difference -composite -separate -evaluate-sequence mean -format "%[fx:mean*100]" info:)
  if awk -v s="$ssim" -v d="$de" -v ms="$MIN_SSIM" -v md="$MAX_DE" 'BEGIN { exit !(s >= ms && d <= md) }'; then
    echo "ok   $name (SSIM $ssim, ΔE $de)"
  else
    echo "FAIL $name (SSIM $ssim, ΔE $de): compare $BASE/$name.png with $shot"
    magick "$BASE/$name.png" "$shot" -compose difference -composite -auto-level "$OUT/$name.diff.png"
    fail=1
  fi
done
exit $fail
