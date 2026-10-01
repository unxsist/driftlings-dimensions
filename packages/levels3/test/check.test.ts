/// <reference types="node" />
// A level designer's bench: CHECK=name[,name] pnpm vitest run packages/levels3/test/check.test.ts
// prints how a level plays left alone and with its reference solution (skipped otherwise).
import { describe, it } from "vitest";
import { readFileSync } from "node:fs";
import { score3 } from "@driftlings/pathsim";
import { generate, parseSpec, runPlan } from "../src";

const names = (process.env.CHECK ?? "").split(",").filter(Boolean);
describe.skipIf(!names.length)("check", () => {
  for (const name of names) {
    it(name, () => {
      const g = generate(parseSpec(readFileSync(new URL(`../levels/${name}.level.json5`, import.meta.url), "utf8")));
      const L = g.level;
      const idle = runPlan(g.compiled, []).sim;
      const { sim } = runPlan(g.compiled, g.spec.solution ?? []);
      const sc = score3(L, sim.stats, sim.tick, sim.skills);
      const isc = score3(L, idle.stats, idle.tick, idle.skills);
      console.log(`\n== ${name} (${L.driftlings} driftlings, quota ${L.saveQuota}, ${L.edges.length} edges, island ${g.terrain.size[0]}×${g.terrain.size[2]})`);
      console.log(`  idle:     saved ${idle.stats.saved}, dead ${idle.stats.dead}, ticks ${idle.tick}, score ${isc.total}`);
      console.log(`  solution: saved ${sim.stats.saved}, dead ${sim.stats.dead}, ${Math.round(sim.tick / 60)} s (par ${Math.round(L.parTime / 60)}), links ${sim.stats.linksOpened}, routes ${sim.stats.routes}, score ${sc.total}, stars ${sc.stars} (${L.stars.join("/")})`);
      console.log(`  lines: ${sc.lines.map((l) => `${l.label} ${l.points}`).join(" · ")}`);
      const where: Record<number, number> = {};
      for (let i = 0; i < sim.stats.spawned; i++) if (sim.lem.state[i] !== 11) where[sim.lem.edge[i]!] = (where[sim.lem.edge[i]!] ?? 0) + 1;
      console.log(`  unsaved by edge: ${Object.entries(where).map(([e, n]) => `${g.compiled.edges[+e]!.name}:${n}`).join(" ")}`);
    });
  }
});
