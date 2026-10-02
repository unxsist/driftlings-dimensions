import type { EdgeKind, Skill } from "@driftlings/pathsim";
import type { EdgeSpec, LevelSpec } from "./spec";

/**
 * Teaching: the things a player learns, what each level shows, and the demo islands that show
 * them (`demos/<key>.demo.json5`).
 *
 * A thing is a skill together with the link it works on (a builder and its bridge gap count as
 * one), or a mechanic that stands alone (a drop, a float-stone lift, a mine cart…). The campaign
 * introduces at most two new things per level (see `teaching.test.ts`).
 */
export const THINGS = [
  "guide", "drop", "builder", "floater", "climber", "basher", "crumble", "gate", "wisp", "stone-lift",
  "bomber", "digger", "cart", "prism", "rune", "gust", "kite", "lantern", "bounce",
  // Coral Cove: the tide stands alone (it matters without any skill); a raft and the lagoons it
  // crosses count as one.
  "tide", "raft",
] as const;
export type Thing = (typeof THINGS)[number];

/** Each skill's thing (the skill and the link it opens or rides count as one). */
const SKILL_THING: Record<Skill, Thing> = {
  guide: "guide", builder: "builder", basher: "basher", digger: "digger", floater: "floater", climber: "climber",
  bomber: "bomber", wisp: "wisp", lantern: "lantern", prism: "prism", kite: "kite",
  raft: "raft",
};

/** Each link's thing (walks are nothing to learn; lifts depend on what powers them). */
const KIND_THING: Partial<Record<EdgeKind, Thing>> = {
  bridge: "builder", tunnel: "basher", dig: "digger", blast: "bomber", climb: "climber", spirit: "lantern", updraft: "kite",
  door: "prism", drop: "drop", bounce: "bounce", cart: "cart", gust: "gust", crumble: "crumble", gate: "gate", rune: "rune",
  tide: "tide", lagoon: "raft",
};

/** What one path teaches: a lift is a float stone's, the light's (powered) or a wisp's. */
function edgeThings(e: EdgeSpec): Thing[] {
  const kind = e.kind ?? "walk";
  const out: Thing[] = [];
  if (kind === "lift") out.push(e.power !== undefined ? "prism" : e.stone ? "stone-lift" : "wisp");
  else if (KIND_THING[kind]) out.push(KIND_THING[kind]!);
  // A rune (or anything) powered by the light needs the light understood too.
  if (e.power !== undefined) out.push("prism");
  return out;
}

/** Every thing a level asks the player to understand, in teaching order. */
export function thingsOf(spec: LevelSpec): Thing[] {
  const has = new Set<Thing>();
  for (const [k, n] of Object.entries(spec.skills ?? {})) if ((n ?? 0) > 0 && k in SKILL_THING) has.add(SKILL_THING[k as Skill]);
  for (const e of spec.edges ?? []) for (const t of edgeThings(e)) has.add(t);
  if (spec.light && (spec.light.sources.length || spec.light.lanes.length)) has.add("prism");
  return THINGS.filter((t) => has.has(t));
}

/** Walking levels in play order: what each one shows for the first time. */
export function introductions(specs: LevelSpec[]): Thing[][] {
  const seen = new Set<Thing>();
  return specs.map((s) => {
    const fresh = thingsOf(s).filter((t) => !seen.has(t));
    for (const t of fresh) seen.add(t);
    return fresh;
  });
}

/** The demo islands (file names under demos/, without `.demo.json5`), one per skill and mechanic. */
export const DEMOS = [
  "guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern", "prism", "kite",
  "drop", "stone-lift", "bounce", "cart", "gust", "crumble", "gate", "door", "rune", "spirit", "updraft",
  "tide", "raft",
] as const;
export type DemoKey = (typeof DEMOS)[number];

/** The demos that show each thing (a skill first, then the link it works on). */
export const THING_DEMOS: Record<Thing, DemoKey[]> = {
  guide: ["guide"], drop: ["drop"], builder: ["builder"], floater: ["floater"], climber: ["climber"], basher: ["basher"],
  crumble: ["crumble"], gate: ["gate"], wisp: ["wisp"], "stone-lift": ["stone-lift"], bomber: ["bomber"], digger: ["digger"],
  cart: ["cart"], prism: ["prism", "door"], rune: ["rune"], gust: ["gust"], kite: ["kite", "updraft"], lantern: ["lantern", "spirit"],
  bounce: ["bounce"],
  tide: ["tide"], raft: ["raft"],
};

/** A demo's file name under demos/. */
export const demoFile = (key: DemoKey) => `${key}.demo.json5`;
