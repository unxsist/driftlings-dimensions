#!/usr/bin/env bash
# The footage as seamless loops for the website: the clip's last 2 s fade into its first, so the
# end runs into the start. VP9 WebM (most browsers) and H.264 MP4 (Safari), plus a poster frame.
#   encode.sh <clip dir> <out base> <width>
set -euo pipefail
in=$1 out=$2 width=$3 lead=${4:-0}
n=$(( $(ls $in | wc -l) - lead )); fps=30; fade=${FADE:-2}
skip=$((fade * fps)); len=$(( (n - skip) / fps ))
off=$((len - fade))
filter="[0]trim=start_frame=$skip,setpts=PTS-STARTPTS[m];[0]trim=end_frame=$skip,setpts=PTS-STARTPTS[h];[m][h]xfade=transition=fade:duration=$fade:offset=$off,scale=$width:-2:flags=lanczos,format=yuv420p[v]"
ffmpeg -loglevel error -y -framerate $fps -start_number $lead -i $in/f%04d.png -filter_complex "$filter" -map "[v]" -c:v libvpx-vp9 -b:v 0 -crf ${CRF_WEBM:-42} -row-mt 1 -deadline good -cpu-used 2 -an $out.webm
ffmpeg -loglevel error -y -framerate $fps -start_number $lead -i $in/f%04d.png -filter_complex "$filter" -map "[v]" -c:v libx264 -crf ${CRF_MP4:-29} -preset slow -profile:v high -movflags +faststart -an $out.mp4
ffmpeg -loglevel error -y -i $out.mp4 -frames:v 1 -q:v 3 $out.jpg
ls -la $out.webm $out.mp4 $out.jpg
