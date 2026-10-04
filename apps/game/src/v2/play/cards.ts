import type { PathLevel, PathSim, Skill } from "@driftlings/pathsim";
import { parseSpec, type DemoKey, type LevelSpec, type Thing } from "@driftlings/levels3";
import { introCard, pauseCard, type NewThing } from "../hud/cards";
import type { LanternHud } from "../hud/lanternHud";
import { openSettings } from "../ui/settingsPanel";
import { settings } from "../ui/settings";
import { hasSeen, markSeen } from "../ui/progress";
import { audio } from "../audio";
import { levelHintOf, levelNames, levelText, levelTitle } from "../path/levelWorld";
import { lessonsOf, type Lesson } from "../teach/demos";
import { DemoWindow, entryOf } from "../teach/demoWindow";
import { openLibrary } from "../teach/library";
import type { Teacher } from "../teach/teacher";
import { parText, worldName, worldStory } from "./texts";
import { clock, t } from "../i18n";

/** What the cards need from the session they sit over. */
export interface CardHost {
  paused: boolean;
  readonly sim: PathSim;
  readonly level: PathLevel;
  readonly spec: LevelSpec;
  /** The level's key (its place in the campaign gives the card its number). */
  readonly key: string;
  readonly hud: LanternHud;
  /** The teaching demos (the intro card's window, "How it works"). */
  readonly teacher: Teacher;
  /** Start the level again. */
  start(): void;
  /** Leave (the galaxy, or back to editing). */
  exit(): void;
}

/**
 * The cards over a level: the intro (the Driftlings wait for it), the pause menu (Escape, or the
 * window losing focus), "How it works" and the settings board, over a paused game.
 */
export class Cards {
  /** Closes the settings board, while it's open. */
  settingsOpen: (() => void) | null = null;
  /** Closes the pause menu or intro card that's open, if any. */
  cardOpen: (() => void) | null = null;
  /** Closes "How it works", while it's open. */
  libraryOpen: (() => void) | null = null;
  /** The intro card is up: the Driftlings wait for it to close. */
  holding = false;

  constructor(private h: CardHost) {}

  /** The settings board, over a paused game. */
  showSettings() {
    if (this.settingsOpen) return;
    const h = this.h;
    const was = h.paused;
    h.paused = true;
    this.settingsOpen = openSettings({
      onClose: () => {
        this.settingsOpen = null;
        h.paused = was;
      },
    });
  }

  /** What's new to the player in this level, in teaching order (each with its demos). */
  freshLessons(): Lesson[] {
    return lessonsOf(this.h.spec).filter((l) => !hasSeen(l.id));
  }

  /** The demos the intro card will show (built ahead, while the level loads). */
  introDemos(): DemoKey[] {
    return this.freshLessons().flatMap((l) => l.demos);
  }

  /** The level's intro: where it is, what to do, and what's new to the player, with live demos. */
  showIntro() {
    const { level, spec, key, hud } = this.h;
    const lessons = this.freshLessons();
    const fresh: NewThing[] = lessons.map((l) => ({ skill: l.skill, color: l.color, icon: l.icon, name: l.name, text: l.text }));
    const keys = lessons.map((l) => l.id);
    const story = hasSeen(`world:${spec.world}`) ? undefined : worldStory(spec.world);
    keys.push(`world:${spec.world}`);
    const inWorld = levelNames().filter((n) => parseSpec(levelText(n)).world === spec.world);
    const n = Math.max(1, inWorld.indexOf(key) + 1);
    const par = Math.round(level.parTime / 60);
    // A campaign level speaks the player's language; a community island its maker's.
    const campaign = levelNames().includes(key);
    const name = campaign ? levelTitle(key) : level.name, hint = campaign ? levelHintOf(key, level.hint) : level.hint;
    // Every new thing's demos, one after another (a skill's own, then the link it works on).
    const shows = lessons.flatMap((l, li) => l.demos.map((k) => ({ entry: entryOf(k), li })));
    let win: DemoWindow | null = null;
    this.holding = true;
    this.cardOpen = introCard({
      world: worldName(spec.world), n, name, total: level.driftlings, quota: level.saveQuota,
      par: parText(key, clock(par), true), hint, story, fresh,
      onHow: () => this.showLibrary(lessons[win ? shows[win.index]!.li : 0]?.thing),
      onSlot: (slot) => {
        if (!shows.length) return;
        const rows = [...(slot.closest(".card")?.querySelectorAll<HTMLElement>(".new .nt") ?? [])];
        // The demo gets a column of its own beside the words (wide screens; stacked when narrow).
        // Both are in the board's fold; "Let's go" stays under it.
        const fold = slot.closest<HTMLElement>(".fold");
        if (fold) {
          const pic = document.createElement("div"), words = document.createElement("div");
          pic.className = "intro-demo";
          words.className = "intro-words";
          words.append(...[...fold.children].filter((c) => c !== slot));
          pic.append(slot);
          fold.append(pic, words);
          slot.closest(".card-wrap")?.classList.add("has-demo");
        }
        win = new DemoWindow(this.h.teacher, slot, shows.map((s) => s.entry), {
          label: t("lib.title"),
          // The "New here" line of the demo on show lights up; a click on a line shows its demo.
          onChange: (i) => rows.forEach((r, k) => r.classList.toggle("on", k === shows[i]!.li)),
        });
        rows.forEach((r, k) => {
          const first = shows.findIndex((s) => s.li === k);
          if (first < 0) return;
          r.classList.add("has-demo");
          r.onclick = () => win?.select(first);
        });
      },
      onGo: () => {
        this.holding = false;
        this.cardOpen = null;
        win?.dispose();
        markSeen(keys);
        audio.sfx("uiClick");
        if (hint && settings().gameplay.hints) hud.hint(hint, 9000);
        // The page eases from the opening view in to play (play3.ts).
        dispatchEvent(new Event("driftlings:intro-go"));
      },
    });
  }

  /**
   * "How it works", over whatever is open (the game pauses under it). `at`: the lesson to open
   * at. The level's own skills and mechanics are open in it, met before or not. `after`: what
   * happens when it closes.
   */
  showLibrary(at?: Thing | Skill, after?: () => void) {
    if (this.libraryOpen || this.settingsOpen) return;
    const h = this.h;
    const was = h.paused;
    h.paused = true;
    audio.sfx("uiClick");
    this.libraryOpen = openLibrary({
      teacher: h.teacher, at: at as Thing | undefined, open: new Set(lessonsOf(h.spec).map((l) => l.id)),
      onClose: () => {
        this.libraryOpen = null;
        h.paused = was;
        after?.();
      },
    });
  }

  /** Escape, or the window losing focus: pause with a menu. */
  showPause() {
    const h = this.h;
    if (this.cardOpen || this.settingsOpen || this.libraryOpen || h.sim.finished) return;
    const was = h.paused;
    h.paused = true;
    const done = (f?: () => void) => () => {
      this.cardOpen = null;
      h.paused = was;
      f?.();
    };
    this.cardOpen = pauseCard({
      resume: done(() => (h.paused = false)),
      restart: done(() => h.start()),
      settings: done(() => this.showSettings()),
      // "How it works" in the pause menu's place, and the pause menu back after it.
      how: done(() => this.showLibrary(undefined, () => this.showPause())),
      galaxy: () => h.exit(),
    });
  }

  /** Close whatever is open (the session is going). */
  closeAll() {
    this.libraryOpen?.();
    this.libraryOpen = null;
    this.cardOpen?.();
    this.cardOpen = null;
    this.settingsOpen?.();
    this.settingsOpen = null;
    this.holding = false;
  }
}
