# Driftlings: Dimensions

A cozy 3D puzzle game, inspired by *Lemmings* (DMA Design, 1991). Little felt creatures — the
Driftlings — pour out of a stone portal and walk the paths of floating islands; you guide them
home to the lantern-tree with a handful of skills. Tilt-shift dioramas in a lantern-lit felt style
(Tiny Glade / Ghibli), across five worlds: the Meadow, the Crystal Caverns, the Cloud Sea Ruins,
the Mushroom Forest at night and Coral Cove.

**The game is native** (Godot, C#: `godot/`), for Windows, macOS, Linux and iPad, coming soon.
The browser game it was ported from (`apps/game/src/v2`) is retired, and
https://driftlings.example is the game's website (`apps/game/index.html`, `src/site/`).

- **Paths, not wandering:** Driftlings follow authored path lines; junctions split two, three or
  four ways with a default. Plant a **guide's signpost** at a junction to send everyone another way.
- **Skills open links:** builders bridge gaps, bashers tunnel, diggers dig down, floaters drift off
  cliffs, climbers scale walls, bombers blast crumbly walls, wisps float up columns of light, and
  lantern-bearers wake spirit-glass bridges.
- **World mechanics:** rune lifts, bounce mushrooms, mine carts, gusts only umbrellas can ride,
  crumbling bridges that hold a few crossings, and garden gates a guide holds open from a switch.
- **Cozy:** the clock counts up against par; time never fails you. Stars reward speed, technique,
  braver routes, treasures and everyone home.
- **Everywhere:** mouse, trackpad or touch (tap, drag, pinch, twist); quality picks itself on first
  launch; WebGPU with a WebGL fallback. Native shells: `docs/native/`.

The brand lives in `docs/art/` (the art direction, the reference images and the logo).

## Quick start

```bash
pnpm install
cd apps/game && npx vite --port 5173
```

- `http://localhost:5173/` — the website; `/menu.html` — the retired browser game's main menu
- `/galaxy.html` — the world map
- `/play.html?level=1` … `?level=14` — the campaign levels, or `?level=<name>`; `?file=<name>` plays any level file
- `/graph.html` — the level editor (saves back to `packages/levels3/levels/`)

```bash
pnpm test        # sim, levels, audio (vitest)
pnpm typecheck   # packages; the app: cd apps/game && npx tsc --noEmit -p tsconfig.json
```

## Controls

| | |
|---|---|
| Click a Driftling | Give it the selected skill (the nearest one within reach) |
| Guide in hand, near a junction | Click an arrow: plant a signpost |
| `1`–`9` | Pick a skill |
| Drag · scroll · pinch | Orbit · zoom · zoom (sideways scroll turns) |
| Right-drag, Shift-drag, Space-drag | Pan |
| Double-click | Follow a Driftling / look at the spot |
| `Space` / `P` | Let them out (levels wait at the portal until you're ready), then pause: skills and signposts given while paused take effect at once |
| `F` | Fast-forward 1× / 2× / 4× |
| `Z` | Rewind 5 s (3 charges) |
| `−` / `+` | Release rate |
| `N` `N` | Nuke |
| `Esc` | Settings |

All keys can be rebound in Settings › Controls.

## Repo layout

```
packages/pathsim   Deterministic path-graph simulation (integer Q10, 60 Hz): walking, skills, links, scoring.
packages/levels3   Level specs (*.level.json5), the generator (graph → island terrain + decor), plans/solutions.
packages/field     SDF terrain baking.
packages/audio     Procedural Web Audio: music, spatial SFX, voices.
apps/game          three.js (WebGPU) client: src/v2 is the current game (menu, galaxy, play, editor, UI kit).
tools/blender      Headless Blender scripts: prop kits per world, UI sprites, the Driftling models, the portal and home.
scripts/           Capture scripts (headless Chrome).
docs/              Art direction, reference images, and each gate's captures.
```

Older code (the v1 voxel game, `packages/sim`, `sim2`, `levels`, `levels2`, `net` and
`apps/server`) is archived on the `archive/v1-voxel` branch.
