/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { PathSim, edgeLen } from "@driftlings/pathsim";
import { CAMPAIGN3, LevelError, TIDE_DEFAULT, compile, crossable, dryNeeded, parseSpec, validate, type LevelSpec, type Problem } from "../src";

const dir = new URL("../levels/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".level.json5"));
const read = (f: string) => parseSpec(readFileSync(new URL(f, dir), "utf8"));

/** A small, valid level to break in different ways. */
function base(): LevelSpec {
  return {
    id: "check", name: "Check", world: "meadow", driftlings: 10, quota: 5, release: 2, time: 300, par: 60, stars: [5000, 6000],
    skills: { guide: 1, builder: 2 },
    nodes: {
      start: { at: [0, 0], h: 2, entrance: true },
      fork: { at: [8, 0], h: 2 },
      home: { at: [16, 0], h: 2, exit: true },
      nook: { at: [8, 8], h: 2 },
    },
    edges: [{ from: "start", to: "fork" }, { name: "on", from: "fork", to: "home" }, { from: "fork", to: "nook" }],
    defaults: [{ node: "fork", from: "start", to: "nook" }],
  };
}
const codes = (ps: Problem[]) => ps.map((p) => `${p.level}:${p.code}`);
const one = (mut: (s: LevelSpec) => void) => {
  const s = base();
  mut(s);
  return validate(s);
};

describe("the game's own levels", () => {
  it("every campaign level is a level file", () => {
    for (const name of CAMPAIGN3) expect(files).toContain(`${name}.level.json5`);
  });
  for (const f of files) {
    it(`${f}: no errors or warnings, and exactly one home`, () => {
      const spec = read(f);
      expect(validate(spec)).toEqual([]);
      expect(Object.values(spec.nodes).filter((n) => n.exit)).toHaveLength(1);
    });
  }
});

describe("validate", () => {
  it("passes a good level", () => {
    expect(validate(base())).toEqual([]);
  });

  const cases: [string, (s: LevelSpec) => void, string, Problem["target"]?][] = [
    ["no entrance", (s) => delete s.nodes.start!.entrance, "error:entrance-none"],
    ["two entrances", (s) => (s.nodes.nook!.entrance = true), "error:entrance-many", { node: "nook" }],
    ["no home", (s) => delete s.nodes.home!.exit, "error:exit-none"],
    ["two homes", (s) => (s.nodes.nook!.exit = true), "error:exit-many", { node: "nook" }],
    ["an island apart", (s) => (s.nodes.far = { at: [40, 40], h: 0 }), "error:unreachable", { node: "far" }],
    ["a path to nowhere", (s) => s.edges.push({ from: "fork", to: "moon" }), "error:edge-node", { edge: 3 }],
    ["a loop on itself", (s) => s.edges.push({ from: "fork", to: "fork" }), "error:self-loop", { edge: 3 }],
    ["a bad point name", (s) => { s.nodes["the fork!"] = { at: [1, 1], h: 0 }; s.edges.push({ from: "fork", to: "the fork!" }); }, "error:name", { node: "the fork!" }],
    ["__proto__ as a name", (s) => { (s.nodes as Record<string, unknown>)["constructor"] = { at: [1, 1], h: 0 }; s.edges.push({ from: "fork", to: "constructor" }); }, "error:name", { node: "constructor" }],
    ["a long edge name", (s) => (s.edges[1]!.name = "x".repeat(25)), "error:name", { edge: 1 }],
    ["two edges with one name", (s) => (s.edges[2]!.name = "on"), "error:edge-name-twice", { edge: 2 }],
    ["too far out", (s) => (s.nodes.nook!.at = [8, 260]), "error:coord", { node: "nook" }],
    ["too high", (s) => (s.nodes.nook!.h = 41), "error:height", { node: "nook" }],
    ["too low", (s) => (s.nodes.nook!.h = -21), "error:height", { node: "nook" }],
    ["no driftlings", (s) => (s.driftlings = 0), "error:driftlings"],
    ["a crowd", (s) => (s.driftlings = 101), "error:driftlings"],
    ["half a driftling", (s) => (s.driftlings = 10.5), "error:driftlings"],
    ["quota over the crowd", (s) => (s.quota = 11), "error:quota"],
    ["quota zero", (s) => (s.quota = 0), "error:quota"],
    ["a quick release", (s) => (s.release = 0.2), "error:release"],
    ["a slow release", (s) => (s.release = 11), "error:release"],
    ["a long time", (s) => (s.time = 1801), "error:time"],
    ["a tiny par", (s) => (s.par = 4), "error:par"],
    ["stars backwards", (s) => (s.stars = [6000, 5000]), "warn:stars"],
    ["an unknown skill", (s) => ((s.skills as Record<string, number>).jetpack = 1), "error:skill"],
    ["too many of a skill", (s) => (s.skills.builder = 100), "error:skill-count"],
    ["an unknown kind", (s) => (s.edges[2]!.kind = "zipline" as never), "error:edge-kind", { edge: 2 }],
    ["a cart in the meadow", (s) => (s.edges[2]!.kind = "cart"), "warn:world-kind", { edge: 2 }],
    ["a gate with no switch", (s) => (s.edges[2]!.kind = "gate"), "error:gate-pad", { edge: 2 }],
    ["a gate on a plain point", (s) => Object.assign(s.edges[2]!, { kind: "gate", pad: "start" }), "error:gate-pad", { edge: 2 }],
    ["a door with no power", (s) => { s.world = "crystal"; s.edges[1]!.kind = "door"; }, "error:door-power", { edge: 1 }],
    ["power from nowhere", (s) => { s.world = "crystal"; Object.assign(s.edges[1]!, { kind: "door", power: "sun" }); }, "error:power", { edge: 1 }],
    ["power on a plain path", (s) => { s.beacons = { lamp: { at: [4, 4], h: 6 } }; s.edges[1]!.power = "lamp"; }, "warn:power-kind", { edge: 1 }],
    ["a prism spot in the sky", (s) => { s.nodes.cloud = { at: [30, 30], h: 0, facet: true }; }, "error:facet", { node: "cloud" }],
    ["a prism spot at home", (s) => { s.nodes.home!.facet = true; }, "error:facet", { node: "home" }],
    ["a dark prism spot", (s) => { s.nodes.fork!.facet = true; }, "warn:facet-dark", { node: "fork" }],
    ["a beacon called like a point", (s) => { s.beacons = { fork: { at: [4, 4], h: 6 } }; }, "error:beacon-clash", { beacon: "fork" }],
    ["a lane to nowhere", (s) => { s.beacons = { lamp: { at: [4, 4], h: 6 } }; s.light = { sources: ["lamp"], lanes: [["lamp", "moon"]] }; }, "error:light-ref"],
    ["a lane to itself", (s) => { s.beacons = { lamp: { at: [4, 4], h: 6 } }; s.light = { sources: ["lamp"], lanes: [["lamp", "lamp"]] }; }, "error:lane-self"],
    ["a lane twice", (s) => { s.beacons = { lamp: { at: [4, 4], h: 6 } }; s.light = { sources: ["lamp"], lanes: [["lamp", "fork"], ["fork", "lamp"]] }; }, "error:lane-twice"],
    ["two lights in one place", (s) => { s.beacons = { lamp: { at: [8, 0], h: 2 } }; s.light = { sources: ["lamp"], lanes: [["lamp", "fork"]] }; }, "error:lane-zero"],
    ["lanes with no source", (s) => { s.beacons = { lamp: { at: [4, 4], h: 6 } }; s.light = { sources: [], lanes: [["lamp", "fork"]] }; }, "warn:light-dark"],
    ["an updraft going down", (s) => { s.world = "cloud"; s.nodes.nook!.h = 0; s.edges[2]!.kind = "updraft"; }, "warn:updraft-down", { edge: 2 }],
    ["a default to nowhere", (s) => s.defaults!.push({ node: "fork", from: "start", to: "moon" }), "error:default-ref", { node: "fork" }],
    ["a treasure on no path", (s) => (s.collectibles = [{ edge: "moon", at: 0.5 }]), "error:collectible-ref"],
    ["a treasure off the end", (s) => (s.collectibles = [{ edge: "on", at: 1.5 }]), "error:collectible-at"],
    ["too many treasures", (s) => (s.collectibles = Array.from({ length: 41 }, () => ({ edge: "on", at: 0.5 }))), "error:cap"],
    ["too many props", (s) => (s.props = Array.from({ length: 401 }, () => ({ kit: "k", part: "p", at: [0, 0] as [number, number] }))), "error:cap"],
    ["a prop with no part", (s) => (s.props = [{ kit: "props_meadow", part: "", at: [1, 1] }]), "error:prop", { prop: 0 }],
    ["a giant prop", (s) => (s.props = [{ kit: "props_meadow", part: "tree", at: [1, 1], scale: 11 }]), "error:prop", { prop: 0 }],
    ["a prop far out", (s) => (s.props = [{ kit: "props_meadow", part: "tree", at: [1, 201] }]), "error:coord", { prop: 0 }],
    ["odd weather", (s) => (s.weather = { tod: 1.5 }), "error:weather"],
    ["the sun round the back", (s) => (s.weather = { sunAz: 400 }), "error:weather"],
    ["unknown weather", (s) => (s.weather = { rain: 1 } as never), "warn:weather"],
    ["odd auto scenery", (s) => (s.decor = { auto: "lots" as never }), "error:decor"],
    ["a long author", (s) => (s.meta = { author: "x".repeat(41) }), "error:meta"],
    ["an unknown format", (s) => (s.format = 3 as never), "error:format"],
    ["too many points", (s) => { for (let k = 0; k < 150; k++) { s.nodes[`p${k}`] = { at: [k, 50], h: 0 }; s.edges.push({ from: "nook", to: `p${k}` }); } }, "error:cap"],
    ["too many bends", (s) => (s.edges[1]!.via = Array.from({ length: 33 }, (_, k) => [8 + k * 0.2, 1] as [number, number])), "error:via", { edge: 1 }],
    ["a lagoon out of the portal", (s) => { s.world = "cove"; s.edges[0]!.kind = "lagoon"; }, "error:entrance-path", { node: "start" }],
    ["a bridge gap out of the portal", (s) => (s.edges[0]!.kind = "bridge"), "error:entrance-path", { node: "start" }],
    ["a sandbar too long for its low tide", (s) => { s.world = "cove"; Object.assign(s.edges[1]!, { kind: "tide", tide: { period: 10, dry: 3 } }); }, "error:tide-long", { edge: 1 }],
  ];
  for (const [what, mut, code, target] of cases) {
    it(`finds ${what}`, () => {
      const ps = one(mut);
      expect(codes(ps)).toContain(code);
      const p = ps.find((x) => `${x.level}:${x.code}` === code)!;
      expect(p.text.length).toBeGreaterThan(10);
      expect(p.text).not.toMatch(/lemming/i);
      if (target) expect(p.target).toEqual(target);
    });
  }

  it("a way in that starts on a plain path is fine, whatever else leaves the portal", () => {
    const s = base();
    s.world = "cove";
    s.defaults = [];
    s.nodes.pool = { at: [0, 8], h: 2 };
    s.edges.unshift({ from: "start", to: "pool", kind: "lagoon" });
    expect(validate(s)).toEqual([]);
    // Driftlings start on the plain path, not on the water listed before it.
    const c = compile(s);
    expect(c.level.edges[c.level.entrance.edge]!.kind).toBe("walk");
    const sim = new PathSim(c.level);
    while (!sim.finished) sim.step();
    expect(sim.stats.saved).toBe(10);
  });

  it("a sandbar's low tide must let the slowest Driftling across", () => {
    const tidal = (dry: number, period = 20) => {
      const s = base();
      s.world = "cove";
      s.defaults = [];
      Object.assign(s.edges[1]!, { kind: "tide", tide: { period, dry } });
      return s;
    };
    // The bar is 8 units: about 7.2 s for the slowest walker.
    const len = edgeLen(compile(tidal(9)).level.edges[1]!);
    const need = dryNeeded(len);
    expect(need).toBeGreaterThan(7 * 60);
    expect(need).toBeLessThan(8 * 60);
    expect(codes(validate(tidal(7)))).toContain("error:tide-long");
    const p = validate(tidal(7)).find((x) => x.code === "tide-long")!;
    expect(p.text).toMatch(/needs 7\.\d s, but it's dry for only 7 s/);
    expect(codes(validate(tidal(8)))).not.toContain("error:tide-long");
    // And a crossable one really is crossed: everyone home, nobody washed back after low tide.
    const c = compile(tidal(8));
    expect(crossable(c.level.edges[1]!.tide!, len)).toBe(true);
    const sim = new PathSim(c.level);
    while (!sim.finished) sim.step();
    expect(sim.stats.saved).toBe(10);
  });

  it("a sandbar left on the usual tide can always be crossed, however long", () => {
    for (const far of [10, 16, 30, 60]) {
      const s = base();
      s.world = "cove";
      s.defaults = [];
      s.nodes.home!.at = [8 + far, 0];
      s.edges[1]!.kind = "tide";
      expect(codes(validate(s)), `${far}`).toEqual([]);
      const c = compile(s), bar = c.level.edges[1]!;
      expect(crossable(bar.tide!, edgeLen(bar)), `${far}`).toBe(true);
      // A short bar keeps the usual tide exactly; a long one gets a longer low tide.
      if (dryNeeded(edgeLen(bar)) <= TIDE_DEFAULT.dry * 60) expect(bar.tide).toEqual({ period: TIDE_DEFAULT.period * 60, dry: TIDE_DEFAULT.dry * 60, phase: 0 });
      else expect(bar.tide!.dry).toBeGreaterThan(TIDE_DEFAULT.dry * 60);
      const sim = new PathSim(c.level);
      while (!sim.finished) sim.step();
      expect(sim.stats.saved, `${far}`).toBe(10);
    }
  });

  it("puts errors first", () => {
    const ps = one((s) => { s.stars = [6000, 5000]; s.nodes.nook!.exit = true; });
    expect(ps.map((p) => p.level)).toEqual(["error", "warn"]);
  });

  it("never throws, whatever it's given", () => {
    const junk: unknown[] = [null, undefined, 0, "level", [], {}, { nodes: [] }, { nodes: { a: null }, edges: [null, 1, "x"] }, { nodes: { a: { at: "here" } }, edges: [{ from: {}, to: [] }] },
      { light: { sources: "x", lanes: 5 }, beacons: [] }, { props: [null, { kit: 1 }], weather: 5, decor: "x", collectibles: {}, defaults: [null] }, { skills: null, stars: "3" }];
    for (const j of junk) expect(() => validate(j as LevelSpec)).not.toThrow();
    for (const j of junk) expect(validate(j as LevelSpec).some((p) => p.level === "error")).toBe(true);
    // Random mutations of a real level.
    let x = 12345;
    const rand = () => ((x = (Math.imul(x, 1103515245) + 12345) >>> 0) / 4294967296);
    const values: unknown[] = [null, -1, 0, 1, 1e9, NaN, "", "x", [], {}, [1, 2], true, { at: [1, 2], h: 1 }];
    for (let n = 0; n < 2000; n++) {
      const spec = JSON.parse(JSON.stringify(read(files[n % files.length]!)));
      const keys = (o: Record<string, unknown>): string[] => Object.keys(o);
      let o: Record<string, unknown> = spec;
      for (let d = 0; d < 3; d++) {
        const ks = keys(o);
        if (!ks.length) break;
        const k = ks[Math.floor(rand() * ks.length)]!;
        if (d === 2 || typeof o[k] !== "object" || o[k] === null || rand() < 0.3) {
          o[k] = values[Math.floor(rand() * values.length)];
          break;
        }
        o = o[k] as Record<string, unknown>;
      }
      expect(() => validate(spec)).not.toThrow();
    }
  });
});

describe("compile checks first", () => {
  it("throws a LevelError listing every error", () => {
    const s = base();
    s.nodes.nook!.exit = true;
    s.nodes.far = { at: [40, 40], h: 0 };
    try {
      compile(s);
      expect.unreachable("it should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(LevelError);
      const le = e as LevelError;
      expect(le.message.startsWith("check: ")).toBe(true);
      expect(le.problems.map((p) => p.code)).toEqual(["exit-many", "unreachable"]);
    }
  });

  it("compiles with warnings", () => {
    const s = base();
    s.edges[2]!.kind = "cart";
    expect(() => compile(s)).not.toThrow();
  });
});
