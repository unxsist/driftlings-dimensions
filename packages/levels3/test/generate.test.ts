/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { generate, parseSpec } from "../src";

const load = (n: string) => generate(parseSpec(readFileSync(new URL(`../levels/${n}.level.json5`, import.meta.url), "utf8")));

describe("generator", () => {
  it("compiles Brookside Stroll into a graph and an island", () => {
    const g = load("brookside-stroll");
    expect(g.level.edges.length).toBeGreaterThanOrEqual(8);
    expect(g.level.defaults[1]).toBeDefined();
    // Land under the fork, nothing out in the sky, a gap under the bridge.
    expect(g.terrain.edgeAt(19, 22)).toBeLessThan(0);
    expect(Number.isNaN(g.terrain.heightAt(35.5, 1))).toBe(true);
    expect(g.scene.sdf(31.5, 13, 28.5)).toBeGreaterThan(0);
    expect(g.scene.sdf(19, 13.5, 22)).toBeLessThan(0);
    expect(g.decor.trees.length).toBeGreaterThan(3);
  });
});

describe("the title island", () => {
  it("generates, and its driftlings stroll home on their own", async () => {
    const { PathSim } = await import("@driftlings/pathsim");
    const g = load("title-island");
    const sim = new PathSim(g.level, 1);
    while (!sim.finished && sim.tick < 60 * 60 * 3) sim.step();
    expect(sim.stats.saved).toBeGreaterThan(20);
    expect(sim.stats.dead).toBe(0);
  });
});
