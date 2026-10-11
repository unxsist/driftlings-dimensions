#!/usr/bin/env bash
# Footage for the website, from the Godot game: every frame at a fixed 30 fps, the camera drifting.
cd godot
C=~/.cache/site2/clips
clip() { n=$1 size=$2; shift 2; rm -rf $C/$n; SHOT_SIZE=$size timeout 7000 godot-shot --fixed-fps 30 -- --path . -- --warm 0 --quality ultra --clean --hints off --clip $C/$n "$@" > $C/$n.log 2>&1; echo "$n $? $(ls $C/$n 2>/dev/null | wc -l)"; }
mkdir -p $C
clip hero 1920x1080 --title --sway 5 --frames 40 --clip-frames 480
clip meadow 1600x900 --level lantern-terraces --solve --speed 4 --at 14 --orbit 0.035 --clip-frames 240
clip caverns 1600x900 --level prism-hall --solve --speed 4 --at 13 --orbit 0.035 --clip-frames 240
clip cloud 1600x900 --level kite-hill --solve --speed 4 --at 10 --orbit 0.035 --clip-frames 240
clip mushroom 1600x900 --level glowcap-village --solve --speed 4 --at 38 --orbit 0.035 --clip-frames 240
clip cove 1600x900 --level cove-low-tide --solve --speed 4 --at 33 --orbit 0.035 --clip-frames 240
clip galaxy 1600x900 --galaxy --unlock-all --frames 60 --clip-frames 240
