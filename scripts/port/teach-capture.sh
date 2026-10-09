#!/usr/bin/env bash
# The port's teaching, for review (docs/engine-port/teach/): How it works with its live demo, the
# intro card with its demo beside the words, the pause menu's row, the galaxy's offer of the first
# lesson, and the first lesson's coach step by step (Teach/Coach.cs `--coach`, `--coach-to`), at a
# desktop window, a tablet on its side and an upright one. Compare with docs/onboarding/ and
# docs/gateE/teaching/ (the web build's). One Godot at a time (godot-shot's lock).
# (About an hour on the software-rendered VM: run it in the background with a long timeout.)
#   scripts/port/teach-capture.sh [out-dir]
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=${1:-docs/engine-port/teach}
mkdir -p "$OUT"
TMP=$(mktemp -d -p "${XDG_CACHE_HOME:-$HOME/.cache}")
shot() { # size, name, args…
  local size=$1 name=$2; shift 2
  SHOT_SIZE=$size timeout 1500 godot-shot --path godot -- --warm 0 --shot "$TMP/$name.png" "$@" 2>&1 | grep -E "^\[(capture|teach)\]" | sed "s/^/  $name: /" || true
  [ -f "$TMP/$name.png" ] && magick "$TMP/$name.png" -quality 88 "$OUT/$name.jpg"
}
for size in 1440x900 1180x820 820x1180; do
  shot $size "how-$size" --level first-steps --card how --frames 120
  shot $size "intro-$size" --level first-steps --card intro --frames 120
  shot $size "prologue-look-$size" --level prologue --frames 60
  shot $size "prologue-plant-$size" --level prologue --coach-to plant --speed 4 --frames 300
done
shot 1440x900 pause --level first-steps --card pause --frames 40
shot 1440x900 offer --galaxy --offer --frames 60
shot 1440x900 prologue-portal --level prologue --coach portal --frames 60
shot 1440x900 prologue-letout --level prologue --coach-to letout --frames 120
shot 1440x900 prologue-guide --level prologue --coach-to guide --speed 4 --frames 500
shot 1440x900 prologue-done --level prologue --coach-to end --speed 4 --frames 700
shot 820x1180 prologue-look-touch --level prologue --touch --frames 60
shot 1440x900 how-still --level first-steps --card how --still --frames 120
rm -rf "$TMP"
ls -la "$OUT"
