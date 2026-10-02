import type { Skill } from "@driftlings/pathsim";
import { parseSpec, type LevelSpec } from "@driftlings/levels3";
import type { FeltColor } from "../ui/kit";
import { SKILL_NAME } from "../hud/lanternHud";
import { MECH, WHAT } from "../play/texts";
import { hasSeen } from "../ui/progress";

/**
 * The teaching demos: tiny islands (`packages/levels3/demos/<key>.demo.json5`), one per skill
 * and mechanic, each played by its own solution in a window on the intro card and in "How it
 * works". And the things a player learns, as the cards list them.
 */

/** Every demo island, by key (the dev server reloads when one changes). */
const FILES = import.meta.glob("../../../../../packages/levels3/demos/*.demo.json5", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const TEXTS = new Map(Object.entries(FILES).map(([f, text]) => [f.split("/").pop()!.replace(".demo.json5", ""), text]));

/** How a demo is shown: its caption, camera, whether it loops, and its still frame. */
export interface DemoInfo {
  /** One plain sentence saying what happens. */
  caption: string;
  /** The camera in the rig's terms: yaw, pitch (added to the zoom's own), zoom, and the [x, z] looked at. */
  cam: { yaw: number; pitch: number; zoom: number; focus?: [number, number] };
  loop: boolean;
  /** The tick held as a still frame when motion is reduced (default: the middle of the run). */
  poster?: number;
}

/** A demo island's level, with how it's shown. */
export type DemoSpec = LevelSpec & { demo: DemoInfo };

export const demoKeys = (): string[] => [...TEXTS.keys()].sort();
export const hasDemo = (key: string) => TEXTS.has(key);

/** The demo's text (it's baked and cached by its text, like a level). */
export function demoText(key: string): string {
  const t = TEXTS.get(key);
  if (!t) throw new Error(`no demo "${key}"`);
  return t;
}

export function demoSpec(key: string): DemoSpec {
  const spec = parseSpec(demoText(key)) as DemoSpec;
  spec.demo ??= { caption: spec.name, cam: { yaw: 0.25, pitch: 0.1, zoom: 0.5 }, loop: true };
  return spec;
}

/** Something to learn: a skill, or a mechanic of the paths. */
export interface Lesson {
  /** The progress key it's seen under ("skill:builder", "mech:gust"). */
  id: string;
  skill?: Skill;
  /** A mechanic's felt dot colour. */
  color?: FeltColor;
  name: string;
  /** What it does, in a line. */
  text: string;
  /** Its demos (a skill's own first, then the link it works on), those that exist. */
  demos: string[];
}

/** A mechanic's demos, where its key isn't the mechanic's own name. */
const MECH_DEMOS: Record<string, string[]> = { stone: ["stone-lift"], updraft: ["updraft"] };
/** A skill's demos after its own: the link it opens or rides. */
const SKILL_MORE: Partial<Record<Skill, string[]>> = { prism: ["door"], kite: ["updraft"], lantern: ["spirit"] };

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function skillLesson(s: Skill): Lesson {
  return { id: `skill:${s}`, skill: s, name: cap(SKILL_NAME[s]), text: WHAT[s] + ".", demos: [s, ...(SKILL_MORE[s] ?? [])].filter(hasDemo) };
}

export function mechLesson(kind: string): Lesson | null {
  const m = MECH[kind];
  if (!m) return null;
  return { id: `mech:${kind}`, color: m.color, name: m.name, text: m.text, demos: (MECH_DEMOS[kind] ?? [kind]).filter(hasDemo) };
}

/** Every skill and mechanic, skills first, in the order the campaign meets them. */
export function allLessons(): Lesson[] {
  const skills = (Object.keys(WHAT) as Skill[]).map(skillLesson);
  const mechs = Object.keys(MECH).map(mechLesson).filter((l): l is Lesson => !!l);
  return [...skills, ...mechs];
}

/** Whether the player has met this yet (the intro card marks it). */
export const seen = (l: Lesson) => hasSeen(l.id);
