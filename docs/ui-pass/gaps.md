# UI pass: gaps against the mockups

The targets are `docs/art/ref/ui-hud-lantern-felt.png`, `ui-main-menu-lantern-felt.png` and
`ui-settings-lantern-felt.png`. Captures come from `node scripts/ui-capture.mjs <round>`, which
writes every screen at desktop (1440×900) and tablet (1180×820) sizes into `docs/ui-pass/<round>/`,
plus side-by-side sheets (`vs-*.jpg`) and contact sheets.

Status marks: **open**, **fixed (round N)**, **won't fix** (with the reason).

## Round 0: what we found

### Structure and hanging (every screen)

| # | Gap | Fix plan | Status |
|---|---|---|---|
| H1 | Ropes and lanterns end in mid-air. The right-hand lantern hangs from nothing under the button board; the lantern at `calc(50% + 330px)` sits on the beam with a 10 px string; the clock tag hangs from the sign's underside on a rope that starts inside the board; card lanterns (results, intro, pause) float beside the board with strings that end in the open; settings lanterns hang from above the frame with nothing there; menu ropes start under the logo, which isn't a thing you can tie to. | `ui/hang.ts`: anchors (`data-anchor`) and hangers (`data-hang`). A rope is only ever drawn from a hanger's eyelet up to an anchor it names, with its length measured from layout (ResizeObserver, fonts ready). No anchor, no rope. Lanterns are hangers too and may only name the beam, a branch or a frame log. | open |
| H2 | Static tilts and fixed rope heights: ropes are a fixed 60 px and break as soon as the sign's height or the UI scale changes. | Rope lengths computed from layout; tilt and sway come from a pivot at the anchor, so the rope and its board move together. | open |
| H3 | No sway anywhere except lanterns; boards look pasted on. | Gentle pendulum sway (≤0.6°, 7–9 s) on hung boards and lanterns about their anchor, off under reduced motion (`:root.lf-still`, `prefers-reduced-motion`). | open |
| H4 | Cards (results, intro, pause, credits) are panels with a title plank, not hung from anything. | Cards hang from the HUD's log beam on two long ropes (in play); on the menu they hang from a branch piece of their own. | open |

### HUD (`ui-hud-lantern-felt.png`)

| # | Gap | Fix plan | Status |
|---|---|---|---|
| D1 | The top right is a plank rail of 8 small (58 px) buttons; the mockup has 4 chunky felt discs (settings, map, pause, home) on a short log hung from the beam. | Primary cluster: 4 big (≈78 px) discs on a short round log hung from the beam on two ropes. Speed, rewind, restart and nuke move to a compact secondary cluster at the shelf's right end. | open |
| D2 | The beam is a thin (46 px) pale stick; the mockup's is a thick honey log. | Re-render the beam: a thick round honey-wood log with bark patches, moss on top and rope wraps; a tileable middle plus end caps. Shown ≈56 px tall. | open |
| D3 | The saved counter uses the old pale V4 heads (`lemming_head.png`), greyed by a CSS filter. | Render V5 heads from `driftling_v5.py`'s model: filled, ghost (pale felt silhouette, as in the mockup), lost. | open |
| D4 | The level sign is a wide plank with "THE MEADOW" + name + heads + a count line + a clock tag hanging below. The mockup sign is compact: name, then the head row; flowers at its foot, leaves on its corner. | Compact sign: name (title font) with the world as a small kicker, the clock as a little wooden tag set into the sign's corner, heads (max 12 per row, 2 rows), one quiet count line. Flower cluster on the lower left, leaf sprig on the right. | open |
| D5 | Skill discs are 92 px flat felt with SVG appliqué icons that read as clip-art next to the mockup's rendered, 3D-looking felt-and-wood objects (wooden signpost, plank bridge, pickaxe, shovel, umbrella, bomb, rope coil, wisp). | Blender-render every skill icon as a little 3D felt/wood object, and the button icons (gear, map, pause, home, speed, rewind, restart, nuke, play, back, check). Discs re-rendered chunkier: a puffy rim, a raised stitched border, a domed centre. | open |
| D6 | The number tags are thin plank slivers, partly hidden under the disc, with a crack running through the digit. | New wooden tags: a rounded honey-wood square with a bevel, no crack, sat over the disc's bottom edge (as the mockup). | open |
| D7 | The selected skill has a glow, but no clear golden ring. | A golden felt ring (rendered) behind the selected disc plus the warm glow and sparkles. | open |
| D8 | The shelf plank is a flat, stripy board with a separate felt bar for the release rate; no leaves at the ends. | Re-render the shelf as a thick rounded plank with bevels and fewer stripes; leaf sprigs at both ends; the release rate as a small felt dial (−/value/+) at its left end. | open |
| D9 | Key numbers (1–6) sit in white blobs on every disc and fight the art. | Small wooden key pips, hidden on touch screens. | open |
| D10 | The hint pill and status plaque are unstyled translucent strips (the round-0 hint is barely legible). | Felt pill with stitched rim and ink text; status plaque in the same style, coloured by tone. | open |
| D11 | Markers (fuse, carried skills) use the old discs and SVG icons. | Same new discs and rendered icons, smaller. | open |
| D12 | Lanterns: three, one floating, one on a 10 px stub. | Two or three lanterns hung from the beam only: one at the far left by the sign, one between the sign and the buttons, one at the far right after the buttons. | open |

### Main menu (`ui-main-menu-lantern-felt.png`)

| # | Gap | Fix plan | Status |
|---|---|---|---|
| M1 | The logo floats on its own; the mockup's title is a felt banner hanging from a birch branch on ropes, a plush Driftling sitting on the branch, flowers on its corners, a lantern hanging from the branch's end. | Render a leafy birch branch and a cream felt banner (stitched border, eyelets); the logo sits on the banner; ropes from the branch to the banner's eyelets via `hang.ts`; a V5 plush sitting on the branch; flower clusters on the banner's corners; a lantern hung from the branch's end. | open |
| M2 | The buttons are pills hung on two long ropes that start under the logo and pass behind the pills; no eyelets. | Buttons chained by rope: each pill has eyelets on its top corners and hangs from the one above (the first from the banner's lower eyelets). The chain sways as one. | open |
| M3 | No Create or Community entries. | Add both, disabled with a "soon" tag, and export `setMenuItem(id, …)` from `menu.ts` for the tracks that wire them. | open |
| M4 | Button icons are small SVG pictures; the mockup's are rendered (play triangle disc, Driftling head, planet, gear, book). | Use the rendered icon set (play, V5 head, planet, gear, book, plus a hammer for Create and a group of heads for Community). | open |
| M5 | Foreground bokeh lanterns hang from the top edge of the screen on strings from nowhere. | Hang them from a blurred branch in the top-left foreground. | open |
| M6 | The disabled "Continue" is ghosted at 60 % and looks broken. | A clear disabled state: felt stays solid, label dims, a small "nothing yet" note. | open |

### Settings (`ui-settings-lantern-felt.png`)

| # | Gap | Fix plan | Status |
|---|---|---|---|
| S1 | Tabs are thin stone felt tabs; the mockup's are fat felt folder tabs with an icon, the active one green felt with a golden glow and a flower, a plush Driftling peeking over it. | Re-render folder tabs (puffier, stitched) in stone and moss; rendered icons; flowers on the active tab; the V5 plush peeking over the active tab (moves with it). | open |
| S2 | The frame is thin sticks with X lashings; the mockup's is thick round logs lashed with rope, with leaves and flowers growing on the corners, lanterns hung from its top log's overhanging ends. | Re-render the log frame (thicker logs, bark, rope lashings, moss) as a 9-slice; corner flower clusters; lanterns hung (via `hang.ts`) from the overhanging ends of the top log. | open |
| S3 | The board is a single centred column on most tabs with a lot of empty felt; the mockup is two columns with section header plaques ("Audio Settings", "Keybindings (Audio)"). | Two columns on every tab with section header plaques (a felt label with a leaf sprig): Audio = volumes + toggles | keys + a stitched illustration; Gameplay = play toggles | tips; Accessibility = comfort | a preview; Controls = camera | keys; Graphics = quality + world | look + colour. | open |
| S4 | Sliders: our track is a pale pill, the fill a felt pill, the knob a wooden ball with an odd arc. The mockup: a felt channel, a coloured felt ribbon with a white running stitch, a round wooden knob with a carved leaf, the % at the end. | Re-render the knob (round honey wood, carved leaf) and the track (sunken felt channel); keep the coloured ribbon with a stitch. | open |
| S5 | Toggles read as a small green pill with a knob; the mockup's are a fat felt pill "On" (moss) / "Off" (rose-stone) with the leaf knob, with a title and a subline on the row. | Bigger toggles (96×40), On moss / Off dusty-rose felt, leaf knob; sublines already exist (keep). | open |
| S6 | Keycaps are small flat squares; the mockup's are chunky honey-wood caps with "Ctrl + M" combos. | Re-render a chunkier wooden keycap 9-slice; caps ≥ 44 px on touch. | open |
| S7 | Back is a plank button; Apply is a green felt pill — neither hangs. The mockup's Back is a wooden sign at the lower left, Apply a felt sign in a wood frame at the lower right. | Back and Apply as wooden signs hung from the frame's bottom log on short ropes (`hang.ts`); "Defaults for this tab" and "hold to peek" become small felt tags. | open |
| S8 | No decoration: the mockup has flower pots, a plush Driftling sitting on a stack of books, a bird, flowers along the frame. | Rendered decoration sprites: plush V5 sitting, a stack of books, flower clusters; placed at the frame's lower corners (hidden on narrow screens). | open |
| S9 | Section headers are small inline titles. | Felt header plaques with a sewn leaf. | open |

### Cards, loading, galaxy

| # | Gap | Fix plan | Status |
|---|---|---|---|
| C1 | Results: the title plank sits over the panel; floating lanterns; buttons are three flat felt pills; the star row is fine. | Card hung from the beam (H4); a title plank as the card's head; felt buttons with rendered icons; next level glows. | open |
| C2 | Intro card: no slot for the coming live demo; long text. | `.demo-slot` (an empty felt-framed 16:9 window, hidden while empty) above "New here"; tighter type. | open |
| C3 | Pause card: the level hint pill shows through and overlaps the board. | Hide HUD hint/plaque while a card is open (`.lh.carded`). | open |
| C4 | Loading screen: logo + a CSS wood bar; nothing hangs, no felt. | The banner on the branch (same pieces as the menu), the bar as a felt ribbon in a wooden trough; static CSS with fixed geometry (ropes are part of a fixed-size composition, so they're always attached). | open |
| C5 | Galaxy: the same thin beam/plank rail; world labels are felt pills fine; the shrine card is a panel. | Same beam, sign and 3 discs on a short log as the HUD; labels keep felt pills with a little rope tail down to the island. | open |
| C6 | Tablet: the clock tag overlaps the results card; the shelf nearly touches the edges with 6 skills. | Shelf disc size computed from width and skill count; cards hide the clock. | open |

### Type, colour, scale

| # | Gap | Fix plan | Status |
|---|---|---|---|
| T1 | Body text in places is 12–13 px Nunito; the mockup uses one rounded display face at generous sizes. | Labels in Fredoka at ≥ 15 px; sublines ≥ 13 px. | open |
| T2 | Wood reads orange and stripy (strong grain bands); the mockup wood is pale honey with soft grain. | Softer, paler honey grain in the re-rendered wood pieces. | open |
| T3 | Touch: rate buttons are 40 px. | All touch targets ≥ 44 px. | open |
