#!/usr/bin/env bash
# The Godot slice's review set (docs/engine-port/slice/): stills of First Steps in the Godot port,
# side by side with the web build's own captures where the pose is the same, and a short video of
# a game played through the pointer. One Godot at a time; off-screen (Xvfb), Forward+ on lavapipe.
#   scripts/port/slice-capture.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=docs/engine-port/slice
mkdir -p "$OUT"
TMP=$(mktemp -d)
shot() { # name, args…
  local name=$1; shift
  timeout 900 godot-shot --path godot -- --shot "$TMP/$name.png" "$@" 2>&1 | grep -E "^\[(capture|level|play|bot)\]" | sed "s/^/  $name: /"
  magick "$TMP/$name.png" -quality 88 "$OUT/$name.jpg"
}
shot opening --frames 10
shot play --solve --speed 2 --at 14 --frames 5
shot fork --bot --speed 2 --at 16 --zoom 0.72 --yaw 0.35 --frames 5
shot results --bot --speed 4 --at 200 --frames 5
shot underside --frames 10 --zoom 0.12 --pitch -0.45 --yaw 0.4
GODOT_GL=1 shot compatibility --solve --speed 2 --at 10 --frames 5
# Side by side with the web build's opening view at the same size (docs/polish/view/after).
magick \( "$OUT/opening.jpg" -resize 960x600 \) \( docs/polish/view/after/l01-1440x900.jpg -resize 960x600 \) +append -quality 88 "$OUT/side-by-side-opening.jpg"
# A minute of play, through the pointer, at 30 fps (Godot's movie maker, frame by frame).
timeout 3600 godot-shot --path godot --write-movie "$TMP/play.avi" --fixed-fps 30 --quit-after 1500 -- --bot --speed 1 2>&1 | grep -E "^\[(level|play|bot)\]" | sed "s/^/  video: /" || true
ffmpeg -loglevel error -y -i "$TMP/play.avi" -vf "scale=1280:-2" -c:v libvpx-vp9 -b:v 2M "$OUT/play.webm"
rm -rf "$TMP"
ls -la "$OUT"
