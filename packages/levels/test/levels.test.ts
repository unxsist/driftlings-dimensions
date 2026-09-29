import { describe, expect, it } from "vitest";
import { levelFromJSON, levelToJSON } from "@lr/sim";
import { CONSTELLATION, LEVEL_DEFS, dailyChallenge, getLevel, runSolution } from "../src";

/** Levels that intentionally need no player action (tutorial intro, bonus). */
const FREEBIES = new Set(["meadow-1", "storm-2", "secret-1"]);

describe("campaign", () => {
  for (const def of LEVEL_DEFS) {
    it(`${def.level.id} is solvable with its golden solution`, () => {
      const { sim } = runSolution(def.level, def.solution);
      expect(sim.stats.saved).toBeGreaterThanOrEqual(def.level.saveQuota);
      expect(sim.stats.vipLost).toBe(0);
    });
    if (!FREEBIES.has(def.level.id)) {
      it(`${def.level.id} is not solved by doing nothing`, () => {
        const { sim } = runSolution(def.level, { rules: [] });
        expect(sim.stats.saved).toBeLessThan(def.level.saveQuota);
      });
    }
    it(`${def.level.id} survives JSON round-trip`, () => {
      expect(levelFromJSON(levelToJSON(def.level)).mat).toEqual(def.level.mat);
    });
  }

  it("constellation references only real levels", () => {
    for (const n of CONSTELLATION) {
      expect(getLevel(n.id), n.id).toBeDefined();
      for (const a of n.after) expect(getLevel(a), a).toBeDefined();
    }
  });

  it("daily challenge is deterministic per day", () => {
    expect(dailyChallenge(20000).level.id).toBe(dailyChallenge(20000).level.id);
    expect(dailyChallenge(20000).mutators.map((m) => m.id)).toEqual(dailyChallenge(20000).mutators.map((m) => m.id));
  });
});
