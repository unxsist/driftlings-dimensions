/// <reference types="node" />
// Teaching: walking the campaign in order, no level asks the player to learn more than two new
// things at once (a skill and the link it works on count as one), every level has exactly one
// home, and every level is written cleanly (no warnings from validate()).
import { describe, expect, it } from "vitest";
import { CAMPAIGN3, THINGS, introductions, thingsOf, validate } from "../src";
import { loadLevel } from "./demoFiles";

const specs = CAMPAIGN3.map((n) => loadLevel(n));
const fresh = introductions(specs);

describe("teaching, level by level", () => {
  CAMPAIGN3.forEach((name, k) => {
    it(`${name}: introduces at most two new things (${fresh[k]!.join(", ") || "none"})`, () => {
      expect(fresh[k]!.length).toBeLessThanOrEqual(2);
    });

    it(`${name}: one entrance, one home, and no problems at all`, () => {
      const s = specs[k]!;
      expect(Object.values(s.nodes).filter((n) => n.exit)).toHaveLength(1);
      expect(Object.values(s.nodes).filter((n) => n.entrance)).toHaveLength(1);
      expect(validate(s)).toEqual([]);
    });
  });

  it("the campaign teaches every thing before its end", () => {
    expect(new Set(fresh.flat())).toEqual(new Set(THINGS));
  });

  it("a world's last level only combines things already taught", () => {
    const worlds = new Map<string, number>();
    specs.forEach((s, k) => worlds.set(s.world, k));
    for (const [world, k] of worlds) expect(fresh[k], `${world}: ${CAMPAIGN3[k]}`).toEqual([]);
  });

  it("counts a skill and its link as one thing", () => {
    expect(thingsOf(loadLevel("mind-the-gap"))).toEqual(["builder"]);
    expect(thingsOf(loadLevel("first-steps"))).toEqual(["guide", "drop"]);
  });
});
