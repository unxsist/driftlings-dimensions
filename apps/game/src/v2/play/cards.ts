import type { PathLevel, PathSim, Skill } from "@driftlings/pathsim";
import { parseSpec, type LevelSpec } from "@driftlings/levels3";
import { introCard, pauseCard, type NewThing } from "../hud/cards";
import { SKILL_NAME, type LanternHud } from "../hud/lanternHud";
import { openSettings } from "../ui/settingsPanel";
import { settings } from "../ui/settings";
import { hasSeen, markSeen } from "../ui/progress";
import { audio } from "../audio";
import { levelNames, levelText } from "../path/levelWorld";
import { MECH, STORY, WHAT, WORLD_NAME } from "./texts";

/** What the cards need from the session they sit over. */
export interface CardHost {
  paused: boolean;
  readonly sim: PathSim;
  readonly level: PathLevel;
  readonly spec: LevelSpec;
  /** The level's key (its place in the campaign gives the card its number). */
  readonly key: string;
  readonly hud: LanternHud;
  /** Start the level again. */
  start(): void;
  /** Leave (the galaxy, or back to editing). */
  exit(): void;
}

/**
 * The cards over a level: the intro (the Driftlings wait for it), the pause menu (Escape, or the
 * window losing focus) and the settings board, over a paused game.
 */
export class Cards {
  /** Closes the settings board, while it's open. */
  settingsOpen: (() => void) | null = null;
  /** Closes the pause menu or intro card that's open, if any. */
  cardOpen: (() => void) | null = null;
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

  /** The level's intro: where it is, what to do, and what's new to the player. */
  showIntro() {
    const { level, spec, key, hud } = this.h;
    const fresh: NewThing[] = [], keys: string[] = [];
    for (const s of Object.keys(level.skills) as Skill[]) {
      if (hasSeen(`skill:${s}`)) continue;
      fresh.push({ skill: s, name: SKILL_NAME[s][0]!.toUpperCase() + SKILL_NAME[s].slice(1), text: WHAT[s] + "." });
      keys.push(`skill:${s}`);
    }
    const kinds = new Set<string>(level.light ? ["light"] : []);
    for (const e of level.edges) kinds.add(e.kind === "lift" && e.stone ? "stone" : e.kind);
    for (const k of kinds) {
      const m = MECH[k];
      if (!m || hasSeen(`mech:${k}`)) continue;
      fresh.push(m);
      keys.push(`mech:${k}`);
    }
    const story = hasSeen(`world:${spec.world}`) ? undefined : STORY[spec.world];
    keys.push(`world:${spec.world}`);
    const inWorld = levelNames().filter((n) => parseSpec(levelText(n)).world === spec.world);
    const n = Math.max(1, inWorld.indexOf(key) + 1);
    const par = Math.round(level.parTime / 60);
    this.holding = true;
    this.cardOpen = introCard({
      world: WORLD_NAME[spec.world] ?? spec.world, n, name: level.name, total: level.driftlings, quota: level.saveQuota,
      par: `${Math.floor(par / 60)}:${String(par % 60).padStart(2, "0")}`, hint: level.hint, story, fresh,
      onGo: () => {
        this.holding = false;
        this.cardOpen = null;
        markSeen(keys);
        audio.sfx("uiClick");
        if (level.hint && settings().gameplay.hints) hud.hint(level.hint, 9000);
      },
    });
  }

  /** Escape, or the window losing focus: pause with a menu. */
  showPause() {
    const h = this.h;
    if (this.cardOpen || this.settingsOpen || h.sim.finished) return;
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
      galaxy: () => h.exit(),
    });
  }

  /** Close whatever is open (the session is going). */
  closeAll() {
    this.cardOpen?.();
    this.cardOpen = null;
    this.settingsOpen?.();
    this.settingsOpen = null;
    this.holding = false;
  }
}
