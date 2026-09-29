# Driftlings

A cozy 3D remake of Lemmings that runs in the browser. It's a tilt-shift diorama world (Townscaper / Tiny Glade mood) where the extra dimension is the puzzle:

- **Rotatable gravity**: gravity pads, the Gravitator skill and "the clockwork turns" world events make walls into floors.
- **Parallel worlds**: voxels can exist in world A, world B, or both. The Shifter skill and phase gates move lemmings between them, and Tab shows the other world as a watercolor ghost.
- **Perspective illusions**: rotate the camera (Q/E) until an impossible bridge lines up, and it becomes real.

> "Lemmings" is a Sony trademark. Rename the game before any public release.

## Quick start

```bash
pnpm install
pnpm dev            # game on http://localhost:5173
pnpm dev:server     # leaderboard/replay API on http://localhost:8787 (PGlite, zero setup)
pnpm test           # sim + level + audio tests (vitest)
pnpm test:server    # API tests (bun)
```

The game works without the server. Scores queue offline and sync when it comes back.

## Controls

| | |
|---|---|
| Click a lemming | Assign the selected skill |
| `1`–`0` | Pick a skill |
| Right-drag / `Q` `E` | Orbit, then snap to the nearest 90° view |
| Scroll, `WASD` | Zoom, pan |
| `Space` | Pause (you can still assign skills) |
| `F` | Fast-forward 1× / 2× / 4× |
| `R` | Rewind 5 s (3 charges) |
| `Tab` | Peek into the other world |
| `G` | Camera follows the selected lemming's gravity |
| `N` `N` | Nuke |
| `P` | Photo mode (Space to snap, H to hide the panel) |
| Signpost | Right-click, or tap the selected Signpost button, to point left |

## Level editor & community

From the title screen, the **Level Editor** lets you place/erase/paint/box-fill voxels, paint phases (A/B), and place entrances, exits, gems, golden statues, water/lava, gravity pads, phase gates, teleporter pairs and perspective links. It has undo/redo, drafts and JSON import/export. **Publishing requires a passing playtest of the exact current version**, and the server re-simulates that replay before accepting the level. **Community Levels** lists Featured/Top/New, with likes, plays and per-level leaderboards.

## Repo layout

```
packages/sim      Deterministic simulation (integer-only, fixed 60 Hz tick). Shared by client and server.
packages/levels   Campaign (23 levels, 6 worlds + secret), constellation graph, daily-challenge mutators, solution scripts.
packages/audio    Procedural Web Audio: adaptive per-world music, spatial SFX, formant "voices". No asset files.
packages/net      Typed API client: anon auth, offline submit queue.
apps/game         Vite + Solid + three.js client: renderer, UI, progression, editor.
apps/server       Bun + Hono + Drizzle (PGlite or Postgres): replay-verified leaderboards, daily, UGC, friends.
scripts/          Headless-Chrome screenshot (shot.mjs) and input e2e (e2e.mjs) helpers.
```

### Determinism = anti-cheat + ghosts + rewind

The sim uses integers only. A run is just `level + input log`, which gives us:
- **Server verification**: `POST /api/runs` re-simulates the replay in a worker pool and stores only the server's score. Perks and skill-tree upgrades are sent as IDs, so their multipliers are derived server-side.
- **Ghosts**: watch any leaderboard run, or race a translucent ghost of your personal best.
- **Rewind**: snapshots every 30 ticks, then re-simulate forward. Rewound inputs are dropped, so the log stays a valid replay.

Every campaign level has a golden solution script, and a test that plays it (`packages/levels/test`). Levels are also tested to *fail* when you do nothing. `bun packages/levels/solve.ts [prefix]` prints a quick solvability report.

## Scoring

`(saved×1000 + combo + gems + VIP bonus) × time × skill thrift × golden statues × perks × rewinds`

Exits less than ⅔ s apart build a combo chain. Three leaderboards per level (score, fastest, most saved), plus a global Hall of Fame, a daily board and friends scope.

## Dev tips

- In dev, `window.__lr` is the app controller. For example, `__lr.playById('garden-3')` loads a level, and `__lr.debugSolve()` autoplays the current level at 4×.
- `node scripts/shot.mjs http://localhost:5173 out.png 3000 "__lr.playById('clock-1'); 1" 6000` takes a headless screenshot.
- **Restart the API server after changing `packages/sim`**, otherwise its verifier scores runs with the old rules and returns 409. `pnpm dev:server` watches for changes.
