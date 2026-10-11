# What the port still lacks, and what never worked on the web

From two audits on 2026-10-10, after test build 0.6: the Godot port against the web game, area by
area, and the web game against itself. The web game is being retired (the game goes native:
desktop and iPad), and driftlings.example becomes the game's website. Each item has an
owner and a status; ✓ marks what's done (all of them by test build 0.7, 2026-10-11, except two and those marked later).

## Must work before the game ships natively

| # | What | Where | Owner |
|---|---|---|---|
| ✓ 1 | Sign-in can't finish in the game: the server sends it back to `/app-sign-in` on the website, which didn't exist, and the game can't take a code (only `--auth`). | `Net/Account.cs`, `Hub/AccountPane.cs`, `apps/api/src/routes/auth.ts` | website: a sign-in page showing the one-time code; game: an "I have a code" field |
| 2 | Linking accounts is switched off on the live server (`/api/auth/providers` says no email, Google or Discord). | the server's settings | keys for e-mail or OAuth |
| ✓ 3 | Share links forward to `play.html?ugc=` in the web game. | `apps/api/src/routes/share.ts` | website: the island page; the server forwards there |
| ✓ 4 | Words that tell a native player to "reload the page" (outdated, unauthorised, sim outdated, level mismatch, share and rank outdated) or speak of "the browser". | i18n (`apps/game/src/v2/i18n`, generated into `godot/i18n`) | game |
| ✓ 5 | Progress and drafts made in the browser can't come into the game. | website (reads them on its own origin), `Ui/Progress.cs`, `Create/Drafts.cs` | website: "keep your progress" file; game: import it |
| ✓ 6 | Progress can be lost: `progress.json` is rewritten in place and a bad read resets it. | `Ui/Progress.cs` | game |
| ✓ 7 | No Quit on desktop (Escape does nothing on the title). | `Ui/Menu.cs` | game |

## The worlds' look and walking (the web's polish the port never got)

| # | What | Web | Owner |
|---|---|---|---|
| ✓ 8 | Cutaway: terrain, grass and the home tree open a dithered window between the camera and its focus. | `gfx/cutaway.ts`, `world/shell.ts` | game (look) |
| ✓ 9 | Feet fitted to the drawn ground, eased over steps, out of rock faces, leaning into slopes. | `actors/footing.ts`, `terrain/groundProbe.ts` | game (look) |
| ✓ 10 | Soft contact shadows under every Driftling. | `actors/contactShadows.ts` | game (look) |
| ✓ 11 | Path floor slabs where the baked island leaves a path bare. | `path/pathFloor.ts` | game (look) |
| ✓ 12 | Air paths: falls and lifts shaped clear of the rock. | `path/airPaths.ts` | game (look) |
| ✓ 13 | Lantern signposts and posts at junctions and by home (`Decor.Lanterns` is computed, never drawn). | `path/signposts.ts` | game (look) |
| ✓ 14 | The bomber's bomb and the wisp-carrier's jar (a plain sphere, nothing). Unfinished on the web too. | `tools/blender/props_items.py` | game (look) |

## Galaxy, community, Create, teaching

| # | What | Owner |
|---|---|---|
| ✓ 15 | The galaxy never re-fits after a resize or an iPad turning (`Resized` lost its hookup): the upright layout never applies. | game |
| ✓ 16 | Galaxy: no strolling Driftlings on open worlds' home isles; no aura under each world; trackpad scroll doesn't zoom; words don't follow a language change; the shrine card can sit under the HUD; the low preset isn't lightened; crystals don't pulse (no `cavern_clock`). | game |
| 17 | 16 "coming soon" shrines: every world shows at least 8, but four worlds have 4 levels. Same on the web. | **decision**: more levels, or fewer shrines |
| ✓ 18 | Hub and Create play title music (the web's are quiet); a failed island link lands silently on the hub. | game |
| ✓ 19 | Create: import and export only on PC (not iPad); a compile error at sharing in English; missing tooltips; Ctrl shown on a Mac. | game |
| ✓ 20 | "Stuck? Here's how it works" after a retry; the link marker's hover tip; the intro card's calm line. | game |
| 21 | No native share sheet on iPad (copies the bare link). | game (later: needs an iOS plugin) |
| ✓ 22 | Telemetry doesn't count Create. A passed community run's play is counted twice (client and server, both builds). | game |

## Never finished on the web (and inherited)

| # | What | Owner |
|---|---|---|
| ✓ 23 | Deleting your own island, watching a ranked replay: the server and client calls exist, no button does. | game |
| 24 | Mushroom Forest Driftlings are hard to spot; Brookside's paths differ by colour only; giant caps crowd two opening views. | later |
| 25 | Silent creature moments (the whale). | later |
| 26 | No gamepad. | later |
| 27 | The API checks runs on its main thread (fine at today's load). | later |
| ✓ 28 | `README.md` says four worlds. | docs |

## Checked and fine
Typechecks, 711 tests, every level file, the i18n tables (all keys in all four languages), every
client call against the server's routes (both builds), `SIM_VERSION` (4 in TS, C# and live), every
sound name the port plays (all in its bank), saves' rules, the hub's browsing, likes, reports,
boards and run queue, Create's tools, and teaching.
