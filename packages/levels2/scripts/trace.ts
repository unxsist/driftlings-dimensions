import { deserializeField } from "@lr/field";
import { Sim2, LState, type Input } from "@lr/sim2";
import { readFileSync } from "node:fs";
import { MEADOW_BROOK } from "../src/levels";

export type Rule = { skill: Input extends { skill: infer S } ? S : never; near: [number, number]; r?: number; max?: number; param?: number; heading?: number };
export function run(rules: Rule[], opts: { trace?: number; ticks?: number } = {}) {
  const field = deserializeField(readFileSync(new URL("../baked/meadow-brook.field.gz", import.meta.url)));
  const sim = new Sim2(MEADOW_BROOK, field);
  const fired = rules.map(() => 0);
  const used = new Set<string>();
  const log: Input[] = [];
  while (!sim.finished && sim.tick < (opts.ticks ?? MEADOW_BROOK.timeLimit)) {
    rules.forEach((r, k) => {
      if (fired[k]! >= (r.max ?? 1)) return;
      for (let i = 0; i < sim.stats.spawned; i++) {
        if (used.has(`${i}:${k}`) || sim.lem.state[i] !== LState.WALK) continue;
        if (r.heading !== undefined && sim.lem.heading[i] !== r.heading) continue;
        const dx = sim.lem.x[i]! / 1024 - r.near[0], dz = sim.lem.z[i]! / 1024 - r.near[1];
        if (Math.hypot(dx, dz) > (r.r ?? 0.25) || !sim.canAssign(i, r.skill)) continue;
        const inp: Input = { tick: sim.tick, kind: "assign", lemming: i, skill: r.skill, ...(r.param !== undefined ? { param: r.param } : {}) };
        sim.push(inp); log.push(inp); used.add(`${i}:${k}`); fired[k]!++;
        break;
      }
    });
    sim.step();
    if (opts.trace !== undefined && sim.tick % 30 === 0 && opts.trace < sim.stats.spawned) {
      const i = opts.trace, L = sim.lem;
      console.log(sim.tick, "st", L.state[i], "pos", (L.x[i]! / 1024).toFixed(2), (L.y[i]! / 1024).toFixed(2), (L.z[i]! / 1024).toFixed(2), "h", L.heading[i]);
    }
  }
  const causes = Array.from({ length: sim.stats.spawned }, (_, i) => sim.lem.state[i] === LState.DEAD ? sim.lem.cause[i] : sim.lem.state[i] === LState.SAVED ? "S" : "st" + sim.lem.state[i]);
  return { sim, log, summary: `saved ${sim.stats.saved}/${MEADOW_BROOK.lemmings} (quota ${MEADOW_BROOK.saveQuota}) dead ${sim.stats.dead} ticks ${sim.tick} [${causes.join(" ")}]` };
}

if (import.meta.main) {
  const t0 = performance.now();
  const r = run([], { trace: 0, ticks: 60 * 40 });
  console.log(r.summary, Math.round(performance.now() - t0), "ms");
}
