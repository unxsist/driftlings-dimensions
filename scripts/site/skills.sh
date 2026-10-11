#!/usr/bin/env bash
# Close-ups of each skill for the website: the camera on the Driftling doing it, 5 s at 30 fps.
cd godot
C=~/.cache/site2/clips
clip() { n=$1; shift; rm -rf $C/skill-$n; SHOT_SIZE=1280x720 timeout 7000 godot-shot --fixed-fps 30 -- --path . -- --warm 0 --quality ultra --clean --hints off --clip $C/skill-$n --clip-frames 150 --orbit 0.05 --zoom 0.78 "$@" > $C/skill-$n.log 2>&1; echo "skill-$n $? $(ls $C/skill-$n 2>/dev/null | wc -l)"; }
clip builder --level mind-the-gap --solve --speed 4 --at 8.4 --follow 0
clip climber --level up-and-over --solve --speed 4 --at 10.9 --follow 1
clip floater --level up-and-over --solve --speed 4 --at 16.0 --follow 0
clip kite --level kite-hill --solve --speed 4 --at 6.0 --follow 0
clip guide --level first-steps --solve --speed 4 --at 9.6 --follow 0
clip basher --level glimmer-mine --solve --speed 4 --at 19.2 --follow 1
clip digger --level knock-and-dig --solve --speed 4 --at 29.2 --follow 2
clip wisp --level wisp-lights --solve --speed 4 --at 10.0 --follow 0
clip raft --level cove-switch-islet --solve --speed 4 --at 7.6 --follow 0
