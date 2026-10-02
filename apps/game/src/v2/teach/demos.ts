import type { Skill } from "@driftlings/pathsim";
import { CAMPAIGN3, THINGS, THING_DEMOS, parseSpec, thingsOf, type DemoKey, type DemoSpec, type LevelSpec, type Thing } from "@driftlings/levels3";
import type { FeltColor } from "../ui/kit";
import { SKILL_NAME } from "../hud/lanternHud";
import { MECH, WHAT } from "../play/texts";
import { hasSeen } from "../ui/progress";
import { levelText } from "../path/levelWorld";

/**
 * The teaching demos: tiny islands (`packages/levels3/demos/<key>.demo.json5`), one per skill
 * and mechanic, each played by its own solution in a window on the intro card and in "How it
 * works". And the lessons: the things a player learns (`THINGS` in @driftlings/levels3), as the
 * cards name and explain them.
 */

/** Every demo island's text, by key (the dev server reloads when one changes). */
const FILES = import.meta.glob("../../../../../packages/levels3/demos/*.demo.json5", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const TEXTS = new Map(Object.entries(FILES).map(([f, text]) => [f.split("/").pop()!.replace(".demo.json5", ""), text]));

export const hasDemo = (key: string) => TEXTS.has(key);

/** The demo's text (it's baked and cached by its text, like a level). */
export function demoText(key: DemoKey): string {
  const t = TEXTS.get(key);
  if (!t) throw new Error(`no demo "${key}"`);
  return t;
}

/** A demo island's level, with how it's shown (a default view if it doesn't say). */
export function demoLevel(key: DemoKey): LevelSpec & { demo: DemoSpec } {
  const spec = parseSpec(demoText(key));
  return { ...spec, demo: spec.demo ?? { caption: spec.name, cam: { yaw: 0.25, pitch: 0.1, zoom: 0.5 }, loop: true } };
}

/** Something to learn: a skill (with the link it works on), or a mechanic of the paths. */
export interface Lesson {
  thing: Thing;
  /** The progress key it's seen under ("skill:builder", "mech:gust"). */
  id: string;
  skill?: Skill;
  /** A mechanic's felt dot colour. */
  color?: FeltColor;
  name: string;
  /** What it does, in a line. */
  text: string;
  /** Its demos (a skill's own first, then the link it works on), those that exist. */
  demos: DemoKey[];
}

/** The mechanics' names in MECH (play/texts.ts), where they differ from the thing's. */
const MECH_KIND: Partial<Record<Thing, string>> = { "stone-lift": "stone" };
/** Mechanics MECH doesn't describe (yet). */
const MORE: Partial<Record<Thing, { color: FeltColor; name: string; text: string }>> = {
  drop: { color: "rose", name: "Cliffs", text: "a long fall is the end of the road, unless you've an umbrella." },
  rune: { color: "lilac", name: "Teleport runes", text: "step on a lit rune stone and come out at its twin." },
};

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const isSkill = (t: Thing): t is Thing & Skill => t in WHAT;

export function lessonOf(thing: Thing): Lesson {
  const demos = THING_DEMOS[thing].filter(hasDemo);
  if (isSkill(thing)) return { thing, id: `skill:${thing}`, skill: thing, name: cap(SKILL_NAME[thing]), text: WHAT[thing] + ".", demos };
  const kind = MECH_KIND[thing] ?? thing;
  const m = MECH[kind] ?? MORE[thing];
  return { thing, id: `mech:${kind}`, color: m?.color ?? "sky", name: m?.name ?? cap(thing), text: m?.text ?? "", demos };
}

/** What a level asks the player to understand, as lessons, in teaching order. */
export const lessonsOf = (spec: LevelSpec): Lesson[] => thingsOf(spec).map(lessonOf);

/** Every lesson, in the order the campaign first shows them (then any it doesn't yet). */
export function allLessons(): Lesson[] {
  const order: Thing[] = [];
  for (const name of CAMPAIGN3) {
    const text = levelFile(name);
    if (text) for (const t of thingsOf(parseSpec(text))) if (!order.includes(t)) order.push(t);
  }
  for (const t of THINGS) if (!order.includes(t)) order.push(t);
  return order.map(lessonOf);
}
const levelFile = (name: string) => {
  try {
    return levelText(name);
  } catch {
    return null;
  }
};

/** Whether the player has met this yet (the intro card marks it). */
export const seen = (l: Lesson) => hasSeen(l.id);
