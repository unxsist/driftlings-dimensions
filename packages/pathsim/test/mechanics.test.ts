import { describe, expect, it } from "vitest";
import { LState, PathSim, bakeEdge, type PathLevel, type SimEvent } from "../src";

/**
 * Crumbling paths and switch gates, on two small islands.
 *
 *   crumble:  0 ──e0── 1 ══e1 (crumble, holds 3)══ 2 (exit)
 *
 *   gate:     0 ──e0── 1 ──e1 (gate, switch at 3)── 2 (exit)
 *                      └──e2── 3 (switch, a dead end)
 */
const base = { driftlings: 5, saveQuota: 3, releaseInterval: 60, timeLimit: 60 * 60, parTime: 30 * 60, stars: [5000, 8000] as [number, number] };

function crumbleLevel(crossings?: number): PathLevel {
  return {
    id: "crumble", name: "Crumble",
    nodes: [{ pos: [0, 10240, 0] }, { pos: [6144, 10240, 0] }, { pos: [12288, 10240, 0], exit: true }],
    edges: [bakeEdge(0, 1, "walk", [[0, 10, 0], [6, 10, 0]]), { ...bakeEdge(1, 2, "crumble", [[6, 10, 0], [12, 10, 0]]), crossings }],
    defaults: {}, entrance: { node: 0, edge: 0 }, skills: { guide: 1 }, ...base,
  };
}

function gateLevel(): PathLevel {
  return {
    id: "gate", name: "Gate",
    nodes: [{ pos: [0, 10240, 0] }, { pos: [6144, 10240, 0] }, { pos: [12288, 10240, 0], exit: true }, { pos: [6144, 10240, 6144], pad: true }],
    edges: [bakeEdge(0, 1, "walk", [[0, 10, 0], [6, 10, 0]]), { ...bakeEdge(1, 2, "gate", [[6, 10, 0], [12, 10, 0]]), pad: 3 }, bakeEdge(1, 3, "walk", [[6, 10, 0], [6, 10, 6]])],
    // Arriving from the start, a junction prefers the gate (when it's open).
    defaults: { 1: { 0: 1 } }, entrance: { node: 0, edge: 0 }, skills: { guide: 1 }, ...base,
  };
}

function run(sim: PathSim, hook?: (sim: PathSim, ev: SimEvent[]) => void) {
  const all: SimEvent[] = [];
  while (!sim.finished) {
    const ev = sim.step();
    all.push(...ev);
    hook?.(sim, ev);
  }
  return all;
}

describe("crumbling paths", () => {
  it("holds three crossings, then falls away behind the last", () => {
    const sim = new PathSim(crumbleLevel());
    const ev = run(sim);
    expect(sim.stats.saved).toBe(3);
    const cracks = ev.filter((e) => e.t === "crack").map((e) => (e as { left: number }).left);
    expect(cracks).toEqual([2, 1, 0]);
    expect(ev.filter((e) => e.t === "crumble")).toHaveLength(1);
    expect(sim.open[1]).toBe(0);
  });

  it("holds as many as the level says", () => {
    const sim = new PathSim(crumbleLevel(5));
    run(sim);
    expect(sim.stats.saved).toBe(5);
  });

  it("is deterministic and survives a snapshot", () => {
    const a = new PathSim(crumbleLevel());
    for (let k = 0; k < 400; k++) a.step();
    const snap = a.snapshot(), h = a.hash();
    run(a);
    const b = new PathSim(crumbleLevel());
    b.restore(snap);
    expect(b.hash()).toBe(h);
    run(b);
    expect(b.hash()).toBe(a.hash());
  });
});

describe("switch gates", () => {
  it("stays shut with nobody on the switch: nobody gets home", () => {
    const sim = new PathSim(gateLevel());
    run(sim);
    expect(sim.stats.saved).toBe(0);
  });

  it("a guide on the switch holds it open for everyone else", () => {
    const sim = new PathSim(gateLevel());
    let opened = false;
    const ev = run(sim, (s) => {
      // The first one, on the spur near the switch: stand there.
      const L = s.lem;
      if (L.state[0] === LState.WALK && L.edge[0] === 2 && L.dir[0] === 1 && L.s[0]! > 4500 && s.canAssign(0, "guide")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "guide" });
      if (s.open[1]) opened = true;
    });
    expect(opened).toBe(true);
    expect(ev.some((e) => e.t === "gate" && e.open)).toBe(true);
    expect(sim.lem.state[0]).toBe(LState.GUIDE);
    expect(sim.stats.saved).toBe(4);
  });

  it("swings shut again when the guide steps off", () => {
    const sim = new PathSim(gateLevel());
    let released = false;
    const ev = run(sim, (s) => {
      const L = s.lem;
      if (L.state[0] === LState.WALK && L.edge[0] === 2 && L.dir[0] === 1 && L.s[0]! > 4500 && s.canAssign(0, "guide")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "guide" });
      if (!released && s.open[1] && s.tick > 600) {
        released = true;
        s.push({ tick: s.tick, kind: "release", driftling: 0 });
      }
    });
    const gates = ev.filter((e) => e.t === "gate").map((e) => (e as { open: boolean }).open);
    expect(gates).toEqual([true, false]);
    expect(sim.open[1]).toBe(0);
  });
});
