# Driftlings: Dimensions

![A Meadow island with its lantern-tree, the portal and the path home](apps/game/public/site/hero.jpg)

A cosy 3D puzzle game, inspired by *Lemmings* (DMA Design, 1991). Little felt creatures, the Driftlings, pour out of a
stone portal and walk the paths of floating islands. You guide them home to the lantern-tree with a handful of skills:
plant a signpost at a fork, bridge a gap, drift off a cliff under an umbrella. The clock counts up, and time never
makes you lose.

There are five worlds: the Meadow, the Crystal Caverns, the Cloud Sea Ruins, the Mushroom Forest at night and Coral
Cove. You can also build islands yourself. It is made in Godot 4.7 with C#, for computers and the iPad.

## How it grew

- **28 September 2026, blocks.** The first version stood in the browser: worlds of cubes, twenty levels, and a trick
  where you peek into a mirrored world.
  ![A level made of blocks](docs/screenshots/02-meadow.png)
- **29 September, felt.** One small island with grass, a brook and light through a tree set a new look, and the blocks
  went. Three styles were tried for the screen; the one of felt and wood stayed.
  ![The first felt island](docs/gate1/web/01-overview.jpg)
- **29 September, ideas that did not stay.** An echo of the same island in another world, and stones that turn gravity
  so that you walk on the underside. Both could be played, and both went. From that day Driftlings walk on drawn paths,
  and every level is about what happens at the forks.
  ![Walking on the underside of an island](docs/gate3c/03-underside.png)
- **30 September, a name and four worlds.** The colours of the logo, a galaxy to choose levels from, and things that
  belong to a world: mine carts, mushrooms that bounce, a glass bridge that needs a lantern.
  ![The Crystal Caverns](docs/gateC/13-crystal-glimmer-mine.png)
- **1 to 4 October, build your own.** An editor that draws an island around the paths you make, a place to share
  them, Coral Cove with its tides, four languages, and a calm start: nobody walks until you say so.
  ![The editor](docs/engine-port/create/checklist.jpg)
- **5 October, another engine.** One level was made again in Godot, to see if it could be the same game. It could, down
  to the score. Left is Godot, right the browser.
  ![First Steps in Godot and in the browser](docs/engine-port/slice/side-by-side-opening.jpg)
- **5 to 11 October, the whole game across.** Seven test builds, from the Meadow to every world, the editor, sound and
  an iPad version. After that the browser game was retired.
  ![The galaxy](apps/game/public/site/galaxy.jpg)

The plan for the move is in [docs/engine-port/PLAN.md](docs/engine-port/PLAN.md), the notes per test build in
[docs/engine-port/slice](docs/engine-port/slice/README.md), and the look in
[docs/art/ART_DIRECTION.md](docs/art/ART_DIRECTION.md). Nearly every change to the look has its pictures from before and
after in [`docs/`](docs).

## What works, and what doesn't yet

Works: all levels of the five worlds, a first lesson, the editor, saving, English, Dutch, French and German, mouse and
touch. The rules are the same code on the player's side and on the server, and more than 1,500 recorded runs check that
they give the same result.

Not there yet: ranked runs and sharing need the community server in `apps/api`, and there is no public one, so
those screens say it is out of reach. No gamepad. The Driftlings of the Mushroom Forest are hard to spot. Many places on
the map say "coming soon". The list is in [docs/engine-port/GAPS.md](docs/engine-port/GAPS.md). Last worked on in
October 2026.

## Play it

The [releases page](../../releases) has a build for Windows, Linux and macOS. It needs a graphics card with Vulkan
(Windows, Linux) or Metal (macOS); [godot/release/TESTING.md](godot/release/TESTING.md) says how to start each one.

From source you need Godot 4.7.2 with .NET and the .NET 10 SDK:

```bash
scripts/port/sync-data.sh                 # copies the level files into godot/data
dotnet build godot/Driftlings.csproj
godot --path godot
```

The retired browser game still runs too, with Node and pnpm:

```bash
pnpm install
cd apps/game && npx vite --port 5173      # then open http://localhost:5173/menu.html
```

`scripts/port/check.sh` builds the rules and runs their tests, `pnpm test` runs those of the browser version. To play
against a community server of your own, start `pnpm dev:api` and give the game `-- --api=http://localhost:8787`.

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

## What is where

```
godot              The game: C#, scenes, shaders, sounds.
rules              The rules in plain C# (.NET), with their tests: simulation, levels, terrain.
packages           The same rules in TypeScript, the level files (levels3/levels) and the synthesiser (audio).
apps/game          The website and the retired browser game (three.js, WebGPU).
apps/api           The community server: shared islands, boards, accounts.
tools/blender      Python scripts that make the models and the pieces of the interface in Blender.
scripts            Tests, captures, the trailer, the test builds.
docs               The look, the plans, and pictures of every step.
```

## About the sound

All music, voices and sounds come from the game's own small synthesiser (`packages/audio`), so they are in this
repository.

## Credits and licence

The concept pictures in `docs/art/ref` set the look; models and interface pieces are built by script in Blender. Fonts: Fredoka and Nunito (SIL Open Font License). Engine: [Godot](https://godotengine.org), and
[three.js](https://threejs.org) for the browser version. The game has nothing to do with the makers or owners of
*Lemmings*. No licence chosen yet: all rights reserved.

The history was tidied before publishing: times, private addresses and working notes were left out, and so were a few
pictures that showed an earlier working title.
