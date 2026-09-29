/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bake, deserializeField } from "@lr/field";
import { FLAG_LANTERN, LState, SIM2_VERSION, Sim2, runReplay2 } from "@lr/sim2";
import { LANTERN_MERE, LANTERN_MERE_SOLUTION, lanternMere, lanternMereSpirit, runRules } from "../src";

const world = () => deserializeField(readFileSync(new URL("../baked/lantern-mere.lrf", import.meta.url)));
const spirit = () => deserializeField(readFileSync(new URL("../baked/lantern-mere-spirit.lrf", import.meta.url)));

describe("lantern mere (spirit bridges, wandering crowd)", () => {
  it("baked terrain and spirit match their SDF scenes", () => {
    expect(world().hash()).toBe(bake(lanternMere).hash());
    expect(spirit().hash()).toBe(bake(lanternMereSpirit).hash());
  });

  it("unlit, the spirit bridges don't hold anyone", () => {
    const { sim } = runRules(LANTERN_MERE, world(), [], undefined, spirit(), 1);
    expect(sim.stats.saved).toBe(0);
  });

  it("two lantern bearers holding the bridges lit bring the crowd home", () => {
    const { sim, inputs } = runRules(LANTERN_MERE, world(), LANTERN_MERE_SOLUTION, undefined, spirit(), 1);
    expect(sim.stats.saved).toBeGreaterThanOrEqual(LANTERN_MERE.saveQuota);
    const r = runReplay2(LANTERN_MERE, world(), { simVersion: SIM2_VERSION, levelId: LANTERN_MERE.id, inputs, ticks: sim.tick, seed: 1 }, spirit());
    expect(r.hash).toBe(sim.hash());
  });

  it("different seeds wander differently; the same seed replays exactly", () => {
    const run = (seed: number) => {
      const sim = new Sim2(LANTERN_MERE, world(), spirit(), seed);
      for (let t = 0; t < 900; t++) sim.step();
      return sim.hash();
    };
    expect(run(7)).toBe(run(7));
    expect(run(7)).not.toBe(run(8));
  });

  it("a lantern lights the spirit around it and nowhere else", () => {
    const sim = new Sim2(LANTERN_MERE, world(), spirit(), 1);
    while (sim.stats.spawned < 1 || sim.lem.state[0] !== LState.WALK) sim.step();
    sim.push({ tick: sim.tick, kind: "assign", lemming: 0, skill: "lantern" });
    sim.step();
    expect(sim.lem.flags[0]! & FLAG_LANTERN).toBe(FLAG_LANTERN);
    expect(sim.lanternSpots.length).toBe(3);
  });
});
