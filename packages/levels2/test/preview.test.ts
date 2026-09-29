/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { deserializeField } from "@lr/field";
import { LState, Sim2, forecastBash, forecastBuild, forecastDig } from "@lr/sim2";
import { MEADOW_BROOK, MEADOW_BROOK_SOLUTION, runRules } from "../src";

const field = () => deserializeField(readFileSync(new URL("../baked/meadow-brook.lrf", import.meta.url)));
/** Lemming 0 has drifted down, landed and walked on for a while (tick ≥ `tick`). */
const simAt = (tick: number) => {
  const sim = new Sim2(MEADOW_BROOK, field());
  let walking = 0;
  while (walking < 60 || sim.tick < tick) {
    sim.step();
    walking = sim.lem.state[0] === LState.WALK ? walking + 1 : 0;
  }
  return sim;
};

describe("skill forecasts agree with the sim", () => {
  it("dig: the predicted depth is where the digger stops", () => {
    const sim = simAt(260);
    const L = sim.lem;
    expect(L.state[0]).toBe(LState.WALK);
    const y0 = L.y[0]!;
    const fc = forecastDig(sim.field, L.x[0]!, y0, L.z[0]!);
    sim.push({ tick: sim.tick, kind: "assign", lemming: 0, skill: "digger" });
    while (L.state[0] !== LState.SHRUG && L.state[0] !== LState.FALL && sim.tick < 2000) sim.step();
    expect(fc.end).toBe("stone");
    expect(Math.abs(y0 - L.y[0]! - fc.depth)).toBeLessThanOrEqual(200);
  });

  it("the digger refuses stone instead of wasting the skill", () => {
    const sim = simAt(260);
    sim.lem.y[0] = sim.lem.y[0]! - 2600; // below the 2.2-unit soil layer
    expect(sim.whyNot(0, "digger")).toBe("stone");
    expect(sim.canAssign(0, "builder")).toBe(true);
  });

  it("build: forecast planks are the planks the builder lays", () => {
    const sim = simAt(260);
    const L = sim.lem;
    const fc = forecastBuild(sim.field, L.x[0]!, L.y[0]!, L.z[0]!, L.heading[0]!);
    sim.push({ tick: sim.tick, kind: "assign", lemming: 0, skill: "builder" });
    const laid: [number, number, number][] = [];
    for (let t = 0; L.state[0] === LState.BUILD || t < 2; t++) for (const e of sim.step()) if (e.t === "plank" && e.id === 0) laid.push(e.pos);
    expect(laid).toEqual(fc.planks);
  });

  it("bash: the forecast tunnel goes through the ridge like the golden solution's basher", () => {
    const inputs = runRules(MEADOW_BROOK, field(), MEADOW_BROOK_SOLUTION).inputs;
    const b = inputs.find((i) => i.kind === "assign" && i.skill === "basher")! as { tick: number; lemming: number };
    const sim = new Sim2(MEADOW_BROOK, field());
    for (const i of inputs) sim.push(i);
    while (sim.tick < b.tick) sim.step();
    const L = sim.lem, id = b.lemming;
    const fc = forecastBash(sim.field, L.x[id]!, L.y[id]!, L.z[id]!, L.heading[id]!);
    expect(fc.end).toBe("open");
    const endZ = fc.path[fc.path.length - 1]![2];
    // The ridge crest is at z≈23.2; the real basher breaks out (and walks home) around z≈21-22.
    expect(endZ).toBeLessThan(23 * 1024);
    while (L.state[id] === LState.BASH || sim.tick <= b.tick) sim.step();
    expect(Math.abs(L.z[id]! - endZ)).toBeLessThan(1.5 * 1024);
  });
});
