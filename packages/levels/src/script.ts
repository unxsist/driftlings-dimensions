import { LState, Simulation, type Dir, type Input, type Level, type Pos, type Skill } from "@lr/sim";

/**
 * Condition-based solution scripts: "the first N lemmings that reach cell P get skill S".
 * Running a script produces a plain input log, i.e. a real replay. Used for the golden
 * solvability tests and for the self-playing title-screen diorama.
 */
export interface Rule {
  skill: Skill;
  at: Pos;
  facing?: Dir;
  param?: number;
  /** How many lemmings this rule may fire for (default 1). */
  max?: number;
  /** Only lemmings in this state (default WALK). */
  state?: LState;
}

export interface Solution {
  rules: Rule[];
  inputs?: Input[];
}

export function runSolution(level: Level, sol: Solution, maxTicks = level.timeLimit): { sim: Simulation; inputs: Input[] } {
  const sim = new Simulation(level);
  const fired = sol.rules.map(() => 0);
  const used = new Set<number>();
  const log: Input[] = [];
  const pending = [...(sol.inputs ?? [])].sort((a, b) => a.tick - b.tick);
  while (!sim.finished && sim.tick < maxTicks) {
    while (pending.length && pending[0]!.tick <= sim.tick) {
      const inp = pending.shift()!;
      sim.push(inp);
      log.push(inp);
    }
    const L = sim.lem;
    sol.rules.forEach((r, k) => {
      if (fired[k]! >= (r.max ?? 1)) return;
      for (let i = 0; i < sim.stats.spawned; i++) {
        if (used.has(i * 64 + k)) continue;
        if (L.x[i] !== r.at[0] || L.y[i] !== r.at[1] || L.z[i] !== r.at[2]) continue;
        if (L.state[i] !== (r.state ?? LState.WALK)) continue;
        if (r.facing !== undefined && L.facing[i] !== r.facing) continue;
        if (!sim.canAssign(i, r.skill)) continue;
        const inp: Input = { tick: sim.tick, kind: "assign", lemming: i, skill: r.skill, ...(r.param !== undefined ? { param: r.param } : {}) };
        sim.push(inp);
        log.push(inp);
        used.add(i * 64 + k);
        fired[k] = fired[k]! + 1;
        break;
      }
    });
    sim.step();
  }
  return { sim, inputs: log };
}
