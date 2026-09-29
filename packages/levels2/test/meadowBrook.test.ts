/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bake, deserializeField } from "@lr/field";
import { Sim2, SIM2_VERSION, runReplay2 } from "@lr/sim2";
import { MEADOW_BROOK, MEADOW_BROOK_SOLUTION, meadowBrook, runRules } from "../src";

const field = () => deserializeField(readFileSync(new URL("../baked/meadow-brook.lrf", import.meta.url)));

describe("meadow brook (v2)", () => {
  it("baked terrain matches the current SDF scene (re-run `pnpm --filter @lr/levels2 bake` if not)", () => {
    expect(field().hash()).toBe(bake(meadowBrook).hash());
  });

  it("is lost if you do nothing", () => {
    const { sim } = runRules(MEADOW_BROOK, field(), []);
    expect(sim.stats.saved).toBeLessThan(MEADOW_BROOK.saveQuota);
  });

  it("is solved by a bridge builder and a ridge basher", () => {
    const { sim } = runRules(MEADOW_BROOK, field(), MEADOW_BROOK_SOLUTION);
    expect(sim.stats.saved).toBeGreaterThanOrEqual(MEADOW_BROOK.saveQuota);
  });

  it("replays deterministically to the same hash and score", () => {
    const f = field();
    const { sim, inputs } = runRules(MEADOW_BROOK, f, MEADOW_BROOK_SOLUTION);
    const a = runReplay2(MEADOW_BROOK, f, { simVersion: SIM2_VERSION, levelId: MEADOW_BROOK.id, inputs, ticks: sim.tick });
    const b = runReplay2(MEADOW_BROOK, f, { simVersion: SIM2_VERSION, levelId: MEADOW_BROOK.id, inputs, ticks: sim.tick });
    expect(a.hash).toBe(b.hash);
    expect(a.hash).toBe(sim.hash());
    expect(a.score.total).toBeGreaterThan(0);
    // Golden hash: must be identical in every JS engine (vitest/node here, bun on the server).
    expect(a.hash).toMatchSnapshot();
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
