/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bake, deserializeField } from "@lr/field";
import { Sim2 } from "@lr/sim2";
import { MEADOW_BROOK, MEADOW_BROOK_SOLUTION, meadowBrook, runRules } from "../src";

const field = () => deserializeField(readFileSync(new URL("../baked/meadow-brook.lrf", import.meta.url)));

describe("meadow brook (v2)", () => {
  it("baked terrain matches the current SDF scene (re-run `pnpm --filter @lr/levels2 bake` if not)", () => {
    expect(field().hash()).toBe(bake(meadowBrook).hash());
  });

  it("is lost if you do nothing", () => {
    const { sim } = runRules(MEADOW_BROOK, field(), [], undefined, null, 1);
    expect(sim.stats.saved).toBeLessThan(MEADOW_BROOK.saveQuota);
  });

  it("is solved by bridging both fords, whichever way the crowd wanders", () => {
    for (const seed of [1, 2, 3]) {
      const { sim } = runRules(MEADOW_BROOK, field(), MEADOW_BROOK_SOLUTION, undefined, null, seed);
      expect(sim.stats.saved, `seed ${seed}`).toBeGreaterThanOrEqual(MEADOW_BROOK.saveQuota);
    }
  });

  it("snapshots restore exactly (rewind)", () => {
    const sim = new Sim2(MEADOW_BROOK, field());
    for (let t = 0; t < 400; t++) sim.step();
    sim.push({ tick: sim.tick, kind: "assign", lemming: 0, skill: "digger" });
    const snap = sim.snapshot();
    for (let t = 0; t < 200; t++) sim.step();
    const h1 = sim.hash();
    sim.restore(snap);
    sim.push({ tick: sim.tick, kind: "assign", lemming: 0, skill: "digger" });
    for (let t = 0; t < 200; t++) sim.step();
    expect(sim.hash()).toBe(h1);
  });
});
