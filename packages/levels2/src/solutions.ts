import { LState, Sim2, type Input, type Level2, type Skill } from "@lr/sim2";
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
        if (used.has(`${i}:${k}`) || sim.lem.state[i] !== LState.WALK) continue;
        if (r.flag !== undefined && (sim.lem.flags[i]! & r.flag) !== r.flag) continue;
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
  { skill: "blocker", near: [26.7, 11], r: 0.7, flag: 8 },
  { skill: "blocker", near: [27.1, 27], r: 0.7, flag: 8 },
];

/** One bomber, lit so the fuse runs out right beside the boulder. */
export const TUMBLEDOWN_HOLLOW_SOLUTION: Rule2[] = [{ skill: "bomber", near: [12.6, 20], r: 0.15, heading: 1024 }];

export const MEADOW_BROOK_SOLUTION: Rule2[] = [
  { skill: "builder", near: [22, 29.9], r: 0.2 },
  { skill: "basher", near: [22, 24.85], r: 0.1, heading: 2048 },
];
