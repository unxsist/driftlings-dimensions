/// <reference types="node" />
// The first lesson's islet (levels/prologue.level.json5, played before the campaign and not in it):
// the coach (apps/game/src/v2/teach/coach.ts) leans on its shape, so it's checked here.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CAMPAIGN3, compile, parseSpec, runPlan, validate } from "../src";

const spec = parseSpec(readFileSync(new URL("../levels/prologue.level.json5", import.meta.url), "utf8"));

describe("the first lesson", () => {
  it("is a valid level outside the campaign, with one way in, a fork, and one home", () => {
    expect(validate(spec)).toEqual([]);
    expect(CAMPAIGN3 as readonly string[]).not.toContain("prologue");
    const c = compile(spec);
    const fork = c.nodeNames.indexOf("fork");
    expect(fork).toBeGreaterThanOrEqual(0);
    // The way in leads straight to the fork, where three paths meet (one of them home).
    const E = c.level.edges[c.level.entrance.edge]!;
    expect([E.a, E.b]).toContain(fork);
    expect(c.level.edges.filter((e) => e.a === fork || e.b === fork)).toHaveLength(3);
    expect(c.level.skills).toEqual({ guide: 1 });
  });

  it("left alone, they walk off the cliff; a signpost home, and the guide let go once the other is past, brings both home", () => {
    const c = compile(spec);
    expect(runPlan(c, []).sim.stats.saved).toBe(0);
    const { sim } = runPlan(c, spec.solution ?? []);
    expect(sim.stats.saved).toBe(c.level.driftlings);
    expect(sim.stats.dead).toBe(0);
  });
});
