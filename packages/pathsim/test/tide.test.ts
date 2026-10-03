import { describe, expect, it } from "vitest";
import { FLAG_RAFT, LState, PADDLE_SPEED, PathSim, WASH_SPEED, bakeEdge, edgeLen, tideAt, tideDry, type PathLevel, type QVec, type SimEvent, type Skill, type TideCycle } from "../src";

/**
 * Coral Cove's mechanics (a file of their own beside mechanics.test.ts): tide crossings that
 * flood and drain on a cycle, lagoons, and the rafts that paddle across both.
 */
const base = { driftlings: 5, saveQuota: 3, releaseInterval: 60, timeLimit: 60 * 60, parTime: 30 * 60, stars: [5000, 8000] as [number, number] };
const Q = (x: number, y: number, z: number): QVec => [x * 1024, y * 1024, z * 1024];

/**
 * Sandbar:  0 ──e0── 1 ══e1 (tide, 4 long)══ 2 ──e2── 3 (exit)
 *                    └──e3 (the long way round, with `around`)── 3
 * The junction's default is the sandbar.
 */
function sandbar(tide: TideCycle, opts: { around?: boolean; skills?: PathLevel["skills"]; driftlings?: number; noExit?: boolean } = {}): PathLevel {
  const edges = [
    bakeEdge(0, 1, "walk", [[2, 10, 0], [6, 10, 0]]),
    { ...bakeEdge(1, 2, "tide", [[6, 10, 0], [8, 9.6, 0], [10, 10, 0]]), tide },
    bakeEdge(2, 3, "walk", [[10, 10, 0], [12, 10, 0]]),
  ];
  if (opts.around) edges.push(bakeEdge(1, 3, "walk", [[6, 10, 0], [6, 10, 5], [12, 10, 5], [12, 10, 0]]));
  return {
    id: "sandbar", name: "Sandbar",
    nodes: [{ pos: Q(2, 10, 0) }, { pos: Q(6, 10, 0) }, { pos: Q(10, 10, 0) }, { pos: Q(12, 10, 0), exit: !opts.noExit }],
    edges, defaults: { 1: { 0: 1 } }, entrance: { node: 0, edge: 0 }, skills: opts.skills ?? {},
    ...base, driftlings: opts.driftlings ?? 5, timeLimit: 6000,
  };
}

/**
 * Lagoon:  0 ──e0── 1 ≈≈e1 (lagoon)≈≈ 2 ──e2── 3 (exit)
 *                    └──e3── 4 (a dead end, the junction's default)
 */
function lagoon(): PathLevel {
  return {
    id: "lagoon", name: "Lagoon",
    nodes: [{ pos: Q(0, 10, 0) }, { pos: Q(5, 10, 0) }, { pos: Q(11, 10, 0) }, { pos: Q(14, 10, 0), exit: true }, { pos: Q(5, 10, 5) }],
    edges: [
      bakeEdge(0, 1, "walk", [[0, 10, 0], [5, 10, 0]]),
      bakeEdge(1, 2, "lagoon", [[5, 10, 0], [8, 9.4, 0], [11, 10, 0]]),
      bakeEdge(2, 3, "walk", [[11, 10, 0], [14, 10, 0]]),
      bakeEdge(1, 4, "walk", [[5, 10, 0], [5, 10, 5]]),
    ],
    defaults: { 1: { 0: 3 } }, entrance: { node: 0, edge: 0 }, skills: { raft: 2 },
    ...base, timeLimit: 3000,
  };
}

type Logged = { tick: number; e: SimEvent };

/** Run to the end, giving each its skill as soon as it can take it; every event with its tick. */
function run(sim: PathSim, gifts: { who: number; skill: Skill }[] = [], each?: (sim: PathSim) => void): Logged[] {
  const log: Logged[] = [];
  const done = gifts.map(() => false);
  while (!sim.finished) {
    gifts.forEach((g, k) => {
      if (!done[k] && sim.canAssign(g.who, g.skill)) {
        sim.push({ tick: sim.tick, kind: "assign", driftling: g.who, skill: g.skill });
        done[k] = true;
      }
    });
    const tick = sim.tick;
    for (const e of sim.step()) log.push({ tick, e });
    each?.(sim);
  }
  return log;
}

const savedAt = (log: Logged[], id: number) => log.find((l) => l.e.t === "saved" && l.e.id === id)?.tick ?? Infinity;

describe("tide cycles", () => {
  it("is dry for the first part of each period, counted from its phase", () => {
    const c = { period: 600, dry: 200, phase: 0 };
    expect([0, 199, 200, 599, 600, 799, 800].map((t) => tideDry(c, t))).toEqual([true, true, false, false, true, true, false]);
    const late = { period: 600, dry: 200, phase: 500 };
    expect([0, 99, 100, 299, 300].map((t) => tideDry(late, t))).toEqual([false, false, true, true, false]);
    expect(tideAt(late, 0)).toBe(500);
  });

  it("starts the way its cycle says, and turns exactly at each change", () => {
    const sim = new PathSim(sandbar({ period: 600, dry: 300, phase: 450 }, { noExit: true }));
    expect(sim.flooded(1)).toBe(true);
    const turns: [number, boolean][] = [];
    for (let k = 0; k < 2000; k++) {
      const tick = sim.tick;
      for (const e of sim.step()) if (e.t === "tide") turns.push([tick, e.high]);
    }
    // 450 ticks into its cycle at the start: dry at tick 150, under water at 450, dry at 750…
    expect(turns).toEqual([[150, false], [450, true], [750, false], [1050, true], [1350, false], [1650, true], [1950, false]]);
  });
});

describe("tide crossings", () => {
  it("under water: walkers wait at the shore, then cross once it's dry", () => {
    // Under water until tick 400 (the first walker reaches the shore at about 300), then dry for 800.
    const sim = new PathSim(sandbar({ period: 1200, dry: 800, phase: 800 }));
    let waiting = 0;
    const log = run(sim, [], (s) => {
      if (s.tick === 380) for (let i = 0; i < s.stats.spawned; i++) if (s.lem.state[i] === LState.WAIT) waiting++;
    });
    expect(waiting).toBeGreaterThanOrEqual(1);
    const waits = log.filter((l) => l.e.t === "wait");
    expect(waits.length).toBeGreaterThanOrEqual(1);
    expect(waits.every((l) => l.tick < 400)).toBe(true);
    expect(log.some((l) => l.e.t === "wash")).toBe(false);
    // Nobody is hurt by the water, and everyone gets home.
    expect(sim.stats.dead).toBe(0);
    expect(sim.stats.saved).toBe(5);
    expect(savedAt(log, 0)).toBeGreaterThan(400);
  });

  it("caught out as it floods: washed back to the shore it set off from, to wait there", () => {
    // Dry until tick 400: the first walker is out on the sandbar when the water comes in.
    const sim = new PathSim(sandbar({ period: 1200, dry: 400, phase: 0 }));
    const states: number[] = [];
    const log = run(sim, [], (s) => states.push(s.lem.state[0]!));
    const wash = log.find((l) => l.e.t === "wash" && l.e.id === 0)!;
    expect(wash.tick).toBe(400);
    // It floats back, comes ashore on the near shore and waits there for low water.
    const ashore = log.find((l) => l.e.t === "ashore" && l.e.id === 0)!;
    expect(ashore.tick).toBeGreaterThan(400);
    expect(sim.level.edges[(ashore.e as { edge: number }).edge]!.kind).toBe("tide");
    expect(log.some((l) => l.e.t === "wait" && l.e.id === 0 && l.tick === ashore.tick)).toBe(true);
    expect(states[ashore.tick + 10]).toBe(LState.WAIT);
    expect(states.includes(LState.WASH)).toBe(true);
    expect(sim.stats.dead).toBe(0);
    expect(sim.stats.saved).toBe(5);
    // Home only after the next low tide.
    expect(savedAt(log, 0)).toBeGreaterThan(1200);
  });

  it("washes back at its own pace, toward the shore it came from", () => {
    const sim = new PathSim(sandbar({ period: 1200, dry: 400, phase: 0 }));
    let s0 = -1, ticks = 0;
    while (!sim.finished && sim.tick < 1200) {
      sim.step();
      if (sim.lem.state[0] === LState.WASH) {
        if (s0 >= 0) expect(sim.lem.s[0]!).toBe(s0 - WASH_SPEED);
        s0 = sim.lem.s[0]!;
        ticks++;
      }
    }
    expect(ticks).toBeGreaterThan(10);
    expect(sim.lem.s[0]).toBe(0);
  });

  it("a raft paddles across at high tide while the others wait", () => {
    // Under water until tick 800.
    const sim = new PathSim(sandbar({ period: 1200, dry: 400, phase: 400 }, { skills: { raft: 1 } }));
    let paddled = 0;
    const log = run(sim, [{ who: 0, skill: "raft" }], (s) => {
      if (s.lem.state[0] === LState.PADDLE) paddled++;
    });
    expect(sim.lem.flags[0]! & FLAG_RAFT).toBe(FLAG_RAFT);
    const len = edgeLen(sim.level.edges[1]!);
    expect(paddled).toBeGreaterThanOrEqual(Math.floor(len / PADDLE_SPEED) - 1);
    expect(paddled).toBeLessThanOrEqual(Math.ceil(len / PADDLE_SPEED) + 1);
    expect(log.filter((l) => l.e.t === "paddle").map((l) => (l.e as { id: number }).id)).toEqual([0]);
    expect(savedAt(log, 0)).toBeLessThan(800);
    for (let i = 1; i < 5; i++) expect(savedAt(log, i)).toBeGreaterThan(800);
    expect(sim.stats.saved).toBe(5);
    expect(sim.skills.raft).toBe(0);
  });

  it("a Driftling waiting at the shore pushes off as soon as it's given a raft", () => {
    const sim = new PathSim(sandbar({ period: 1200, dry: 400, phase: 400 }, { skills: { raft: 1 } }));
    while (sim.lem.state[0] !== LState.WAIT) sim.step();
    expect(sim.canAssign(0, "raft")).toBe(true);
    sim.push({ tick: sim.tick, kind: "assign", driftling: 0, skill: "raft" });
    const ev = sim.step();
    expect(ev.some((e) => e.t === "paddle" && e.id === 0)).toBe(true);
    expect(sim.lem.state[0]).toBe(LState.PADDLE);
  });

  it("a raft caught on the sandbar as it floods paddles on; once it's dry it walks", () => {
    const sim = new PathSim(sandbar({ period: 1200, dry: 400, phase: 0 }, { skills: { raft: 1 } }));
    const log = run(sim, [{ who: 0, skill: "raft" }]);
    expect(log.some((l) => l.e.t === "wash" && l.e.id === 0)).toBe(false);
    expect(log.find((l) => l.e.t === "paddle" && l.e.id === 0)!.tick).toBe(400);
    expect(savedAt(log, 0)).toBeLessThan(800);
  });

  it("a guide at the shore can turn the waiting crowd the long way round", () => {
    const sim = new PathSim(sandbar({ period: 3000, dry: 400, phase: 400 }, { around: true, skills: { guide: 1 } }));
    // Three waiting: the first becomes the shore's guide, and points the long way round.
    while (sim.stats.spawned < 3 || sim.lem.state[2] !== LState.WAIT) sim.step();
    sim.push({ tick: sim.tick, kind: "assign", driftling: 0, skill: "guide" });
    sim.step();
    expect(sim.lem.state[0]).toBe(LState.GUIDE);
    expect(sim.lem.gNode[0]).toBe(1);
    sim.push({ tick: sim.tick, kind: "point", driftling: 0, edge: 3 });
    const log = run(sim);
    // The others go round, home long before the water goes out (at 2600).
    const saves = log.filter((l) => l.e.t === "saved");
    expect(saves.length).toBe(4);
    expect(saves.every((l) => l.tick < 2600)).toBe(true);
  });

  it("is deterministic, and survives a snapshot while some wash back and some wait", () => {
    const lv = () => sandbar({ period: 1200, dry: 400, phase: 0 }, { driftlings: 8 });
    const a = new PathSim(lv());
    while (a.tick < 470) a.step();
    let washing = 0, waiting = 0;
    for (let i = 0; i < a.stats.spawned; i++) {
      if (a.lem.state[i] === LState.WASH) washing++;
      if (a.lem.state[i] === LState.WAIT) waiting++;
    }
    expect(washing).toBeGreaterThan(0);
    expect(waiting).toBeGreaterThan(0);
    const snap = a.snapshot(), h = a.hash();
    const b = new PathSim(lv());
    b.restore(snap);
    expect(b.hash()).toBe(h);
    expect(b.flooded(1)).toBe(a.flooded(1));
    run(a);
    run(b);
    expect(b.hash()).toBe(a.hash());
    expect(b.stats.saved).toBe(8);
  });
});

describe("lagoons and rafts", () => {
  it("only raft-bearers cross a lagoon (and take it whenever they meet one)", () => {
    const sim = new PathSim(lagoon());
    const log = run(sim, [{ who: 0, skill: "raft" }, { who: 2, skill: "raft" }]);
    expect(sim.lem.state[0]).toBe(LState.SAVED);
    expect(sim.lem.state[2]).toBe(LState.SAVED);
    expect(sim.stats.saved).toBe(2);
    expect(log.filter((l) => l.e.t === "paddle").map((l) => (l.e as { id: number }).id)).toEqual([0, 2]);
    expect(log.filter((l) => l.e.t === "ashore").map((l) => (l.e as { id: number }).id)).toEqual([0, 2]);
  });

  it("a raft in a snapshot stays a raft", () => {
    const a = new PathSim(lagoon());
    while (!a.canAssign(0, "raft")) a.step();
    a.push({ tick: a.tick, kind: "assign", driftling: 0, skill: "raft" });
    for (let k = 0; k < 300; k++) a.step();
    const b = new PathSim(lagoon());
    b.restore(a.snapshot());
    run(a);
    run(b);
    expect(b.hash()).toBe(a.hash());
    expect(b.stats.saved).toBe(1);
  });
});
