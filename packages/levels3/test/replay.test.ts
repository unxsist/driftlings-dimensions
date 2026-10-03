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
      expect(v.complete).toBe(true);
    });
  }

  // A replay cut off before the level is over (the last Driftlings still strolling home) scores a
  // little more, so it must never pass for a whole run: on a meadow level and a cove level alike.
  for (const name of ["first-steps", "cove-low-tide"] as const) {
    it(`${name}: its solution cut short, or run on past the end, isn't a whole run`, () => {
      const c = load(name);
      const { sim, inputs } = runPlan(c, c.spec.solution ?? []);
      const at = (ticks: number) => verifyReplay(c.level, decodeReplay(encodeReplay({ v: SIM_VERSION, seed: 1, ticks, inputs }), replayLimits(c.level)));
      const whole = at(sim.tick);
      expect(whole.complete).toBe(true);
      const cut = at(Math.max(...sim.stats.exitTicks) + 1);
      expect(cut).toMatchObject({ complete: false, saved: whole.saved, passed: true });
      expect(cut.score).toBeGreaterThan(whole.score);
      expect(at(sim.tick + 1)).toMatchObject({ complete: false, ticks: sim.tick });
    });
  }
});
