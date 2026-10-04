# Driftlings: how well they stand out

Players said the Driftlings are sometimes hard to spot in the lively levels. Measured with
`scripts/visibility-capture.mjs`: a level from every world at the opening view (the default zoom)
on 1280×720 and 1180×820, at the same moment (tick 900, several Driftlings out), drawn still four
times: as it is, without the Driftlings, and both again without the grass, flowers and buds. Per
Driftling:

- **hidden**: the share of its silhouette (as it would be with nothing in front) that the grass,
  flowers and buds cover;
- **contrast**: luminance against what's behind it at the same pixels (Weber), averaged over what
  shows of it;
- **ΔE**: the colour difference against what's behind it (a rough Lab), the same way.

`before/` and `after/` hold the frames; `side-by-side.jpg` puts each pair together.

## Results

| Level (world) | Size | Hidden before → after | Mostly hidden (> half) | Contrast | ΔE |
|---|---|---|---|---|---|
| Brookside Stroll (Meadow) | 1280×720 | 19% → **8%** | 0 → 0 | 0.20 → 0.11 | 30 → 31 |
| Glimmer Mine (Crystal Caverns) | 1280×720 | 10% → **7%** | 0 → 0 | 1.00 → 0.80 | 35 → 35 |
| Kite Hill (Cloud Sea) | 1280×720 | 11% → **9%** | 0 → 0 | 0.34 → 0.34 | 39 → 39 |
| Moonlit Spires (Mushroom Forest) | 1280×720 | 21% → **13%** | 1 → **0** | 0.75 → 0.73 | 25 → 24 |
| Low Tide (Coral Cove) | 1280×720 | 4% → **2%** | 0 → 0 | 0.49 → 0.42 | 27 → 29 |
| Brookside Stroll | 1180×820 | 13% → **9%** | 0 → 0 | 0.17 → 0.15 | 30 → 30 |
| Glimmer Mine | 1180×820 | 8% → 8% | 0 → 0 | 1.04 → 1.16 | 35 → 35 |
| Kite Hill | 1180×820 | 13% → **10%** | 1 → **0** | 0.34 → 0.36 | 39 → 40 |
| Moonlit Spires | 1180×820 | 27% → **14%** | 1 → **0** | 0.64 → 0.74 | 26 → 24 |
| Low Tide | 1180×820 | 6% → **2%** | 0 → 0 | 0.46 → 0.43 | 27 → 28 |

(The "after" contrast here was measured with a brighter felt rim than the one shipped: on light
dirt paths a whitish rim washed the felt toward the path's own brightness, so the shipped rim keeps
the felt's own colour and is a little softer. The silhouette sizes are the boxes the camera
projects: 19–26 px tall at the opening view.)

## What changed

- **The paths are clear of tall growth where the Driftlings walk.** Grass is cut short over a
  wider strip (full height from 1.9 units off the path's middle instead of 1.55), and no flowers or
  buds grow within a unit of it (they stood right where the sway takes a Driftling, as tall as it
  is). Hidden by grass and flowers: about half what it was; no Driftling more than half hidden.
- **A soft pool of shade under each one** (`actors/contactShadows.ts`): warm brown, never black,
  on every preset (the sun's shadows go with the low one), and on the ground below one in the air,
  fainter the higher it is. One draw for the whole crowd. It sits them on the ground and puts a
  dark ring round their feet on busy grass, which the numbers above don't count (it is part of
  what's taken away with the Driftlings).
- **A stronger felt rim**: the fuzzy rim of the felt catches more light, in the felt's own colour,
  so the silhouette parts from dark moss and grass at any zoom.
- **A touch bigger when the camera is far out**: up to 20% at the overview, about 10% at the
  opening view, nothing up close.
- **The path hints help find them too**: the chevrons run along the very path the crowd is on.

## Left

- Brookside's light dirt paths are close to the felt's own brightness: the colour difference
  (ΔE 30) carries them there, not luminance.
- In the Mushroom Forest at night the Driftlings are still the hardest to find (ΔE 24): the world's
  own calming is in other hands, and a see-through silhouette for Driftlings behind things was
  left out (a second skinned draw of every Driftling costs more than the frame budget allows).
- The opening view on the laptop sizes puts the portal's end of the path under the HUD's sign and
  beam: the first Driftlings walk out unseen. Worth a look when the views are next tuned.
