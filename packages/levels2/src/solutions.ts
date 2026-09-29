import { LState, Sim2, type Input, type Level2, type Skill } from "@lr/sim2";
import { FORDS, hedgeZ } from "./meadowBrook";
import { HOLLOW } from "./tumbledownHollow";
import { TOPSY } from "./topsyIsle";
import { headingOf } from "./levels";
import type { DensityField } from "@lr/field";

/** Position-triggered solution scripts: "the first lemming near P (facing H) gets skill S". */
export interface Rule2 {
  skill: Skill;
  near: [number, number];
  r?: number;
  max?: number;
  param?: number;
  heading?: number;
  /** Don't fire before this tick. */
  after?: number;
  /** Only lemmings with these flags set (e.g. 8 = lantern bearers). */
  flag?: number;
  /** Only lemmings in this state (default: walking). */
  state?: LState;
  /** Only lemmings with this gravity (default: any); `heading` is then in that frame. */
  down?: number;
}

export function runRules(level: Level2, field: DensityField, rules: Rule2[], maxTicks = level.timeLimit, spirit: DensityField | null = null, seed = 1) {
  const sim = new Sim2(level, field.clone(), spirit, seed);
  const fired = rules.map(() => 0);
  const used = new Set<string>();
  const log: Input[] = [];
  while (!sim.finished && sim.tick < maxTicks) {
    rules.forEach((r, k) => {
      if (fired[k]! >= (r.max ?? 1) || sim.tick < (r.after ?? 0)) return;
      for (let i = 0; i < sim.stats.spawned; i++) {
        if (used.has(`${i}:${k}`) || sim.lem.state[i] !== (r.state ?? LState.WALK)) continue;
        if (r.flag !== undefined && (sim.lem.flags[i]! & r.flag) !== r.flag) continue;
        if (r.down !== undefined && sim.lem.grav[i] !== r.down) continue;
        // Headings meander a little now: match within ~20°.
        if (r.heading !== undefined && Math.abs(((sim.lem.heading[i]! - r.heading + 6144) & 4095) - 2048) > 230) continue;
        const dx = sim.lem.x[i]! / 1024 - r.near[0], dz = sim.lem.z[i]! / 1024 - r.near[1];
        if (dx * dx + dz * dz > (r.r ?? 0.25) ** 2 || !sim.canAssign(i, r.skill)) continue;
        const inp: Input = { tick: sim.tick, kind: "assign", lemming: i, skill: r.skill, ...(r.param !== undefined ? { param: r.param } : {}) };
        sim.push(inp);
        log.push(inp);
        used.add(`${i}:${k}`);
        fired[k] = fired[k]! + 1;
        break;
      }
    });
    sim.step();
  }
  return { sim, inputs: log };
}

/**
 * Two lantern bearers: each walks out onto a bridge and stops mid-span as a blocker, holding
 * its bridge lit. Everyone else crosses whichever way the fork sends them.
 */
export const LANTERN_MERE_SOLUTION: Rule2[] = [
  { skill: "lantern", near: [22.8, 11], r: 1.6 },
  { skill: "lantern", near: [22.8, 27], r: 1.6 },
  { skill: "blocker", near: [26.9, 11], r: 2, flag: 8 },
  { skill: "blocker", near: [27.1, 27], r: 2, flag: 8 },
];

/**
 * A blocker in the high path's stone gate turns that whole route back. In the gully, once the
 * log has settled in its trench, a hero stands firm against the boulder — and is lit.
 */
export const TUMBLEDOWN_HOLLOW_SOLUTION: Rule2[] = [
  { skill: "blocker", near: [HOLLOW.gate.x, HOLLOW.gate.z], r: 0.5 },
  { skill: "blocker", near: [18.4, 20], r: 0.5, heading: 1024, after: 900 },
  { skill: "bomber", near: [18.4, 20], r: 0.6, state: LState.BLOCK, after: 950 },
];

const headingOfDir = (dx: number, dz: number) => ((Math.round((Math.atan2(dx, dz) / (Math.PI * 2)) * 4096) % 4096) + 4096) % 4096;

/** A builder at each ford mouth, as the first lemming steps into it. */
export const MEADOW_BROOK_SOLUTION: Rule2[] = FORDS.map(([a, b]) => {
  const x = (a + b) / 2;
  // Facing straight across (not someone wandering along the bank past the mouth).
  return { skill: "builder" as const, near: [x, hedgeZ(x, 1) - 0.25] as [number, number], r: 0.65, heading: headingOf(0, hedgeZ(x, -1) - hedgeZ(x, 1)) };
});

/**
 * A blocker in the lookout gap keeps everyone on the path east; underneath, a hero stands
 * against the rootstone ridge and is lit.
 */
export const TOPSY_ISLE_SOLUTION: Rule2[] = [
  { skill: "blocker", near: [TOPSY.southGap.x, 27.8], r: 0.8, down: 0 },
  { skill: "blocker", near: [TOPSY.ridge.x + TOPSY.ridge.half + 0.3, TOPSY.z], r: 0.3, down: 1 },
  { skill: "bomber", near: [TOPSY.ridge.x + TOPSY.ridge.half + 0.3, TOPSY.z], r: 0.6, state: LState.BLOCK, down: 1 },
];
