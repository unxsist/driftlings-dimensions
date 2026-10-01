/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { SIM_VERSION, decodeReplay, encodeReplay, replayLimits, score3, verifyReplay } from "@driftlings/pathsim";
import { CAMPAIGN3, compile, parseSpec, runPlan } from "../src";

const load = (n: string) => compile(parseSpec(readFileSync(new URL(`../levels/${n}.level.json5`, import.meta.url), "utf8")));

describe("campaign replays", () => {
  for (const name of CAMPAIGN3) {
    it(`${name}: its solution, recorded and verified, scores exactly as played`, () => {
      const c = load(name);
      const { sim, inputs } = runPlan(c, c.spec.solution ?? []);
      const sc = score3(c.level, sim.stats, sim.tick, sim.skills);
      const text = encodeReplay({ v: SIM_VERSION, seed: 1, ticks: sim.tick, inputs });
      const v = verifyReplay(c.level, decodeReplay(text, replayLimits(c.level)));
      expect(v.hash).toBe(sim.hash());
      expect(v.ticks).toBe(sim.tick);
      expect(v.stats).toEqual(sim.stats);
      expect(v.score).toBe(sc.total);
      expect(v.stars).toBe(sc.stars);
      expect(v.passed).toBe(true);
      expect(v.stars).toBe(3);
    });
  }
});
