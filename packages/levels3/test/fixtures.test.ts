/// <reference types="node" />
// The Gate E mechanics, written as levels: each fixture compiles, grows an island, is lost when
// left alone and won (three stars) with its solution, and its run verifies from a replay.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { LState, SIM_VERSION, decodeReplay, encodeReplay, fingerprint, replayLimits, score3, verifyReplay } from "@driftlings/pathsim";
import { generate, parseSpec, runPlan, validate } from "../src";

const load = (n: string) => generate(parseSpec(readFileSync(new URL(`./fixtures/${n}.level.json5`, import.meta.url), "utf8")));

describe("mechanic fixtures", () => {
  for (const name of ["prism", "kite", "rune"]) {
    it(`${name}: validates cleanly, compiles, and grows an island`, () => {
      const g = load(name);
      expect(validate(g.spec)).toEqual([]);
      expect(g.terrain.size[0]).toBeGreaterThan(10);
      expect(fingerprint(g.level)).toMatch(/^[0-9a-f]{16}$/);
    });

    it(`${name}: lost when idle, three stars with the solution, and the replay verifies`, () => {
      const g = load(name);
      const idle = runPlan(g.compiled, []).sim;
      expect(idle.stats.saved).toBeLessThan(g.level.saveQuota);
      const { sim, inputs } = runPlan(g.compiled, g.spec.solution ?? []);
      const sc = score3(g.level, sim.stats, sim.tick, sim.skills);
      expect(sim.stats.saved).toBeGreaterThanOrEqual(g.level.saveQuota);
      expect(sc.stars).toBe(3);
      const v = verifyReplay(g.level, decodeReplay(encodeReplay({ v: SIM_VERSION, seed: 1, ticks: sim.tick, inputs }), replayLimits(g.level)));
      expect(v.hash).toBe(sim.hash());
      expect(v.score).toBe(sc.total);
    });
  }

  it("prism: the compiled light graph has the beacons, the prism spot and a door powered by the lamp", () => {
    const g = load("prism");
    const L = g.level.light!;
    expect(g.compiled.lightNames).toEqual(["crystal", "lamp", "spot"]);
    expect(L.node).toEqual([-1, -1, g.compiled.nodeNames.indexOf("spot")]);
    expect(L.lanes).toEqual([[0, 2], [2, 1]]);
    expect(L.sources).toEqual([0]);
    // Down onto the spot, the lamp is off to the side: the light stops there without a prism.
    expect(L.through).toEqual([-1, -1, -1, -1]);
    const door = g.level.edges.find((e) => e.kind === "door")!;
    expect(door.power).toBe(1);
    expect(g.level.nodes[g.compiled.nodeNames.indexOf("spot")]!.facet).toBe(true);
  });

  it("prism: a PlanStep hands over the prism, which is set down at the spot", () => {
    const g = load("prism");
    const { sim } = runPlan(g.compiled, [{ driftling: 2, skill: "prism" }]);
    expect(sim.prisms[g.compiled.nodeNames.indexOf("spot")]).toBe(1);
    expect(sim.powered(1)).toBe(true);
  });

  it("kite: a PlanStep hands over kites; the bearers ride the updraft home", () => {
    const g = load("kite");
    const { sim } = runPlan(g.compiled, [{ driftling: 0, skill: "kite" }, { driftling: 1, skill: "floater" }]);
    expect(sim.lem.state[0]).toBe(LState.SAVED);
    expect(sim.lem.state[1]).not.toBe(LState.SAVED);
    expect(sim.stats.saved).toBe(1);
  });

  it("kite: the updraft is one way, and rises", () => {
    const g = load("kite");
    const up = g.level.edges.find((e) => e.kind === "updraft")!;
    expect(up.oneWay).toBe(true);
    const ys = up.pts.map((p) => p[1]);
    for (let k = 1; k < ys.length; k++) expect(ys[k]!).toBeGreaterThanOrEqual(ys[k - 1]!);
  });

  it("rune: runes are straight and two-way, the powered one by an always-lit crystal", () => {
    const g = load("rune");
    const runes = g.level.edges.filter((e) => e.kind === "rune");
    expect(runes).toHaveLength(2);
    for (const r of runes) expect(r.oneWay).toBeUndefined();
    expect(runes[1]!.power).toBe(0);
    expect(g.level.light!.sources).toEqual([0]);
  });
});
