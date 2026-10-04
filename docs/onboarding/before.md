# Onboarding: before

A newcomer's first minute, from a cleared profile at 1440×900, as the game was before the calm
start (main at `ae42949`). A newcomer starts stressing the moment the Driftlings walk
out in level 1.

Shots in `before/` (`timeline.json` has the sim's counts at each shot). Captured with
`BASE=http://localhost:5201 node scripts/onboarding-capture.mjs before`: headless Chrome told it
isn't driven by a script, so the intro card shows as it does for a person. No input after
"Let's go": it shows what happens to someone who is still looking.

## Timeline

| time | what's on screen | what the player is told | what moves |
|---|---|---|---|
| 0:00 | Main menu over the title island. **Play** glows ([01](before/01-menu.jpg)). | Nothing yet. | The title island's Driftlings stroll home. |
| ~0:08 | Play goes straight into **First Steps** (not the galaxy). Loading, then the intro card: story, "Bring 5 of 8 Driftlings home", "par 0:45", the hint, "New here: Guide, Cliffs" with a live demo ([02](before/02-intro-card.jpg)). | Everything at once: the story, the goal, a par time, the hint, two new things. | Nothing: the Driftlings wait for the card. |
| +0 s | "Let's go". The card closes and the camera eases in. | The hint slides up over the shelf for 9 s: "The path splits ahead, and it leads to a cliff. Plant a guide at the fork to point the way home." | **The clock starts at once.** The first Driftling is out of the portal at 0:00.75. |
| +1 s | The island in the play view ([03](before/03-go+1s.jpg)). The clock reads 0:01 next to "par 0:45". | — | 1 of 8 out. |
| +4 s | ([04](before/04-go+4s.jpg)) | — | 2 out, walking to the fork. |
| +8 s | ([05](before/05-go+8s.jpg)) | — | 4 out; the first is nearly at the fork. |
| +12 s | ([06](before/06-go+12s.jpg)) The hint fades. | Nothing more. | 6 out; the first has passed the fork, heading for the cliff. |
| +16 s | ([07](before/07-go+16s.jpg)) | — | All 8 out. |
| +22.8 s | ([09](before/09-go+24s.jpg), at +24 s: "1 lost") | — | **The first Driftling walks off the cliff.** |
| +30 s | ([10](before/10-go+30s.jpg)) | — | 4 lost. |
| +40 s | ([11](before/11-go+40s.jpg)) 7 lost, the last about to go; a moment later the results card: "Not quite…", 0 of 5 home. | "5 needed". | All 8 lost. |

## What a newcomer can do before things move

Read the intro card. That's all: there is no moment with the island in view and nothing
moving. The second the card closes, the clock runs and the portal starts pouring out a
Driftling every 2.2 s. Pause (Space) would stop it, but nothing says so until the HUD's button
is found.

## Where a newcomer panics

1. **"Let's go" is also "go now".** The card is the only calm moment, and it is spent reading.
   Closing it starts everything: there is no "look first".
2. **A clock and a "par" read as a countdown.** The sign shows `0:01  par 0:45` the moment
   play begins. Someone new reads that as 45 seconds to do it, though time never fails a level.
   Nothing on screen says so (the reassurance is only in Settings › Gameplay's footnote).
3. **Home doesn't read as home.** In the opening view the lantern-tree home is the big tree at
   the front right ([03](before/03-go+1s.jpg)), seen from behind: its door and lanterns face away,
   and nothing marks it. The portal and the cliff's red badge are in view; where the Driftlings
   should go looks like scenery.
4. **The hint says what, not how.** "Plant a guide at the fork": the guide is already in hand,
   but nothing says to bring the pointer to the fork and click an arrow, or that the first
   Driftling to get there will stop and stand as the guide.
5. **The hint leaves before the fork matters.** It fades at +9 s; the first Driftling reaches the
   fork at about +11 s.
6. **The first loss comes 23 s in,** with no warning but the red badge, and then they keep going
   over one after another.
7. **No hands-on first step.** The intro demo shows a guide working, but the first thing the
   player does with their own hands is under time pressure, with eight Driftlings on the move.

What's already calm: the intro card holds everything; skills can be given while paused; the
demo windows explain each new thing; time never fails a level.

## Level 2 and 3, for comparison

From the sim (seed 1, no input):
- *Mind the Gap*: nothing grim. Without bridges the Driftlings turn back at the gaps and walk to
  and fro until the time runs out (600 s); nobody is lost.
- *Up and Over*: the first Driftling is lost at 18.6 s.
