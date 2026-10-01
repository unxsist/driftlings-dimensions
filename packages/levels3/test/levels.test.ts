/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { score3 } from "@driftlings/pathsim";
import { CAMPAIGN3, generate, parseSpec, runPlan } from "../src";

const load = (n: string) => generate(parseSpec(readFileSync(new URL(`../levels/${n}.level.json5`, import.meta.url), "utf8")));

describe("campaign levels", () => {
  for (const name of CAMPAIGN3) {
    it(`${name}: lost if you do nothing, three stars with the reference solution`, () => {
      const g = load(name);
      const idle = runPlan(g.compiled, []).sim;
      expect(idle.stats.saved).toBeLessThan(g.level.saveQuota);
      const { sim } = runPlan(g.compiled, g.spec.solution ?? []);
      const sc = score3(g.level, sim.stats, sim.tick, sim.skills);
      expect(sim.stats.saved).toBeGreaterThanOrEqual(g.level.saveQuota);
      expect(sc.stars).toBe(3);
    });
  }
});
