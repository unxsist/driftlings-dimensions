/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bake, deserializeField } from "@lr/field";
import { Down } from "@lr/sim2";
import { TOPSY_ISLE, TOPSY_ISLE_SOLUTION, runRules, topsyIsle } from "../src";

const field = () => deserializeField(readFileSync(new URL("../baked/topsy-isle.lrf", import.meta.url)));

describe("topsy isle (gravity stones)", () => {
  it("baked terrain matches the current SDF scene", () => {
    expect(field().hash()).toBe(bake(topsyIsle).hash());
  });

  it("left alone, they go round the edge onto the underside, and the ridge stops them", () => {
    const { sim } = runRules(TOPSY_ISLE, field(), [], undefined, null, 1);
    expect(sim.stats.saved).toBe(0);
    let under = 0;
    for (let i = 0; i < sim.stats.spawned; i++) if (sim.lem.grav[i] === Down.PY && sim.lem.state[i] !== 10) under++;
    expect(under).toBeGreaterThan(5);
  });

  it("is solved by a blocker at the lookout and a hero at the ridge, whichever way they wander", () => {
    for (const seed of [1, 2, 3]) {
      const { sim } = runRules(TOPSY_ISLE, field(), TOPSY_ISLE_SOLUTION, undefined, null, seed);
      expect(sim.stats.saved, `seed ${seed}`).toBeGreaterThanOrEqual(TOPSY_ISLE.saveQuota);
    }
  });
});
