/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bake, deserializeField } from "@lr/field";
import { BodyState, Cause, Sim2 } from "@lr/sim2";
import { TUMBLEDOWN_HOLLOW, TUMBLEDOWN_HOLLOW_SOLUTION, runRules, tumbledownHollow } from "../src";

const field = () => deserializeField(readFileSync(new URL("../baked/tumbledown-hollow.lrf", import.meta.url)));
const LOG = 0, BOULDER = 1;

describe("tumbledown hollow (physics, two routes)", () => {
  it("baked terrain matches the current SDF scene (re-run `pnpm --filter @lr/levels2 bake` if not)", () => {
    expect(field().hash()).toBe(bake(tumbledownHollow).hash());
  });

  it("left alone: the log rolls into its trench, the boulder holds the gully, the high path ends in a fatal drop", () => {
    const { sim } = runRules(TUMBLEDOWN_HOLLOW, field(), [], undefined, null, 1);
    expect(sim.bodies.state[LOG]).toBe(BodyState.SETTLED);
    expect(sim.bodies.state[BOULDER]).toBe(BodyState.REST);
    expect(sim.stats.saved).toBe(0);
    let splats = 0;
    for (let i = 0; i < sim.stats.spawned; i++) if (sim.lem.cause[i] === Cause.SPLAT) splats++;
    expect(splats).toBeGreaterThan(0);
  });

  it("is solved by closing the stone gate and a hero bomber at the boulder, whichever way they wander", () => {
    for (const seed of [1, 2, 3]) {
      const f = field();
      const { inputs } = runRules(TUMBLEDOWN_HOLLOW, f, TUMBLEDOWN_HOLLOW_SOLUTION, undefined, null, seed);
      const sim = new Sim2(TUMBLEDOWN_HOLLOW, f.clone(), null, seed);
      for (const i of inputs) sim.push(i);
      const seen = new Set<string>();
      while (!sim.finished && sim.tick < TUMBLEDOWN_HOLLOW.timeLimit) for (const e of sim.step()) if (e.t === "body") seen.add(e.hit.kind);
      expect(seen.has("smash"), `seed ${seed}`).toBe(true);
      expect(sim.bodies.state[BOULDER]).toBe(BodyState.GONE);
      expect(sim.stats.saved, `seed ${seed}`).toBeGreaterThanOrEqual(TUMBLEDOWN_HOLLOW.saveQuota);
    }
  });

  it("snapshots restore bodies exactly (rewind mid-tumble)", () => {
    const f = field();
    const { inputs } = runRules(TUMBLEDOWN_HOLLOW, f, TUMBLEDOWN_HOLLOW_SOLUTION, undefined, null, 1);
    const sim = new Sim2(TUMBLEDOWN_HOLLOW, f.clone(), null, 1);
    for (const i of inputs) sim.push(i);
    while (sim.bodies.state[BOULDER] !== BodyState.MOVING && sim.tick < 4000) sim.step();
    for (let t = 0; t < 60; t++) sim.step();
    expect(sim.bodies.state[BOULDER]).toBe(BodyState.MOVING);
    const snap = sim.snapshot();
    for (let t = 0; t < 400; t++) sim.step();
    const h1 = sim.hash();
    sim.restore(snap);
    for (let t = 0; t < 400; t++) sim.step();
    expect(sim.hash()).toBe(h1);
  });
});
