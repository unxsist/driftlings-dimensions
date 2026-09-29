/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Mat, bake, deserializeField, sdBox, toQ } from "@lr/field";
import { LState, Sim2, forecastBash, forecastBuild, forecastDig, type Level2 } from "@lr/sim2";
import { MEADOW_BROOK } from "../src";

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

  it("bash: the forecast tunnel breaks out where the basher does", () => {
    // A flat test strip with a 2-unit soil wall across it at x 16..18.
    const wall = bake({
      size: [32, 10, 8],
      sdf: (x, y, z) => Math.min(y - 2, sdBox(x, y, z, 17, 4, 4, 1, 2, 4)),
      material: () => Mat.SOIL,
    });
    const lv: Level2 = {
      id: "bash-test", name: "bash", entrances: [{ pos: [toQ(8), toQ(2.2), toQ(4)], heading: 1024 }], exits: [], water: [],
      lemmings: 1, saveQuota: 0, releaseInterval: 60, skills: { basher: 1 }, timeLimit: 3600, parTime: 3600, wander: 0,
    };
    const sim = new Sim2(lv, wall);
    const L = sim.lem;
    while (sim.stats.spawned < 1 || L.state[0] !== LState.WALK || L.x[0]! < toQ(15.4)) sim.step();
    const fc = forecastBash(sim.field, L.x[0]!, L.y[0]!, L.z[0]!, L.heading[0]!);
    expect(fc.end).toBe("open");
    const endX = fc.path[fc.path.length - 1]![0];
    expect(endX).toBeGreaterThan(toQ(17));
    const t0 = sim.tick;
    sim.push({ tick: t0, kind: "assign", lemming: 0, skill: "basher" });
    while ((L.state[0] as LState) === LState.BASH || sim.tick <= t0 + 1) sim.step();
    expect(Math.abs(L.x[0]! - endX)).toBeLessThan(1.5 * 1024);
  });
});
