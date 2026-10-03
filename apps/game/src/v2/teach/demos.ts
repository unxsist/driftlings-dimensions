import type { Skill } from "@driftlings/pathsim";
import { CAMPAIGN3, THINGS, THING_DEMOS, parseSpec, thingsOf, type DemoKey, type DemoSpec, type LevelSpec, type Thing } from "@driftlings/levels3";
import { plain, type FeltColor } from "../ui/kit";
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
  /** A mechanic's line icon on its felt dot (SVG markup). */
  icon?: string;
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

/** Line icons for the mechanics, stitched in cream on their felt dots. */
const MECH_ICON: Partial<Record<Thing, string>> = {
  drop: '<path d="M3 7h8v13"/><path d="M16.5 6v10m-3.2-3.2 3.2 3.2 3.2-3.2"/>',
  crumble: '<path d="M2.5 10h7.5l-1 2.2"/><path d="M14 10h7.5"/><path d="M11.5 15l.8 2.6M15.5 13.6l1 1.8M8.3 16.5l-.8 2.8"/>',
  gate: '<path d="M4.5 20V7.5M19.5 20V7.5"/><path d="M4.5 11h15M4.5 16h15M9.5 11v5M14.5 11v5"/>',
  "stone-lift": '<path d="M5 17.5h14l-2.2 3H7.2z"/><path d="M12 13.5V4m-3.2 3.2L12 4l3.2 3.2"/>',
  cart: '<path d="M3.5 8.5h17l-2.3 7.5H5.8z"/><circle cx="8.5" cy="19" r="1.7"/><circle cx="15.5" cy="19" r="1.7"/>',
  rune: '<circle cx="12" cy="12" r="8"/><path d="M12 7.6c2.6 0 4.4 1.8 4.4 4.3s-2 3.9-4.3 3.9-3.3-1.4-3.3-3 1.1-2.4 2.6-2.4"/>',
  gust: '<path d="M3 9h10.5a2.8 2.8 0 1 0-2.8-2.8"/><path d="M3 13.5h14.5a2.8 2.8 0 1 1-2.8 2.8"/><path d="M3 18h6"/>',
  bounce: '<path d="M3 20h18"/><path d="M4.5 17c1.6-9 5.4-9 7.5 0 2.1-9 5.9-9 7.5 0"/>',
  // Coral Cove: a sandbar with the sea lapping over it.
  tide: '<path d="M3 13.5c3-2 6 2 9 0s6-2 9 0"/><path d="M3 18c3-2 6 2 9 0s6-2 9 0"/><path d="M6 9.5c2-2.4 10-2.4 12 0"/>',
};

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const isSkill = (t: Thing): t is Thing & Skill => t in WHAT;

export function lessonOf(thing: Thing): Lesson {
  const demos = THING_DEMOS[thing].filter(hasDemo);
  if (isSkill(thing)) return { thing, id: `skill:${thing}`, skill: thing, name: cap(SKILL_NAME[thing]), text: WHAT[thing] + ".", demos };
  const kind = MECH_KIND[thing] ?? thing;
  const m = MECH[kind] ?? MORE[thing];
  const icon = MECH_ICON[thing] ? plain(MECH_ICON[thing]!, "#fffaf0", 2.3) : undefined;
  return { thing, id: `mech:${kind}`, color: m?.color ?? "sky", icon, name: m?.name ?? cap(thing), text: m?.text ?? "", demos };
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
