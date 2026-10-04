# Onboarding: after

A newcomer started stressing the moment the Driftlings walk out in level 1.
Now nothing moves until the player says so, and the very first minutes are a hands-on lesson.
What it was like before, with shots: [`before.md`](before.md).

Shots, all from a cleared profile, walked by `scripts/onboarding-capture.mjs` (headless Chrome
told it isn't a script, so the cards and the calm start show as they do for a person):
- `after/`: 1440×900, mouse, with `first-minutes.webm` (the first 100 s: menu, the whole lesson,
  First Steps waiting, then let out and left alone).
- `after-tablet/`: 1180×820, touch (real touch events: one finger to look, a pinch to zoom, taps on
  the arrow and the signpost).
- `side-by-side.jpg`: before | after, one second after "Let's go" on First Steps (top), and the
  moment the first Driftling met the fork (bottom: before it walked off the cliff, now the lesson
  holds still and asks for a signpost).
- Also checked at 1280×720 and 820×1180, in Dutch and German, and with reduced motion.
- Shot again after merging main (the intro card's leaderboard, play statistics through the
  session's `onStart`): the board offline says it's out of reach, as it should without the API.

## What was built

1. **The calm start** (`play/readyStart.ts`). In every level the Driftlings wait in the portal
   and the clock stays at 0:00 until **"Let them out"**: a big moss-felt button over the shelf, with
   "They'll wait at the portal until you're ready" under it. The play control, the speed control
   and Space let them out too. While they wait the portal wears a felt tag ("8 waiting") and home
   one too ("Home"), the player can look round, read the stitches and badges, and plant
   signposts, which stand at once. The intro card says "Take your time: they wait at the portal
   until you let them out, and the clock only counts toward stars." The first time a player lets
   them out, a tip says they can pause any time and still hand out skills. Settings › Gameplay ›
   **Start levels**: *When I'm ready* (the default, also for players with saved settings) or
   *Straight away* (the old way; the card then says the clock never runs out). Restarting waits
   again. Nuke is refused while they wait.
2. **Pause and plan, made visible.** Anything sent while nothing runs (waiting, paused, held by the
   lesson) takes effect at once rather than on the next tick: a skill given while paused shows on
   its Driftling, a signpost stands. The README's controls say so.
3. **The first lesson** (`teach/prologue.ts`, `teach/coach.ts`, `levels/prologue.level.json5`,
   *Hello, Driftling*). Play takes someone new (never played it, never started a level) there
   first; "Skip the lesson" is on every bubble, and it can be played again from Settings ›
   Gameplay › First lesson and from How it works. A felt speech bubble with a Driftling's face
   teaches one thing at a time, by doing: drag to look round, scroll or pinch to zoom, this is the
   portal, this is home ("Next" for those two, the camera gliding to each), then "Nothing moves
   until you say so. Ready? Let them out", pointing at the button. Two Driftlings walk out at
   three-quarter pace; just before the fork the game holds still and the coach rings the arrow
   home ("on their own they'd wander off to the cliff"). The other arrow is turned away with a
   word. Once the signpost stands it lets go; the first Driftling stands guide, the second walks
   home; then it holds again and asks to let the guide follow ("tap the signpost"). Home: a felt
   "Home!" card with a Driftling peeking over it, the win chime and a burst of sparkles, and **On to
   First Steps**. The lesson isn't in `CAMPAIGN3` (no progress, shrines or golden numbers move).
4. **A gentler First Steps.** It opens from the south: portal on the left, the fork, the cliff's
   badge, and the lantern-tree home on the right with its door in view (it used to be seen from
   behind, as just another tree). With nothing planned, letting them out says the level's hint
   again, for about as long as the first takes to reach the fork. Mind the Gap needs nothing:
   without bridges they turn back at the gaps, nobody is lost.
5. **Calm UI.** No countdown, no flashing: the button breathes a slow soft glow (still with reduced
   motion, as are the coach's bubbles and ring, and its camera moves go straight there). The coach
   keeps the shelf's guidance line quiet while it speaks, so the two never argue.

All new words are in English, Dutch, French and German (`i18n/*.ts`, glossary updated).

## The first three minutes, before and after

Times from the walkthrough (the script reads nothing, so a person takes longer over each bubble;
the estimate for someone reading is in brackets).

| | before | after |
|---|---|---|
| 0:00 | Main menu. Play glows. | The same. |
| 0:05 | Play: First Steps loads. | Play: the first lesson loads (*Hello, Driftling*). Nothing moves. "Welcome! … Drag with the mouse to look around." |
| 0:08 | The intro card: story, goal, par 0:45, hint, two new things, a demo. | (≈0:15) Dragged: "Scroll to zoom in and out." |
| 0:10–0:15 | | (≈0:25) Zoomed: the camera glides to the portal, "This stone ring is the portal." Next. Home: "this lantern-tree is home. Your job: bring them here." Next. |
| ~0:20 | "Let's go": **the clock runs at once**, the first Driftling is out within a second, one every 2.2 s. | (≈0:40) "Nothing moves until you say so. Ready? Let them out." The player presses the button. Two Driftlings walk out at three-quarter pace: "Here they come! The stitches on the path show where they'll walk." |
| ~0:30 | The hint fades; the first passes the fork, heading for the cliff. | (≈0:55) The lead nears the fork: the game holds still. The arrow home glows in a stitched ring; the bubble says why and what to tap. |
| ~0:43 | **The first Driftling goes over the cliff** (22.8 s in), then one after another. | (≈1:05) Signpost planted: "Lovely! The first Driftling to reach a signpost stops there and stands guide." It does; the other walks home past it. |
| ~1:00 | "Not quite…": 0 of 5 home. The results card. | (≈1:15) Held again: "Everyone else is on the way home. Tap the signpost to let your guide follow them." Tapped: "Off it goes." |
| ~1:10 | Retry: the same rush again, now knowing what's coming. | (≈1:35) "Home!" card: "show the Driftlings the way, and they'll find home. Next up: First Steps, with 8 of them." On to First Steps. |
| 1:45 | | First Steps' intro card, with the calm line. "Let's go": the island from the south, portal tagged "8 waiting", home tagged "Home", the hint, and "Let them out". **The clock stays at 0:00** for as long as they like (shot 18: still 0:00 fifteen seconds later). |
| 2:00–3:00 | | The player plants the signpost at the fork (they've done it once already) and lets them out: the first stands guide, the rest walk home. If they let them out with nothing planned, the hint comes back, the first reaches the fork about 11 s later, and is lost 22.8 s in, with pause (Space or the button) and plan available all along. |

Before, the first loss came 23 s after the only calm moment ended. After, nothing can be lost in
the first minute and a half, and the first thing the player does with their own hands is the
thing First Steps asks for, with the game holding still for them.

## Determinism

- The sim never runs before the start: sim tick 0 is the moment they're let out. What's planned
  while they wait is sent as an input at tick 0 and applied at once by `PathSim.settle()`, which
  applies the inputs due now without running the tick, the first thing `step()` does anyway (it's
  now shared code). The same goes for inputs sent while paused or held.
- The replay codec already took tick-0 inputs. No `SIM_VERSION` change; `golden.json` untouched
  and passing.
- New tests: `packages/levels3/test/prestart.test.ts` (a signpost planted while waiting stands at
  once and nothing else moves; First Steps planned before the start records, verifies and scores
  exactly as played; settling first changes nothing; plant, re-point, pull up and plant again and
  the release rate all at tick 0, plus a guide let go later, verify), and in
  `apps/api/test/gameRules.test.ts` the server ranks such a run (POST /api/runs → passed, rank 1).
  `packages/levels3/test/prologue.test.ts` checks the lesson's islet (valid, outside the campaign,
  the shape the coach leans on, lost if left alone, both home with the reference plan).

## Shaders and frames

- The walkthrough counts GPU pipelines: **0 new shaders** after each page's first frame, through
  the whole lesson and First Steps (`timeline.json`, `compilesAfterFirstShot`), at both sizes.
- `node scripts/hitch.mjs 1 prologue` and `node scripts/hitch.mjs 1 calm` (hitch.mjs now lets a
  waiting level out first): 0 new shaders for every event; worst frames 17–33 ms (one 233 ms
  frame in one prologue run didn't come back on a second run: the machine was shared).
- Everything new is DOM over the game; the 3D is the same island kit and the same arrows and
  signposts the warm-up already draws.

## A newcomer's eye, critically

What works: the first screen asks for one small thing, and every step is something done, not
read. The portal and home are named before anything moves. The signpost is taught where it
matters, with the game holding still, and the guide standing at the fork is explained by watching
it happen, which is exactly what First Steps needs. "8 waiting" and "Home" make First Steps
readable at a glance, and "Let them out" leaves no doubt about who starts things.

What still gives pause, and is left:
- **"par 0:45" on the sign.** The card now says the clock only counts toward stars, but the sign
  still shows a target time next to the clock. A star (★ 0:45) might read gentler; it's the HUD's
  own design, so left alone.
- **Two Driftlings in the lesson, not one.** A level ends when only guides are left standing, so a
  lone Driftling that takes a signpost ends it on the spot. With two, the guide has someone to send
  home, and letting it go is part of the lesson.
- **The stack over the shelf** (hint, How it works, the button and its line) covers the lower middle
  of the island while they wait. Clear of the paths in First Steps' new view, but other levels'
  opening views weren't checked one by one.
- **The intro card is getting tall.** With main's leaderboard panel merged in, the card fits at
  1440×900 ([14](after/14-intro-card.jpg)) but at 1180×820 it scrolls in its fold, the board just
  under it ([14](after-tablet/14-intro-card.jpg)). The calm line was kept to two short lines and
  sits in its own module (`ReadyStart.dressIntro`), as the board does (`play/introBoard.ts`), so
  either is easy to move.
- **The galaxy doesn't lead to the lesson.** Only Play does; someone who opens the galaxy first and
  picks First Steps skips it (they can still find it in Settings or How it works).
- **No slower playback for levels 1 and 2.** The calm start and pause-and-plan do that job, and a
  hidden 0.8× would make the speed badge's "1×" untrue. The lesson itself runs at 0.75× (a client
  rate; the sim stays at 60 Hz).
- **Touch wording in captures.** Headless Chrome on a Mac always reports a fine pointer, so the
  tablet shots say "Click" and "Scroll"; on a touch-only tablet the same lines say "Tap" and "Pinch
  with two fingers" (the game's usual `{tap:…|…}`).
- **The editor's play-test waits too** (it's a level like any other); a level maker who'd rather
  not can pick *Straight away*.
- The coach's bubble follows the lead Driftling while they walk and can sit over the path between
  the portal and the fork for a moment.
