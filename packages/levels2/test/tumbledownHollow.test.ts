/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bake, deserializeField } from "@lr/field";
import { BodyState, Cause, SIM2_VERSION, Sim2, runReplay2 } from "@lr/sim2";
import { TUMBLEDOWN_HOLLOW, TUMBLEDOWN_HOLLOW_SOLUTION, runRules, tumbledownHollow } from "../src";

const field = () => deserializeField(readFileSync(new URL("../baked/tumbledown-hollow.lrf", import.meta.url)));
const LOG = 0, BOULDER = 1;

describe("tumbledown hollow (v2, physics)", () => {
  it("baked terrain matches the current SDF scene (re-run `pnpm --filter @lr/levels2 bake` if not)", () => {
    expect(field().hash()).toBe(bake(tumbledownHollow).hash());
  });

  it("the lemmings roll the log into the trench by themselves, but the boulder stops them", () => {
    const { sim } = runRules(TUMBLEDOWN_HOLLOW, field(), []);
    expect(sim.bodies.state[LOG]).toBe(BodyState.SETTLED);
    expect(sim.bodies.state[BOULDER]).toBe(BodyState.REST);
    expect(sim.stats.saved).toBe(0);
  });

  it("is solved by one well-timed bomber: the boulder smashes the crumble wall and leaves", () => {
    const f = field();
    const { inputs } = runRules(TUMBLEDOWN_HOLLOW, f, TUMBLEDOWN_HOLLOW_SOLUTION);
    const sim = new Sim2(TUMBLEDOWN_HOLLOW, f.clone());
    for (const i of inputs) sim.push(i);
    const seen = new Set<string>();
    while (!sim.finished) for (const e of sim.step()) if (e.t === "body") seen.add(e.hit.kind);
    expect(seen.has("smash")).toBe(true);
    expect(sim.bodies.state[BOULDER]).toBe(BodyState.GONE);
    expect(sim.stats.saved).toBe(9);
    expect(sim.lem.cause[0]).toBe(Cause.EXPLODED);
    const r = runReplay2(TUMBLEDOWN_HOLLOW, f, { simVersion: SIM2_VERSION, levelId: TUMBLEDOWN_HOLLOW.id, inputs, ticks: sim.tick });
    expect(r.score.stars).toBe(3);
  });

  it("replays deterministically (golden hash)", () => {
    const f = field();
    const { sim, inputs } = runRules(TUMBLEDOWN_HOLLOW, f, TUMBLEDOWN_HOLLOW_SOLUTION);
    const a = runReplay2(TUMBLEDOWN_HOLLOW, f, { simVersion: SIM2_VERSION, levelId: TUMBLEDOWN_HOLLOW.id, inputs, ticks: sim.tick });
    expect(a.hash).toBe(sim.hash());
  });

  it("snapshots restore bodies exactly (rewind mid-tumble)", () => {
    const f = field();
    const { inputs } = runRules(TUMBLEDOWN_HOLLOW, f, TUMBLEDOWN_HOLLOW_SOLUTION);
    const sim = new Sim2(TUMBLEDOWN_HOLLOW, f.clone());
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
