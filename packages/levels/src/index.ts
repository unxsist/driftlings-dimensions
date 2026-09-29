import type { Level } from "@lr/sim";
import { MEADOW, type LevelDef } from "./meadow";
import { CLOCKWORK, GARDEN, MIRROR, SECRET, STORM, TWISTS, VOID } from "./worlds2";

export { runSolution, RuleDriver, type Rule, type Solution } from "./script";
export type { LevelDef } from "./meadow";
export { slab } from "./shapes";

export interface WorldInfo {
  id: string;
  name: string;
  blurb: string;
  /** Hue anchor for the constellation and UI accents. */
  accent: string;
}

export const WORLDS: WorldInfo[] = [
  { id: "meadow", name: "Meadow", blurb: "Where every lemming learns to walk.", accent: "#8fcf9a" },
  { id: "clockwork", name: "Clockwork", blurb: "Inside the great pocket watch, down is negotiable.", accent: "#d9a45b" },
  { id: "mirror", name: "Mirror Realm", blurb: "Two worlds, one reflection.", accent: "#a58be0" },
  { id: "garden", name: "Impossible Garden", blurb: "Paths that only exist if you look just right.", accent: "#f2c6d4" },
  { id: "storm", name: "Storm Isles", blurb: "The sky and the sea both have opinions.", accent: "#6fb3c4" },
  { id: "void", name: "The Void", blurb: "Ink, silence, and the last light.", accent: "#e6e2d6" },
];

export const LEVEL_DEFS: LevelDef[] = [...MEADOW, ...CLOCKWORK, ...MIRROR, ...GARDEN, ...STORM, ...VOID, ...SECRET, ...TWISTS];
const byId = new Map(LEVEL_DEFS.map((d) => [d.level.id, d]));

export function getLevel(id: string): Level | undefined {
  return byId.get(id)?.level;
}

export function getLevelDef(id: string): LevelDef | undefined {
  return byId.get(id);
}

/**
 * The branching constellation. A node unlocks when ANY of its `after` nodes is cleared
 * and the player has at least `stars` total stars. Secret nodes also need a secret exit.
 */
export interface ConstellationNode {
  id: string;
  pos: [number, number, number];
  after: string[];
  stars?: number;
  secret?: boolean;
}

export const CONSTELLATION: ConstellationNode[] = [
  // Meadow: a gentle S-curve.
  { id: "meadow-1", pos: [0, 0, 0], after: [] },
  { id: "meadow-2", pos: [4, 0.5, -2], after: ["meadow-1"] },
  { id: "meadow-3", pos: [8, 0, -1], after: ["meadow-2"] },
  { id: "meadow-4", pos: [11, 0.5, -5], after: ["meadow-3"] },
  { id: "meadow-5", pos: [12, -0.5, 3], after: ["meadow-3"] },
  { id: "meadow-6", pos: [15, 0.5, -6], after: ["meadow-4"] },
  { id: "meadow-7", pos: [16, 0, 5], after: ["meadow-5"] },
  { id: "meadow-8", pos: [19, 0, -1], after: ["meadow-6", "meadow-7"] },
  { id: "meadow-9", pos: [23, 0.5, 1], after: ["meadow-8"] },
  { id: "meadow-10", pos: [27, 0, -1], after: ["meadow-9"] },
  { id: "secret-1", pos: [28, 3, -6], after: ["meadow-10"], secret: true },
  // Clockwork: north branch.
  { id: "clock-1", pos: [24, 0, -11], after: ["meadow-8"], stars: 14 },
  { id: "clock-2", pos: [29, 0.5, -14], after: ["clock-1"] },
  { id: "clock-3", pos: [34, 0, -16], after: ["clock-2"] },
  // Mirror Realm: south branch.
  { id: "mirror-1", pos: [22, 0, 10], after: ["meadow-7"], stars: 12 },
  { id: "mirror-2", pos: [27, 0.5, 13], after: ["mirror-1"] },
  // Impossible Garden: straight ahead.
  { id: "garden-1", pos: [33, 0.5, 2], after: ["meadow-10"], stars: 18 },
  { id: "garden-2", pos: [37, 0, 5], after: ["garden-1"] },
  { id: "garden-3", pos: [41, 0.5, 8], after: ["garden-2"] },
  // Storm Isles: where the branches meet.
  { id: "storm-1", pos: [42, 0, -8], after: ["clock-2", "garden-2"], stars: 24 },
  { id: "storm-2", pos: [46, 0.5, -5], after: ["storm-1"] },
  { id: "storm-3", pos: [49, 0, -10], after: ["storm-2"] },
  // The Void: the end of the line.
  { id: "void-1", pos: [55, 1, 0], after: ["storm-2", "mirror-2"], stars: 30 },
];

// ─── Daily challenge: a campaign level remixed by seeded mutators ──────────

export interface Mutator {
  id: string;
  name: string;
  desc: string;
  apply(l: Level): Level;
}

export const MUTATORS: Mutator[] = [
  { id: "swarm", name: "Swarm", desc: "Twice the lemmings, twice as fast.", apply: (l) => ({ ...l, lemmings: l.lemmings * 2, saveQuota: l.saveQuota * 2, releaseInterval: Math.max(20, l.releaseInterval >> 1) }) },
  { id: "scarce", name: "Scarcity", desc: "One less of every skill (min 1).", apply: (l) => ({ ...l, skills: Object.fromEntries(Object.entries(l.skills).map(([k, n]) => [k, Math.max(1, (n ?? 0) - 1)])) }) },
  { id: "rush", name: "Rush Hour", desc: "Par time is 30% tighter.", apply: (l) => ({ ...l, parTime: Math.round(l.parTime * 0.7) }) },
  { id: "generous", name: "Generous", desc: "+2 of every skill, but quota +2.", apply: (l) => ({ ...l, saveQuota: Math.min(l.lemmings, l.saveQuota + 2), skills: Object.fromEntries(Object.entries(l.skills).map(([k, n]) => [k, (n ?? 0) + 2])) }) },
  { id: "patient", name: "Slow Trickle", desc: "Lemmings arrive twice as slowly.", apply: (l) => ({ ...l, releaseInterval: l.releaseInterval * 2, timeLimit: l.timeLimit * 2 }) },
];

export function dayNumber(date = new Date()): number {
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000);
}

export function dailyChallenge(day = dayNumber()): { level: Level; mutators: Mutator[]; day: number } {
  let h = (day * 2654435761) >>> 0;
  const rnd = () => ((h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296);
  const pool = LEVEL_DEFS.filter((d) => !d.level.id.startsWith("secret") && d.level.id !== "meadow-1");
  const base = pool[Math.floor(rnd() * pool.length)]!.level;
  const a = MUTATORS[Math.floor(rnd() * MUTATORS.length)]!;
  let b = MUTATORS[Math.floor(rnd() * MUTATORS.length)]!;
  if (b === a) b = MUTATORS[(MUTATORS.indexOf(a) + 1) % MUTATORS.length]!;
  let level = { ...base };
  for (const m of [a, b]) level = m.apply(level);
  level = { ...level, id: `daily-${day}`, name: `Daily: ${base.name}`, lemmings: Math.min(level.lemmings, 200) };
  return { level, mutators: [a, b], day };
}

export const ALL_LEVELS: Level[] = LEVEL_DEFS.map((d) => d.level);
