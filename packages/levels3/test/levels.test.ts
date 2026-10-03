/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { score3 } from "@driftlings/pathsim";
import { CAMPAIGN3, generate, parseSpec, runPlan, type PlanStep } from "../src";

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

describe("Coral Cove", () => {
  const stars = (name: string, steps: PlanStep[], seed = 1) => {
    const g = load(name);
    const { sim } = runPlan(g.compiled, steps, seed);
    return { saved: sim.stats.saved, stars: score3(g.level, sim.stats, sim.tick, sim.skills).stars };
  };

  // The tides make walking speed (set by the seed) matter: a reference solution that only just
  // catches a low tide on one seed misses it on the next. The game plays seed 1, but a solution
  // that earns its stars on any seed is one that leaves room for the level to change a little.
  for (const name of CAMPAIGN3.filter((n) => n.startsWith("cove-"))) {
    it(`${name}: the reference solution earns three stars on seeds 1–20`, () => {
      const g = load(name);
      for (let seed = 1; seed <= 20; seed++) expect(stars(name, g.spec.solution ?? [], seed), `seed ${seed}`).toMatchObject({ stars: 3 });
    });
  }

  it("cove-coral-crown: the head guide and the bridge alone save nobody; one sandbar alone doesn't earn three stars", () => {
    const head: PlanStep = { driftling: 0, post: "head", point: "stairs" }, builder: PlanStep = { driftling: 1, skill: "builder" };
    expect(stars("cove-coral-crown", [head]).saved).toBe(0);
    expect(stars("cove-coral-crown", [head, builder]).saved).toBe(0);
    for (const shore of ["shoreW", "shoreS"]) {
      const one = stars("cove-coral-crown", [head, { driftling: 0, post: "beach", point: shore }, builder, { driftling: 0, release: true, after: { tick: 2600 } }, { driftling: 1, release: true, after: { tick: 4000 } }]);
      expect(one.saved, shore).toBeGreaterThanOrEqual(13);
      expect(one.stars, shore).toBeLessThan(3);
    }
  });

  it("cove-low-water-blast: no guide to keep a bomber by the wall; a fuse lit without the tide in mind goes off in the wrong place", () => {
    const g = load("cove-low-water-blast");
    expect(g.level.skills.guide ?? 0).toBe(0);
    // Lit as the first Driftling reaches the shore, while the bar is still under water.
    expect(stars("cove-low-water-blast", [{ driftling: 0, skill: "bomber", after: { tick: 500 } }]).saved).toBeLessThan(g.level.saveQuota);
  });
});
