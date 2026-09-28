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

/** Incremental rule evaluation: call `inputsFor(sim)` once per tick before stepping. */
export class RuleDriver {
  private fired: number[];
  private used = new Set<number>();
  private pending: Input[];
  constructor(private sol: Solution) {
    this.fired = sol.rules.map(() => 0);
    this.pending = [...(sol.inputs ?? [])].sort((a, b) => a.tick - b.tick);
  }

  inputsFor(sim: Simulation): Input[] {
    const out: Input[] = [];
    while (this.pending.length && this.pending[0]!.tick <= sim.tick) out.push({ ...this.pending.shift()!, tick: sim.tick });
    const L = sim.lem;
    this.sol.rules.forEach((r, k) => {
      if (this.fired[k]! >= (r.max ?? 1)) return;
      for (let i = 0; i < sim.stats.spawned; i++) {
        if (this.used.has(i * 64 + k)) continue;
        if (L.x[i] !== r.at[0] || L.y[i] !== r.at[1] || L.z[i] !== r.at[2]) continue;
        if (L.state[i] !== (r.state ?? LState.WALK)) continue;
        if (r.facing !== undefined && L.facing[i] !== r.facing) continue;
        if (!sim.canAssign(i, r.skill)) continue;
        out.push({ tick: sim.tick, kind: "assign", lemming: i, skill: r.skill, ...(r.param !== undefined ? { param: r.param } : {}) });
        this.used.add(i * 64 + k);
        this.fired[k] = this.fired[k]! + 1;
        break;
      }
    });
    return out;
  }
}

export function runSolution(level: Level, sol: Solution, maxTicks = level.timeLimit): { sim: Simulation; inputs: Input[] } {
  const sim = new Simulation(level);
  const driver = new RuleDriver(sol);
  const log: Input[] = [];
  while (!sim.finished && sim.tick < maxTicks) {
    for (const inp of driver.inputsFor(sim)) {
      sim.push(inp);
      log.push(inp);
    }
    sim.step();
  }
  return { sim, inputs: log };
}
