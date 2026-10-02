# UI pass: gaps against the mockups

The targets are `docs/art/ref/ui-hud-lantern-felt.png`, `ui-main-menu-lantern-felt.png` and
`ui-settings-lantern-felt.png`. Captures come from `node scripts/ui-capture.mjs <round>`, which
shoots every screen at desktop (1440×900), tablet landscape (1180×820) and tablet portrait
(820×1180) into `docs/ui-pass/<round>/`, writes side-by-side sheets (`vs-*.jpg`) and contact sheets,
and checks the rigging on every shot (`rig-check.txt`: any rope whose top isn't on its anchor).

Rounds: `round-0` (before), `round-1` (the rebuilt kit and screens), `round-2` (warmer wood, real
rope wraps, bigger discs, markers), `round-3` (polish); before/after sheets in `final/`.

Status marks: **fixed (round N)**, **open**, **won't fix** (with the reason).

## Structure and hanging (every screen)

| # | Gap (round 0) | Fix | Status |
|---|---|---|---|
| H1 | Ropes and lanterns ended in mid-air: the lantern under the right-hand board, a lantern on a 10 px stub, the clock tag's rope starting inside the sign, card lanterns beside the board, settings lanterns from nothing, menu ropes starting under the logo. | `ui/hang.ts`: anchors (`data-anchor`) and hangers (`data-hang`). Ropes are only drawn from a hanger's eyelet up to an anchor it names. Lanterns hang from the beam, a branch or a frame log only. The capture checks every rope on every screen at every size. | fixed (round 1); `rig-check.txt` is clean in rounds 1–3 |
| H2 | Fixed 60 px ropes broke as soon as a sign grew or the UI scale changed. | Rope lengths measured from the layout (ResizeObserver, fonts ready, new hangers, entry animations ending); `data-drop` places a hanger a set distance under its anchor. Works under the UI-scale `zoom`. | fixed (round 1) |
| H3 | No sway except lanterns. | A pendulum sway about the anchor (0.25–2°, slower on longer ropes), ropes swaying with their board. Off with reduced motion. | fixed (round 1) |
| H4 | Cards (results, intro, pause, credits) weren't hung from anything. | In play they hang from the HUD's beam (the beam and lanterns come forward over the dimmed level); on the menu the credits board hangs from a branch of its own. | fixed (round 1) |

## HUD

| # | Gap | Fix | Status |
|---|---|---|---|
| D1 | A plank of 8 small buttons top right. | 4 chunky felt discs (settings, map, pause, home) on a short log hung from the beam; speed, rewind, restart and nuke in a 2×2 at the shelf's right end. | fixed (round 1), discs enlarged to 84 px (round 2) |
| D2 | A thin pale stick for a beam. | A rendered bark-and-moss honey log, 62 px, 3-slice. | fixed (round 1), warmer wood and finer moss (round 2) |
| D3 | Old pale V4 heads in the counter. | Heads rendered from V5 itself (`tools/blender/ui_driftling.py`): home, ghost (a tan felt silhouette), lost (eyes shut). | fixed (round 1), ghost toned to read on the wood (round 2) |
| D4 | A wide sign with a dangling clock tag. | Compact sign: world kicker, name, the clock as a wooden tag set into the corner, heads (10 a row), one count line, flowers at its foot and a sprig on its corner. | fixed (round 1) |
| D5 | Flat SVG appliqué icons. | Every skill rendered as a small 3D object (signpost, plank bridge, pickaxe, shovel, umbrella, bomb, rope coil, wisp, lantern, prism, kite), buttons as sewn felt appliqué. Chunky discs with a cushioned, stitched rim. | fixed (round 1) |
| D6 | Thin cracked number tags. | Rendered honey-wood tags over the disc's bottom edge. | fixed (round 1) |
| D7 | No gold ring on the selected skill. | A rendered gold felt ring, glow and sparkles. | fixed (round 1) |
| D8 | A stripy shelf; the release rate as a separate felt bar. | Thicker honey shelf with flowers and a sprig at its ends; the release rate as a felt dial between − and +; discs sized from the screen width and skill count (up to 116 px). | fixed (round 1–2) |
| D9 | White key blobs on every disc. | Small wooden key pips, hidden on touch screens. | fixed (round 3) |
| D10 | Unreadable hint and status strips. | Felt pills with ink text; the status pill turns sage (will work) or rose (can't). | fixed (round 1) |
| D11 | Old markers. | Same discs and icons, smaller; the capture now gives a Driftling a rope, an umbrella and a lit fuse to show them. | fixed (round 2) |
| D12 | Lanterns floating. | Three lanterns, all hung from the beam. | fixed (round 1) |

## Main menu

| # | Gap | Fix | Status |
|---|---|---|---|
| M1 | The logo floated on its own. | The logo on a rendered cream felt banner (stitched, brass eyelets) hung from a leafy birch branch; a V5 plush sits on the branch; a lantern hangs from its end; flowers and a sprig on the banner. | fixed (round 1), plush seated (round 3) |
| M2 | Pills on two ropes starting under the logo. | Each tag hangs from the one above through eyelets (the first from the banner's lower eyelets): a rope chain. The column scales to fit short screens. | fixed (round 1) |
| M3 | No Create or Community. | Both added as "soon" tags; `setMenuItem(id, { soon: false, go })` in `menu.ts` enables them. | fixed (round 1) |
| M4 | Small SVG icons. | Rendered icons (play, V5 head, planet, hammer, three heads, gear, book). | fixed (round 1) |
| M5 | Foreground lanterns from the screen edge. | They hang from a blurred branch in the foreground. | fixed (round 1) |
| M6 | A broken-looking disabled "Continue". | Solid felt, dimmed label and icon. | fixed (round 1) |
| M7 | The mockup's scene: a lantern tree, cottages, a campfire under the menu. | That's the 3D title island, not the UI kit. | won't fix here (world art, outside this pass) |

## Settings

| # | Gap | Fix | Status |
|---|---|---|---|
| S1 | Thin tabs. | Rendered felt folder tabs; the active one moss green, glowing, a flower on it and a V5 plush peeking over it from behind. | fixed (round 1) |
| S2 | Thin stick frame. | A rendered frame of thick lashed logs with moss and corner flowers; lanterns hang from the top log's ends. | fixed (round 1), warmer (round 2) |
| S3 | One centred column, empty felt. | Two columns on every tab with sewn header plaques: Audio = volumes + toggle | an embroidered note; Gameplay = toggles | play keys; Accessibility = comfort | a live preview of the skill colours; Controls = camera | keys; Graphics = quality + world | look + colour. One column under 900 px. | fixed (round 1) |
| S4 | Pale sliders, an odd knob. | Felt channel, a stitched coloured ribbon, a rendered wooden knob with a burned leaf, the value at the end. | fixed (round 1) |
| S5 | Small toggles. | 100×44 felt toggles, On moss / Off rose, the leaf knob; titles with sublines. | fixed (round 1) |
| S6 | Flat keycaps. | Rendered chunky honey keycaps (9-slice, ≥ 44 px). | fixed (round 1) |
| S7 | Back and Apply didn't hang. | Back (a wooden sign), Apply (a moss felt sign), "Defaults" and "Hold to peek" all hang from the frame's bottom log. | fixed (round 1) |
| S8 | No decoration. | Flowers at the lower left; a plush V5 sitting on a stack of books at the right (hidden under 1340 px wide). | fixed (round 1) |
| S9 | Inline section titles. | Felt plaques with an icon and a leaf sprig. | fixed (round 1) |
| S10 | The mockup's Audio tab has "Ambience", "Spatial audio", "Menu sounds" and audio keybindings. | Those settings don't exist in the game; inventing them would be fake controls. The right column holds an honest note instead. | won't fix (no such settings) |
| S11 | Tablet portrait: the tab row pushed the frame off screen. | The frame's grid column can shrink; inactive tabs show icons only under 900 px. | fixed (round 2) |

## Cards, loading, galaxy

| # | Gap | Fix | Status |
|---|---|---|---|
| C1 | Results: floating lanterns, flat buttons. | Hung from the beam, title sign, felt buttons with rendered icons, Next glows. | fixed (round 1) |
| C2 | Intro: no slot for the live demo. | An empty `.demo-slot` (felt-framed 16:9, hidden while empty) above "New here"; `introCard({ …, onSlot })` hands it over. | fixed (round 1) |
| C3 | The hint pill showed through the pause card. | Guidance above the shelf hides while a card is up. | fixed (round 1) |
| C4 | Loading screen: logo + CSS bar. | The branch, the banner and a felt progress ribbon on ropes: one fixed composition (`public/ui/loading.css`) scaled as a whole, so the ropes are always tied, before any script runs. | fixed (round 1) |
| C5 | Galaxy: thin beam, plank rail. | The HUD's pieces: beam, sign, three discs on a perch, lanterns. | fixed (round 1) |
| C6 | Tablet: clock over the results card, shelf at the edges. | Clock now inside the sign; disc size from width and skill count. | fixed (round 1) |

## Type, colour, scale

| # | Gap | Fix | Status |
|---|---|---|---|
| T1 | Handwriting font and 12 px text in places. | Fredoka is the kit's default (`.lf`); labels ≥ 15 px, sublines ≥ 13 px. | fixed (round 1) |
| T2 | Orange, stripy wood. | Pale-to-warm honey with calm grain; boards that carry text a touch warmer. | fixed (round 2) |
| T3 | 40 px touch targets. | Release ± 46 px, play controls 50 px, everything else larger. | fixed (round 1) |

## Still open

| # | Gap | Why it's open |
|---|---|---|
| O1 | The mockups' wood has painterly highlights and the felt a soft glow from the scene's sunset light; ours is lit neutrally in Blender, so it reads a little flatter and paler next to them. | A per-screen lighting match would mean re-rendering the kit per background; the kit has to sit on every world and time of day. |
| O2 | The mockup HUD's beam is a single smooth log; ours has bark patches and moss (asked for in the plan). | A deliberate choice: kept, subtle. |
