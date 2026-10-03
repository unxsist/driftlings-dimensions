import { describe, expect, it } from "vitest";
import { FLAG_RAFT, LState, PADDLE_SPEED, PathSim, QUEUE_GAP, WASH_SPEED, bakeEdge, edgeLen, tideAt, tideDry, type PathLevel, type QVec, type SimEvent, type Skill, type TideCycle } from "../src";

/**
 * Coral Cove's mechanics (a file of their own beside mechanics.test.ts): tide crossings that
 * flood and drain on a cycle, lagoons, and the rafts that paddle across both.
 */
const base = { driftlings: 5, saveQuota: 3, releaseInterval: 60, timeLimit: 60 * 60, parTime: 30 * 60, stars: [5000, 8000] as [number, number] };
const Q = (x: number, y: number, z: number): QVec => [x * 1024, y * 1024, z * 1024];

/**
 * Sandbar:  0 ──e0── 1 ══e1 (tide, `bar` long: 4)══ 2 ──e2── 3 (exit)
 *                    └──e3 (the long way round, with `around`)── 3
 * The junction's default is the sandbar. With `homeAcross`, home is the far shore (2) itself.
 */
function sandbar(tide: TideCycle, opts: { around?: boolean; skills?: PathLevel["skills"]; driftlings?: number; noExit?: boolean; bar?: number; homeAcross?: boolean; releaseInterval?: number } = {}): PathLevel {
  const L = opts.bar ?? 4;
  const edges = [
    bakeEdge(0, 1, "walk", [[2, 10, 0], [6, 10, 0]]),
    { ...bakeEdge(1, 2, "tide", [[6, 10, 0], [6 + L / 2, 9.6, 0], [6 + L, 10, 0]]), tide },
  ];
  if (!opts.homeAcross) edges.push(bakeEdge(2, 3, "walk", [[6 + L, 10, 0], [8 + L, 10, 0]]));
  if (opts.around) edges.push(bakeEdge(1, 3, "walk", [[6, 10, 0], [6, 10, 5], [8 + L, 10, 5], [8 + L, 10, 0]]));
  return {
    id: "sandbar", name: "Sandbar",
    nodes: [{ pos: Q(2, 10, 0) }, { pos: Q(6, 10, 0) }, { pos: Q(6 + L, 10, 0), exit: !!opts.homeAcross }, { pos: Q(8 + L, 10, 0), exit: !opts.noExit && !opts.homeAcross }],
    edges, defaults: { 1: { 0: 1 } }, entrance: { node: 0, edge: 0 }, skills: opts.skills ?? {},
    ...base, driftlings: opts.driftlings ?? 5, releaseInterval: opts.releaseInterval ?? base.releaseInterval, timeLimit: 6000,
  };
}

/** Driftlings standing waiting on a home node (which should never happen: home is home). */
function waitingAtHome(sim: PathSim): number[] {
  const out: number[] = [];
  for (let i = 0; i < sim.stats.spawned; i++) {
    if (sim.lem.state[i] !== LState.WAIT) continue;
    const E = sim.level.edges[sim.lem.edge[i]!]!;
    if (sim.level.nodes[sim.lem.dir[i]! > 0 ? E.a : E.b]!.exit) out.push(i);
  }
  return out;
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

describe("washed back to the shore it came from", () => {
  /**
   * Home across an 8-unit sandbar: d0 stands guide halfway over, d1 walks into it and turns back
   * (heading for the shore it came from), and the water comes in at `dry`. Every tick, d1's
   * state, place and heading.
   */
  function turnedOnTheBar(dry: number, until = Infinity) {
    const sim = new PathSim(sandbar({ period: 4000, dry, phase: 0 }, { bar: 8, homeAcross: true, skills: { guide: 1 }, driftlings: 2, releaseInterval: 120 }));
    const L = sim.lem, len = edgeLen(sim.level.edges[1]!);
    const log: Logged[] = [];
    const d1: { state: number; edge: number; s: number; dir: number }[] = [];
    /** Where each wash ended: [edge, s]. */
    const landed: [number, number][] = [];
    let atHome = 0;
    while (!sim.finished && sim.tick < until) {
      // (Only on the first low tide: a guide standing out there later would hold d1 off for good.)
      if (sim.tick < 4000 && sim.stats.skillsUsed === 0 && L.edge[0] === 1 && L.s[0]! > len / 2) sim.push({ tick: sim.tick, kind: "assign", driftling: 0, skill: "guide" });
      const tick = sim.tick;
      for (const e of sim.step()) {
        log.push({ tick, e });
        if (e.t === "ashore") landed.push([L.edge[e.id]!, L.s[e.id]!]);
      }
      d1[tick] = { state: L.state[1]!, edge: L.edge[1]!, s: L.s[1]!, dir: L.dir[1]! };
      atHome += waitingAtHome(sim).length;
    }
    return { sim, log, d1, len, atHome, landed };
  }
  const turnTick = () => turnedOnTheBar(3999, 3000).log.find((l) => l.e.t === "turn" && l.e.id === 1)!.tick;

  it("turned round by a guide out on the sand, then flooded: back to its own shore, not over to the far one", () => {
    const turn = turnTick();
    const { sim, log, d1, len, atHome } = turnedOnTheBar(turn + 20);
    expect(d1[turn]).toMatchObject({ state: LState.WALK, edge: 1, dir: -1 });
    expect(d1[turn]!.s).toBeGreaterThan(len / 3);
    const wash = log.find((l) => l.e.t === "wash" && l.e.id === 1)!;
    expect(wash.tick).toBe(turn + 20);
    // Ashore where it stepped onto the sand (node 1, s = 0), facing out over the water again.
    const ashore = log.find((l) => l.e.t === "ashore" && l.e.id === 1)!;
    expect(d1[ashore.tick]).toEqual({ state: LState.WAIT, edge: 1, s: 0, dir: 1 });
    expect(ashore.tick - wash.tick).toBeLessThanOrEqual(Math.ceil(d1[turn]!.s / WASH_SPEED) + 1);
    // Never carried across: not a ferry, and nobody waits on the doorstep of home.
    expect(d1.some((x) => x && x.state === LState.WAIT && x.s === len)).toBe(false);
    expect(atHome).toBe(0);
    // Home after the next low tide, both of them (the guide was washed back too).
    expect(savedAt(log, 1)).toBeGreaterThan(4000);
    expect(sim.stats.saved).toBe(2);
    expect(sim.stats.dead).toBe(0);
  });

  it("whenever the flood catches them, everyone washes back to where they came from, and gets home", () => {
    const turn = turnTick();
    let washes = 0;
    for (let dry = turn - 150; dry <= turn + 450; dry += 37) {
      const { sim, atHome, landed } = turnedOnTheBar(dry);
      expect(atHome, `dry ${dry}`).toBe(0);
      expect(sim.stats.saved, `dry ${dry}`).toBe(2);
      // Every wash ends on the shore its Driftling stepped onto the sand from: node 1 (s = 0).
      for (const at of landed) expect(at, `dry ${dry}`).toEqual([1, 0]);
      washes += landed.length;
    }
    expect(washes).toBeGreaterThan(10);
  });

  it("a wash that ends on home brings it home", () => {
    // Out on the sand towards home, then (by hand) washed back towards home as its own shore.
    const lv = sandbar({ period: 6000, dry: 5000, phase: 0 }, { homeAcross: true, driftlings: 1 });
    const a = new PathSim(lv);
    while (a.lem.edge[0] !== 1 || a.lem.s[0]! < 3000) a.step();
    const snap = a.snapshot();
    snap.lem.shore[0] = 2;
    snap.lem.state[0] = LState.WASH;
    const b = new PathSim(lv);
    b.restore(snap);
    const ev: SimEvent[] = [];
    while (b.lem.state[0] === LState.WASH) ev.push(...b.step());
    expect(ev.map((e) => e.t)).toEqual(["ashore", "saved"]);
    expect(b.lem.state[0]).toBe(LState.EXITING);
    expect(b.stats.saved).toBe(1);
  });

  it("steps onto the sand just as the water comes in: it waits there, with no splash", () => {
    // The tick the first Driftling sets foot on the sandbar (the water stays out for ages).
    const probe = new PathSim(sandbar({ period: 3000, dry: 2999, phase: 0 }));
    while (probe.lem.edge[0] !== 1) probe.step();
    expect(probe.lem.s[0]).toBe(0);
    const on = probe.tick - 1;
    // Now the water comes in on the very next tick.
    const sim = new PathSim(sandbar({ period: 3000, dry: on + 1, phase: 0 }));
    const states: number[] = [];
    const log = run(sim, [], (s) => (states[s.tick - 1] = s.lem.state[0]!));
    const tideTalk = log.filter((l) => "id" in l.e && l.e.id === 0 && ["wash", "ashore", "wait"].includes(l.e.t));
    expect(tideTalk.map((l) => [l.tick, l.e.t])).toEqual([[on + 1, "wait"]]);
    expect(states[on + 1]).toBe(LState.WAIT);
    expect(log.some((l) => l.e.t === "wash")).toBe(false);
    expect(sim.stats.saved).toBe(5);
  });
});

describe("the queue at the shore", () => {
  /** Every Driftling's ticks: when it stepped onto the sand (WAIT → WALK), and when the bar drained. */
  function departures(sim: PathSim, upTo: number) {
    const off: { id: number; tick: number }[] = [], drains: number[] = [];
    const was: number[] = [];
    while (sim.tick < upTo && !sim.finished) {
      const tick = sim.tick;
      for (const e of sim.step()) if (e.t === "tide" && !e.high) drains.push(tick);
      for (let i = 0; i < sim.stats.spawned; i++) {
        if (was[i] === LState.WAIT && sim.lem.state[i] === LState.WALK) off.push({ id: i, tick });
        was[i] = sim.lem.state[i]!;
      }
    }
    return { off, drains };
  }

  it("files onto the drained sand one after another, in the order it came", () => {
    // Under water while all five gather (a long flood), then a long low tide: everyone crosses.
    const sim = new PathSim(sandbar({ period: 2400, dry: 1000, phase: 1000 }));
    const { off, drains } = departures(sim, 2000);
    expect(drains[0]).toBe(1400);
    expect(off.map((o) => o.id)).toEqual([0, 1, 2, 3, 4]);
    // The first steps off as the water goes out; each after once the one before is a pace out.
    expect(off[0]!.tick).toBe(drains[0]);
    for (let k = 1; k < off.length; k++) {
      const gap = off[k]!.tick - off[k - 1]!.tick;
      expect(gap).toBeGreaterThanOrEqual(Math.floor(QUEUE_GAP / 21));
      expect(gap).toBeLessThanOrEqual(Math.ceil(QUEUE_GAP / 19) + 1);
    }
    run(sim);
    expect(sim.stats.saved).toBe(5);
  });

  it("a short low tide carries only so many: the rest wait for the next, and none is caught out", () => {
    // A 4-unit bar takes the slowest about 216 ticks; dry 260 leaves room for only two or three.
    const sim = new PathSim(sandbar({ period: 1200, dry: 260, phase: 260 }));
    const log = run(sim);
    const first = log.filter((l) => l.e.t === "saved" && l.tick < 1200 + 400).length;
    expect(first).toBeGreaterThanOrEqual(1);
    expect(first).toBeLessThan(5);
    // Queued Driftlings only step off with time to get across: nobody is washed back.
    expect(log.some((l) => l.e.t === "wash")).toBe(false);
    expect(sim.stats.saved).toBe(5);
  });

  it("one reaching the shore while others still queue joins the back of the queue", () => {
    // Under water until tick 520: the first four gather; the fifth reaches the shore as they file off.
    const sim = new PathSim(sandbar({ period: 3000, dry: 1600, phase: 2480 }));
    let joined = -1, who = -1;
    while (!sim.finished && joined < 0) {
      const tick = sim.tick;
      for (const e of sim.step()) if (e.t === "wait" && sim.open[1] === 1) [joined, who] = [tick, e.id];
    }
    expect(joined).toBeGreaterThanOrEqual(520);
    expect(who).toBe(4);
    // It steps off last, behind the four.
    const off: number[] = [];
    while (!sim.finished && off.length < 5) {
      sim.step();
      for (let i = 0; i < 5; i++) if (!off.includes(i) && sim.lem.state[i] === LState.WALK && sim.lem.edge[i] === 1) off.push(i);
    }
    expect(off.at(-1)).toBe(4);
    run(sim);
    expect(sim.stats.saved).toBe(5);
  });

  it("a raft-bearer doesn't wait its turn", () => {
    const sim = new PathSim(sandbar({ period: 2400, dry: 1000, phase: 1000 }, { skills: { raft: 1 } }));
    while (sim.tick < 1401) sim.step();
    expect(sim.lem.state[4]).toBe(LState.WAIT);
    sim.push({ tick: sim.tick, kind: "assign", driftling: 4, skill: "raft" });
    sim.step();
    expect(sim.lem.state[4]).toBe(LState.WALK);
    expect(sim.lem.state[3]).toBe(LState.WAIT);
  });
});

describe("rafts and the tide", () => {
  it("a raft given while it's being washed back: it paddles on at once, the way it was going", () => {
    const sim = new PathSim(sandbar({ period: 1200, dry: 400, phase: 0 }, { skills: { raft: 1 } }));
    while (sim.lem.state[0] !== LState.WASH) sim.step();
    sim.step();
    expect(sim.canAssign(0, "raft")).toBe(true);
    const s0 = sim.lem.s[0]!;
    sim.push({ tick: sim.tick, kind: "assign", driftling: 0, skill: "raft" });
    const ev = sim.step();
    expect(ev.some((e) => e.t === "paddle" && e.id === 0)).toBe(true);
    expect(sim.lem.state[0]).toBe(LState.PADDLE);
    expect(sim.lem.s[0]).toBe(s0 + PADDLE_SPEED);
    const log = run(sim);
    // Never stands about with a raft: over the water and home before the next low tide.
    expect(log.some((l) => l.e.t === "wait" && l.e.id === 0)).toBe(false);
    expect(savedAt(log, 0)).toBeLessThan(1200);
    expect(sim.lem.flags[0]! & FLAG_RAFT).toBe(FLAG_RAFT);
    expect(sim.skills.raft).toBe(0);
    expect(sim.stats.saved).toBe(5);
  });

  it("a raft-bearer never stands waiting at high tide: it pushes off", () => {
    const lv = sandbar({ period: 1200, dry: 400, phase: 400 });
    const a = new PathSim(lv);
    while (a.lem.state[0] !== LState.WAIT) a.step();
    const snap = a.snapshot();
    snap.lem.flags[0] = snap.lem.flags[0]! | FLAG_RAFT;
    const b = new PathSim(lv);
    b.restore(snap);
    expect(b.step().some((e) => e.t === "paddle" && e.id === 0)).toBe(true);
    expect(b.lem.state[0]).toBe(LState.PADDLE);
  });
});

describe("one guide to a shore", () => {
  it("a second waiter can't be made a guide where one already stands", () => {
    const sim = new PathSim(sandbar({ period: 3000, dry: 400, phase: 400 }, { around: true, skills: { guide: 3 } }));
    while (sim.stats.spawned < 3 || sim.lem.state[2] !== LState.WAIT) sim.step();
    expect(sim.whyNot(1, "guide")).toBeNull();
    sim.push({ tick: sim.tick, kind: "assign", driftling: 0, skill: "guide" });
    sim.step();
    expect(sim.guideAt(1)).toBe(0);
    expect(sim.whyNot(1, "guide")).toBe("guided");
    expect(sim.whyNot(2, "guide")).toBe("guided");
    // Asked anyway (an old replay, say): nothing happens, and no guide is spent.
    sim.push({ tick: sim.tick, kind: "assign", driftling: 1, skill: "guide" });
    sim.step();
    expect(sim.lem.state[1]).toBe(LState.WAIT);
    expect(sim.skills.guide).toBe(2);
    // The shore's one guide answers the junction: an arrow points it, the signpost lets it go.
    sim.push({ tick: sim.tick, kind: "post", node: 1, edge: 3 });
    sim.step();
    expect(sim.lem.gEdge[0]).toBe(3);
    sim.push({ tick: sim.tick, kind: "unpost", node: 1 });
    sim.step();
    expect(sim.guideAt(1)).toBe(-1);
    for (let i = 0; i < sim.stats.spawned; i++) expect(sim.lem.state[i]).not.toBe(LState.GUIDE);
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
