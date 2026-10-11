#!/usr/bin/env bash
# Encode each world's clip (and the galaxy's) as soon as it's rendered.
P=apps/game/public/site
for n in meadow caverns cloud mushroom cove galaxy; do
  until grep -q "^$n " ~/.cache/site2/clips.out; do sleep 20; done
  if [ $n = galaxy ]; then out=$P/galaxy; w=1600; else out=$P/world-$n; w=1280; fi
  ~/.cache/site2/encode.sh ~/.cache/site2/clips/$n $out $w 0 && echo "encoded $n"
done
