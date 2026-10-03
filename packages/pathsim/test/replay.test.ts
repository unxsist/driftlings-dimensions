import { describe, expect, it } from "vitest";
import { PathSim, ReplayError, SIM_VERSION, SKILLS, bakeEdge, decodeReplay, encodeReplay, replayLimits, verifyReplay, type Input, type PathLevel, type Replay } from "../src";

/** A small seeded random source (xorshift32), so the fuzz runs are repeatable. */
function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0x100000000;
  };
}

/** One input of every kind, and an assign for every skill. */
function everyKind(): Input[] {
  const out: Input[] = [
    { tick: 0, kind: "rate", rate: 1 },
    { tick: 0, kind: "post", node: 3, edge: 7 },
    { tick: 5, kind: "point", driftling: 2, edge: 9 },
    { tick: 5, kind: "release", driftling: 2 },
    { tick: 40, kind: "unpost", node: 3 },
    { tick: 41, kind: "rate", rate: 99 },
  ];
  SKILLS.forEach((skill, k) => out.push({ tick: 100 + k * 37, kind: "assign", driftling: k, skill }));
  out.push({ tick: 4000, kind: "nuke" });
  return out;
}

describe("replay text", () => {
  it("round-trips every input kind and every skill", () => {
    const r: Replay = { v: SIM_VERSION, seed: 1, ticks: 5000, inputs: everyKind() };
    const s = encodeReplay(r);
    expect(s.startsWith(`${SIM_VERSION};1;5000;`)).toBe(true);
    expect(decodeReplay(s)).toEqual(r);
    expect(encodeReplay(decodeReplay(s))).toBe(s);
  });

  it("is compact", () => {
    const r: Replay = { v: SIM_VERSION, seed: 1, ticks: 9000, inputs: [{ tick: 300, kind: "assign", driftling: 0, skill: "builder" }, { tick: 900, kind: "post", node: 4, edge: 6 }] };
    expect(encodeReplay(r)).toBe(`${SIM_VERSION};1;9000;8cA0.1,goS4.6`);
  });

  it("round-trips an empty run and big numbers", () => {
    for (const r of [
      { v: SIM_VERSION, seed: 0, ticks: 0, inputs: [] },
      { v: SIM_VERSION, seed: 0xffffffff, ticks: 216000, inputs: [{ tick: 215999, kind: "point", driftling: 99, edge: 249 }] },
    ] as Replay[]) expect(decodeReplay(encodeReplay(r))).toEqual(r);
  });

  const bad: [string, string][] = [
    ["", "format"],
    ["1;1;100", "format"],
    ["1;1;100;;", "format"],
    ["x;1;100;", "format"],
    ["1;01;100;", "format"],
    ["1;1;-5;", "format"],
    [`${SIM_VERSION + 1};1;100;`, "version"],
    ["1;99999999999;100;", "format"],
    ["1;4294967296;100;", "range"],
    ["1;1;999999;", "range"],
    ["1;1;100;0A0", "format"],
    ["1;1;100;0A0.1.2", "format"],
    ["1;1;100;0Q1", "kind"],
    ["1;1;100;0A0.zz", "kind"],
    ["1;1;100;0a0.1", "format"],
    ["1;1;100;00A0.1", "format"],
    ["1;1;100;0A00.1", "format"],
    ["1;1;100;0A0.1,", "format"],
    ["1;1;100;,0A0.1", "format"],
    ["1;1;100;0A2s.1", "range"],
    ["1;1;100;0P0.6y", "range"],
    ["1;1;100;0S46.0", "range"],
    ["1;1;100;0T0", "range"],
    ["1;1;100;0T2s", "range"],
    ["1;1;100;2sN", "range"],
    ["1;1;100;1N,2rN", "range"],
    ["1;1;100;0N ", "format"],
    ["1;1;100;0N;", "format"],
    ["1;1;100;0R0.", "format"],
    ["1;1;100;0R-1", "format"],
  ];
  for (const [s, code] of bad) {
    it(`refuses ${JSON.stringify(s)} (${code})`, () => {
      try {
        // The cases are written for version 1; keep them aimed at the current version.
        decodeReplay(s.replace(/^1;/, `${SIM_VERSION};`));
        expect.unreachable("it should have thrown");
      } catch (e) {
        expect(e).toBeInstanceOf(ReplayError);
        expect((e as ReplayError).code).toBe(code);
      }
    });
  }

  it("caps the number of inputs and the length", () => {
    const inputs: Input[] = Array.from({ length: 11 }, (_, k) => ({ tick: k, kind: "nuke" }));
    const s = encodeReplay({ v: SIM_VERSION, seed: 1, ticks: 100, inputs });
    expect(() => decodeReplay(s, { maxInputs: 10 })).toThrow(expect.objectContaining({ code: "too-many" }));
    expect(decodeReplay(s, { maxInputs: 11 }).inputs).toHaveLength(11);
    expect(() => decodeReplay(`${SIM_VERSION};1;100;` + "0N,".repeat(200000) + "0N")).toThrow(expect.objectContaining({ code: "too-long" }));
  });

  it("uses a level's own limits", () => {
    const lv = tiny();
    const lim = replayLimits(lv);
    expect(lim).toEqual({ maxInputs: 3000, driftlings: 3, nodes: 2, edges: 1, maxTicks: 600 });
    expect(() => decodeReplay(`${SIM_VERSION};1;100;0A3.1`, lim)).toThrow(expect.objectContaining({ code: "range" }));
    expect(() => decodeReplay(`${SIM_VERSION};1;601;`, lim)).toThrow(expect.objectContaining({ code: "range" }));
  });

  it("encode refuses what decode would refuse", () => {
    const base = { v: SIM_VERSION, seed: 1, ticks: 100 };
    const cases: [Partial<Replay>, string][] = [
      [{ v: SIM_VERSION + 1 }, "version"],
      [{ seed: -1 }, "range"],
      [{ seed: 1.5 }, "range"],
      [{ inputs: [{ tick: 5, kind: "nuke" }, { tick: 4, kind: "nuke" }] }, "unsorted"],
      [{ inputs: [{ tick: 100, kind: "nuke" }] }, "range"],
      [{ inputs: [{ tick: 1, kind: "rate", rate: 0 }] }, "range"],
      [{ inputs: [{ tick: 1, kind: "assign", driftling: 0, skill: "jetpack" as never }] }, "kind"],
      [{ inputs: [{ tick: 1, kind: "dance" } as never] }, "kind"],
      [{ inputs: [{ tick: 1, kind: "release", driftling: -1 }] }, "range"],
      [{ inputs: [{ tick: 1, kind: "release", driftling: 0.5 }] }, "range"],
    ];
    for (const [over, code] of cases) expect(() => encodeReplay({ ...base, inputs: [], ...over })).toThrow(expect.objectContaining({ code }));
  });
});

describe("replay fuzz", () => {
  const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzAPRSUTNQZ;,.-+ x\n";

  it("random text only ever decodes or throws a ReplayError, and decodes canonically", () => {
    const rand = rng(1234);
    let decoded = 0;
    for (let n = 0; n < 20000; n++) {
      // Mostly near-valid: a good header, then random tokens built from the right pieces.
      const head = rand() < 0.9 ? `${SIM_VERSION};${Math.floor(rand() * 5)};${Math.floor(rand() * 3000)};` : "";
      let body = "";
      const len = Math.floor(rand() * 40);
      for (let k = 0; k < len; k++) {
        if (rand() < 0.7) {
          const kind = "APRSUTN"[Math.floor(rand() * 7)]!;
          const num = () => Math.floor(rand() * (rand() < 0.8 ? 40 : 400)).toString(36);
          body += (k ? "," : "") + num() + kind + [num(), num(), num()].slice(0, Math.floor(rand() * 3)).join(".");
        } else body += ALPHABET[Math.floor(rand() * ALPHABET.length)];
      }
      const s = head + body;
      try {
        const r = decodeReplay(s);
        decoded++;
        expect(encodeReplay(r)).toBe(s);
      } catch (e) {
        if (!(e instanceof ReplayError)) throw e;
      }
    }
    expect(decoded).toBeGreaterThan(100);
  });

  it("random input lists encode and decode to themselves, or throw a ReplayError", () => {
    const rand = rng(99);
    const kinds = ["assign", "point", "release", "post", "unpost", "rate", "nuke"] as const;
    for (let n = 0; n < 5000; n++) {
      const inputs: Input[] = [];
      let tick = 0;
      const count = Math.floor(rand() * 30);
      for (let k = 0; k < count; k++) {
        tick += rand() < 0.05 ? -1 : Math.floor(rand() * 200);
        const i = Math.floor(rand() * (rand() < 0.95 ? 30 : 300)), e = Math.floor(rand() * 60), node = Math.floor(rand() * 40);
        const kind = kinds[Math.floor(rand() * kinds.length)]!;
        inputs.push(
          kind === "assign" ? { tick, kind, driftling: i, skill: SKILLS[Math.floor(rand() * SKILLS.length)]! }
            : kind === "point" ? { tick, kind, driftling: i, edge: e }
              : kind === "release" ? { tick, kind, driftling: i }
                : kind === "post" ? { tick, kind, node, edge: e }
                  : kind === "unpost" ? { tick, kind, node }
                    : kind === "rate" ? { tick, kind, rate: Math.floor(rand() * 105) }
                      : { tick, kind },
        );
      }
      const r: Replay = { v: SIM_VERSION, seed: Math.floor(rand() * 10), ticks: tick + 1 + Math.floor(rand() * 10), inputs };
      let s: string;
      try {
        s = encodeReplay(r);
      } catch (e) {
        if (!(e instanceof ReplayError)) throw e;
        continue;
      }
      try {
        expect(decodeReplay(s)).toEqual(r);
      } catch (e) {
        // Only the level-free caps may refuse what encode wrote (an index past 100 driftlings).
        if (!(e instanceof ReplayError)) throw e;
        expect(e.code).toBe("range");
      }
    }
  });

  it("verifying random replays never throws or hangs, and is repeatable", () => {
    const lv = tiny();
    const rand = rng(7);
    for (let n = 0; n < 300; n++) {
      const inputs: Input[] = [];
      let tick = 0;
      for (let k = 0; k < 20; k++) {
        tick += Math.floor(rand() * 30);
        const kind = (["assign", "point", "release", "post", "unpost", "rate", "nuke"] as const)[Math.floor(rand() * 7)]!;
        const i = Math.floor(rand() * 3);
        inputs.push(kind === "assign" ? { tick, kind, driftling: i, skill: SKILLS[Math.floor(rand() * SKILLS.length)]! } : kind === "point" ? { tick, kind, driftling: i, edge: 0 } : kind === "release" ? { tick, kind, driftling: i } : kind === "post" ? { tick, kind, node: Math.floor(rand() * 2), edge: 0 } : kind === "unpost" ? { tick, kind, node: 1 } : kind === "rate" ? { tick, kind, rate: 1 + Math.floor(rand() * 99) } : { tick, kind });
      }
      const r: Replay = { v: SIM_VERSION, seed: n, ticks: 600, inputs };
      const a = verifyReplay(lv, decodeReplay(encodeReplay(r), replayLimits(lv)));
      const b = verifyReplay(lv, r);
      expect(a).toEqual(b);
      expect(a.ticks).toBeLessThanOrEqual(600);
    }
  });
});

/** start ── home, three driftlings. */
function tiny(): PathLevel {
  return {
    id: "tiny", name: "Tiny",
    nodes: [{ pos: [0, 0, 0] }, { pos: [8192, 0, 0], exit: true }],
    edges: [bakeEdge(0, 1, "walk", [[0, 0, 0], [8, 0, 0]])],
    defaults: {}, entrance: { node: 0, edge: 0 },
    driftlings: 3, saveQuota: 2, releaseInterval: 60, skills: { guide: 1, bomber: 1, prism: 1, kite: 1 }, timeLimit: 600, parTime: 400, stars: [2000, 3000],
  };
}

/**
 * A sandbar on the way home (Coral Cove):
 *   0 ──e0── 1 ══e1 (tide, floods at 400 of every 1200)══ 2 ──e2── 3 (home)
 */
function sandbar(): PathLevel {
  const Q = (x: number) => x * 1024;
  return {
    id: "sandbar", name: "Sandbar",
    nodes: [{ pos: [Q(2), Q(10), 0] }, { pos: [Q(6), Q(10), 0] }, { pos: [Q(10), Q(10), 0] }, { pos: [Q(12), Q(10), 0], exit: true }],
    edges: [
      bakeEdge(0, 1, "walk", [[2, 10, 0], [6, 10, 0]]),
      { ...bakeEdge(1, 2, "tide", [[6, 10, 0], [8, 9.6, 0], [10, 10, 0]]), tide: { period: 1200, dry: 400, phase: 0 } },
      bakeEdge(2, 3, "walk", [[10, 10, 0], [12, 10, 0]]),
    ],
    defaults: {}, entrance: { node: 0, edge: 0 }, driftlings: 5, saveQuota: 3, releaseInterval: 60, skills: {}, timeLimit: 6000, parTime: 1500, stars: [3000, 6000],
  };
}

describe("whole runs", () => {
  const levels: [string, PathLevel][] = [["a meadow path", { ...tiny(), timeLimit: 3000 }], ["a sandbar in the cove", sandbar()]];
  for (const [what, lv] of levels) {
    it(`${what}: only a replay that ends as the level does is complete`, () => {
      const sim = new PathSim(lv, 1);
      while (!sim.finished) sim.step();
      expect(sim.tick).toBeLessThan(lv.timeLimit);
      const at = (ticks: number) => verifyReplay(lv, { v: SIM_VERSION, seed: 1, ticks, inputs: [] });
      const whole = at(sim.tick);
      expect(whole).toMatchObject({ complete: true, ticks: sim.tick, saved: sim.stats.saved, passed: true });
      // Cut just after the last one steps home, before its stroll in: it would score more.
      const cut = at(Math.max(...sim.stats.exitTicks) + 1);
      expect(cut.complete).toBe(false);
      expect(cut.saved).toBe(whole.saved);
      expect(cut.score).toBeGreaterThan(whole.score);
      // Run on past the end: the sim stops where the level did.
      const padded = at(sim.tick + 40);
      expect(padded).toMatchObject({ complete: false, ticks: sim.tick, score: whole.score });
    });
  }

  it("a run that times out is complete at the time limit", () => {
    const lv = { ...tiny(), timeLimit: 300 };
    expect(verifyReplay(lv, { v: SIM_VERSION, seed: 1, ticks: 300, inputs: [] })).toMatchObject({ complete: true, ticks: 300 });
    expect(verifyReplay(lv, { v: SIM_VERSION, seed: 1, ticks: 299, inputs: [] }).complete).toBe(false);
  });
});

describe("verifyReplay", () => {
  it("replays a run exactly as the sim played it", () => {
    const lv = tiny();
    const inputs: Input[] = [{ tick: 50, kind: "rate", rate: 90 }, { tick: 120, kind: "assign", driftling: 0, skill: "bomber" }];
    const sim = new PathSim(lv, 5);
    let k = 0;
    while (!sim.finished) {
      while (k < inputs.length && inputs[k]!.tick === sim.tick) sim.push(inputs[k++]!);
      sim.step();
    }
    const v = verifyReplay(lv, { v: SIM_VERSION, seed: 5, ticks: sim.tick, inputs });
    expect(v.hash).toBe(sim.hash());
    expect(v.ticks).toBe(sim.tick);
    expect(v.saved).toBe(2);
    expect(v.dead).toBe(1);
    expect(v.passed).toBe(true);
    expect(v.stats).toEqual(sim.stats);
  });

  it("stops at the replay's end, or at maxTicks", () => {
    const lv = tiny();
    expect(verifyReplay(lv, { v: SIM_VERSION, seed: 1, ticks: 100, inputs: [] }).ticks).toBe(100);
    expect(verifyReplay(lv, { v: SIM_VERSION, seed: 1, ticks: 500, inputs: [] }, { maxTicks: 200 }).ticks).toBe(200);
    expect(verifyReplay(lv, { v: SIM_VERSION, seed: 1, ticks: 100, inputs: [] }).passed).toBe(false);
  });

  it("refuses another sim version and unsorted inputs", () => {
    const lv = tiny();
    expect(() => verifyReplay(lv, { v: SIM_VERSION + 1, seed: 1, ticks: 10, inputs: [] })).toThrow(expect.objectContaining({ code: "version" }));
    expect(() => verifyReplay(lv, { v: SIM_VERSION, seed: 1, ticks: 10, inputs: [{ tick: 5, kind: "nuke" }, { tick: 2, kind: "nuke" }] })).toThrow(expect.objectContaining({ code: "unsorted" }));
  });
});
