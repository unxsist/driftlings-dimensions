import { describe, expect, it } from "vitest";
import { composeSection, makeMotif } from "../src/composer";
import { WORLDS } from "../src/types";
import { worldStyle } from "../src/worlds";
import { comboPitch } from "../src/index";

describe("composer", () => {
  for (const w of WORLDS) {
    it(`composes sane sections for ${w}`, () => {
      const style = worldStyle(w);
      const motif = makeMotif(style.motifSeed, style.motifDensity);
      for (let s = 0; s < 8; s++) {
        const sec = composeSection(style, motif, s);
        expect(sec.length).toBe(128);
        const all = sec.flat();
        const melody = all.filter((e) => e.stem === "melody" && e.inst !== "bird");
        expect(melody.length).toBeGreaterThan(0);
        for (const e of all) {
          expect(Number.isFinite(e.midi)).toBe(true);
          expect(e.dur).toBeGreaterThan(0);
          expect(e.vel).toBeGreaterThan(0);
          expect(e.vel).toBeLessThanOrEqual(1.2);
          if (e.stem === "melody" && e.inst !== "bird") {
            expect(e.midi).toBeGreaterThanOrEqual(50);
            expect(e.midi).toBeLessThanOrEqual(104);
          }
        }
        for (const stem of ["base", "rhythm", "tension", "triumph"] as const) {
          expect(all.some((e) => e.stem === stem)).toBe(true);
        }
      }
    });
  }

  it("is deterministic", () => {
    const style = worldStyle("meadow");
    const m = makeMotif(style.motifSeed, style.motifDensity);
    const a = composeSection(style, m, 3).flat().filter((e) => e.stem === "melody");
    const b = composeSection(style, m, 3).flat().filter((e) => e.stem === "melody");
    expect(a).toEqual(b);
  });

  it("title shares the meadow theme", () => {
    const pick = (w: "meadow" | "title") => {
      const s = worldStyle(w);
      const m = makeMotif(s.motifSeed, s.motifDensity);
      return composeSection(s, m, 0)
        .flat()
        .filter((e) => e.stem === "melody" && e.inst !== "bird" && e.off === undefined)
        .map((e) => [e.step, e.midi % 12]);
    };
    expect(pick("title")).toEqual(pick("meadow"));
  });

  it("comboPitch climbs", () => {
    expect(comboPitch(1)).toBe(1);
    expect(comboPitch(2)).toBeGreaterThan(1);
    expect(comboPitch(6)).toBeCloseTo(2);
  });
});
