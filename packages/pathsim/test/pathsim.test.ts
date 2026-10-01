import { describe, expect, it } from "vitest";
import { Cause, LState, PathSim, bakeEdge, score3, type Input, type PathLevel } from "../src";

/**
 * A toy island:
 *
 *   0 ──e0── 1 ──e1── 2 ~~e2 (drop, 6 high)~~> 3 ──e4── 5 (exit)
 *            │
 *            └──e3 (bridge, closed)── 4 (exit)
 *            └──e5 (blast, closed)── 6 ──e6── 4
 *
 * Node 1's default (arriving along e0) is e1: toward the cliff.
 */
function toy(extra: Partial<PathLevel> = {}): PathLevel {
  const e0 = bakeEdge(0, 1, "walk", [[0, 10, 0], [6, 10, 0]]);
  const e1 = bakeEdge(1, 2, "walk", [[6, 10, 0], [12, 10, 0]]);
  const e2 = bakeEdge(2, 3, "drop", [[12, 10, 0], [13, 7, 0], [13.5, 4, 0]], { oneWay: true, drop: 6 });
  const e3 = bakeEdge(1, 4, "bridge", [[6, 10, 0], [6, 10, 5]]);
  const e4 = bakeEdge(3, 5, "walk", [[13.5, 4, 0], [18, 4, 0]]);
  const e5 = bakeEdge(1, 6, "blast", [[6, 10, 0], [6, 10, -2]]);
  const e6 = bakeEdge(6, 4, "walk", [[6, 10, -2], [2, 10, -2], [2, 10, 5], [6, 10, 5]], { route: "hard" });
  return {
    id: "toy", name: "Toy",
    nodes: [{ pos: [0, 10240, 0] }, { pos: [6144, 10240, 0] }, { pos: [12288, 10240, 0] }, { pos: [13824, 4096, 0] }, { pos: [6144, 10240, 5120], exit: true }, { pos: [18432, 4096, 0], exit: true }, { pos: [6144, 10240, -2048] }],
    edges: [e0, e1, e2, e3, e4, e5, e6],
    defaults: { 1: { 0: 1 } },
    entrance: { node: 0, edge: 0 },
    driftlings: 5, saveQuota: 3, releaseInterval: 90,
    skills: { guide: 2, builder: 1, floater: 3, bomber: 1, climber: 1, wisp: 1 },
    timeLimit: 60 * 60, parTime: 30 * 60, stars: [5000, 8000],
    ...extra,
  };
}

function run(sim: PathSim, until = 60 * 60, hook?: (sim: PathSim) => void) {
  while (!sim.finished && sim.tick < until) {
    hook?.(sim);
    sim.step();
  }
  return sim;
}

describe("path sim", () => {
  it("walks the default way: off the cliff, splat", () => {
    const sim = run(new PathSim(toy()));
    expect(sim.stats.saved).toBe(0);
    expect(sim.stats.dead).toBe(5);
    for (let i = 0; i < 5; i++) expect(sim.lem.cause[i]).toBe(Cause.SPLAT);
  });

  it("a floater drifts down the drop and walks home", () => {
    const sim = new PathSim(toy());
    run(sim, 60 * 60, (s) => {
      if (s.stats.spawned > 0 && s.lem.state[0] === LState.WALK && s.canAssign(0, "floater")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "floater" });
    });
    expect(sim.lem.state[0]).toBe(LState.SAVED);
    expect(sim.stats.saved).toBe(1);
  });

  it("a builder bridges the gap; a guide sends everyone over it", () => {
    const sim = new PathSim(toy());
    let guided = false;
    run(sim, 60 * 60, (s) => {
      const L = s.lem;
      if (s.stats.spawned === 1 && L.state[0] === LState.WALK && s.canAssign(0, "builder")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "builder" });
      if (s.stats.spawned >= 2 && L.state[1] === LState.WALK && L.s[1]! > 6144 - 1500 && s.canAssign(1, "guide")) s.push({ tick: s.tick, kind: "assign", driftling: 1, skill: "guide" });
      if (!guided && s.guideNode(1) === 1) {
        s.push({ tick: s.tick, kind: "point", driftling: 1, edge: 3 });
        guided = true;
      }
    });
    expect(sim.open[3]).toBe(1);
    expect(sim.stats.linksOpened).toBe(1);
    // Everyone but the guide gets home over the bridge.
    expect(sim.stats.saved).toBe(4);
    expect(sim.lem.state[1]).toBe(LState.GUIDE);
  });

  it("a signpost planted at a junction is taken by the next plain walker", () => {
    const sim = new PathSim(toy());
    // Before anyone arrives: plant a post at node 1 pointing over the (closed) blast edge… no,
    // along e3 — and give driftling 0 a builder so it opens the bridge first.
    sim.push({ tick: 0, kind: "post", node: 1, edge: 3 });
    run(sim, 60 * 60, (s) => {
      if (s.stats.spawned === 1 && s.lem.state[0] === LState.WALK && s.canAssign(0, "builder")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "builder" });
    });
    // The builder (carrying a kit) walks past the post; driftling 1 takes it.
    expect(sim.lem.state[1]).toBe(LState.GUIDE);
    expect(sim.lem.gNode[1]).toBe(1);
    expect(sim.skills.guide).toBe(1);
    expect(sim.stats.saved).toBe(4);
  });

  it("a waiting post reserves a guide; pulling it up gives it back", () => {
    const sim = new PathSim(toy());
    sim.push({ tick: 0, kind: "post", node: 1, edge: 3 });
    sim.push({ tick: 0, kind: "post", node: 2, edge: 1 });
    sim.step();
    expect(sim.left("guide")).toBe(0);
    // A third post doesn't fit.
    sim.push({ tick: 1, kind: "post", node: 3, edge: 4 });
    sim.step();
    expect(sim.posts[3]).toBe(-1);
    sim.push({ tick: 2, kind: "unpost", node: 2 });
    sim.step();
    expect(sim.left("guide")).toBe(1);
    // Snapshots carry the posts.
    const snap = sim.snapshot();
    const b = new PathSim(toy());
    b.restore(snap);
    expect(b.hash()).toBe(sim.hash());
  });

  it("a released guide rejoins the crowd along the way it pointed", () => {
    const sim = new PathSim(toy());
    let step = 0;
    run(sim, 60 * 60, (s) => {
      const L = s.lem;
      if (step === 0 && s.stats.spawned === 1 && L.state[0] === LState.WALK) { s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "builder" }); step = 1; }
      if (step === 1 && s.stats.spawned >= 2 && L.state[1] === LState.WALK && L.s[1]! > 6144 - 1500) { s.push({ tick: s.tick, kind: "assign", driftling: 1, skill: "guide" }); step = 2; }
      if (step === 2 && s.guideNode(1) === 1) { s.push({ tick: s.tick, kind: "point", driftling: 1, edge: 3 }); step = 3; }
      if (step === 3 && s.stats.spawned === 5 && s.lem.state[4] !== LState.ARRIVE && s.lem.state[4] !== LState.WALK || (step === 3 && s.stats.saved >= 3)) {
        s.push({ tick: s.tick, kind: "release", driftling: 1 });
        step = 4;
      }
    });
    expect(sim.stats.saved).toBe(5);
  });

  it("a guide standing mid-path turns walkers back", () => {
    const sim = new PathSim(toy({ driftlings: 2, releaseInterval: 200 }));
    let seen = 0;
    run(sim, 1500, (s) => {
      const L = s.lem;
      if (s.stats.spawned === 1 && L.state[0] === LState.WALK && L.s[0]! > 1500 && s.canAssign(0, "guide")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "guide" });
      if (s.stats.spawned === 2 && L.state[1] === LState.WALK && L.dir[1] === -1) seen++;
    });
    expect(sim.lem.state[0]).toBe(LState.GUIDE);
    expect(seen).toBeGreaterThan(0);
  });

  it("a bomber blasts a closed way open: a hero", () => {
    const sim = new PathSim(toy({ driftlings: 3 }));
    run(sim, 60 * 60, (s) => {
      const L = s.lem;
      // Light it just before it reaches the junction by the blast wall.
      if (s.stats.spawned === 1 && L.state[0] === LState.WALK && L.s[0]! > 5 * 1024 - 20 * 60 * 5 && s.canAssign(0, "bomber")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "bomber" });
    });
    expect(sim.open[5]).toBe(1);
    expect(sim.stats.heroes).toBe(1);
    expect(sim.lem.cause[0]).toBe(Cause.EXPLODED);
  });

  it("is deterministic, and rewinds exactly", () => {
    const inputs: Input[] = [{ tick: 200, kind: "assign", driftling: 0, skill: "floater" }, { tick: 300, kind: "rate", rate: 80 }];
    const go = () => {
      const s = new PathSim(toy(), 7);
      for (const i of inputs) s.push(i);
      return run(s).hash();
    };
    expect(go()).toBe(go());
    const s = new PathSim(toy(), 7);
    for (const i of inputs) s.push(i);
    run(s, 250);
    const snap = s.snapshot();
    run(s, 900);
    const h = s.hash();
    s.restore(snap);
    s.push(inputs[1]!);
    run(s, 900);
    expect(s.hash()).toBe(h);
  });

  it("scores routes, technique and speed", () => {
    const sim = new PathSim(toy());
    run(sim, 60 * 60, (s) => {
      if (s.stats.spawned === 1 && s.lem.state[0] === LState.WALK && s.canAssign(0, "builder")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "builder" });
      for (let i = 1; i < s.stats.spawned; i++) if (s.lem.state[i] === LState.WALK && s.canAssign(i, "floater")) s.push({ tick: s.tick, kind: "assign", driftling: i, skill: "floater" });
    });
    const sc = score3(sim.level, sim.stats, sim.tick, sim.skills);
    expect(sc.passed).toBe(true);
    expect(sc.technique).toBeGreaterThan(0);
    expect(sc.total).toBeGreaterThan(sc.base);
  });

  it("climbers take the wall, wisps float up; float stones lift everyone", () => {
    const mk = (stone: boolean): PathLevel => ({
      id: "up", name: "Up",
      nodes: [{ pos: [0, 0, 0] }, { pos: [4096, 0, 0] }, { pos: [4096, 6144, 1024], exit: true }, { pos: [6144, 6144, 0], exit: true }, { pos: [8192, 0, 0] }],
      edges: [
        bakeEdge(0, 1, "walk", [[0, 0, 0], [4, 0, 0]]),
        bakeEdge(1, 2, "climb", [[4, 0, 0], [4, 3, 0.5], [4, 6, 1]], { oneWay: true }),
        bakeEdge(1, 3, "lift", [[4, 0, 0], [5, 3, 0], [6, 6, 0]], { oneWay: true, stone }),
        bakeEdge(1, 4, "walk", [[4, 0, 0], [8, 0, 0]]),
      ],
      defaults: { 1: { 0: stone ? 2 : 3 } }, entrance: { node: 0, edge: 0 },
      driftlings: 3, saveQuota: 1, releaseInterval: 120, skills: { climber: 1, wisp: 1 }, timeLimit: 3000, parTime: 3000, stars: [1, 2],
    });
    const sim = new PathSim(mk(false));
    run(sim, 3000, (s) => {
      if (s.stats.spawned >= 1 && s.lem.state[0] === LState.WALK && s.canAssign(0, "climber")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "climber" });
      if (s.stats.spawned >= 2 && s.lem.state[1] === LState.WALK && s.canAssign(1, "wisp")) s.push({ tick: s.tick, kind: "assign", driftling: 1, skill: "wisp" });
    });
    expect(sim.lem.state[0]).toBe(LState.SAVED);
    expect(sim.lem.state[1]).toBe(LState.SAVED);
    // The third, with nothing, paces the dead end.
    expect(sim.lem.state[2]).toBe(LState.WALK);
    const stones = run(new PathSim(mk(true)), 3000);
    expect(stones.stats.saved).toBe(3);
  });
});

describe("world mechanics", () => {
  /** start ──e0── fork ──e1 (kind k)── far (exit); fork ──e2── cliff ~~e3 drop~~> sky (death). Default: to the cliff. */
  function two(kind: import("../src").EdgeKind, extra: Partial<PathLevel> = {}, far = [12, 10, 0]): PathLevel {
    const e0 = bakeEdge(0, 1, "walk", [[0, 10, 0], [6, 10, 0]]);
    const e1 = bakeEdge(1, 2, kind, [[6, 10, 0], [9, (10 + far[1]!) / 2 + (kind === "bounce" ? 2 : 0), 0], far as [number, number, number]], { oneWay: kind !== "spirit" });
    const e2 = bakeEdge(1, 3, "walk", [[6, 10, 0], [6, 10, 5]]);
    const e3 = bakeEdge(3, 4, "drop", [[6, 10, 5], [6.5, 6, 6], [7, 0, 6]], { oneWay: true, drop: 10 });
    return {
      id: "w", name: "W",
      nodes: [{ pos: [0, 10240, 0] }, { pos: [6144, 10240, 0] }, { pos: far.map((v) => v * 1024) as [number, number, number], exit: true }, { pos: [6144, 10240, 5120] }, { pos: [7168, 0, 6144] }],
      edges: [e0, e1, e2, e3], defaults: { 1: { 0: 2 } }, entrance: { node: 0, edge: 0 },
      driftlings: 4, saveQuota: 3, releaseInterval: 60, skills: { lantern: 1, floater: 4 }, timeLimit: 60 * 60, parTime: 30 * 60, stars: [1, 2],
      ...extra,
    };
  }
  it("a spirit bridge waits for a lantern; once lit, everyone crosses", () => {
    const idle = run(new PathSim(two("spirit")));
    expect(idle.stats.saved).toBe(0);
    const sim = new PathSim(two("spirit"));
    run(sim, 60 * 60, (s) => {
      if (s.stats.spawned === 1 && s.lem.state[0] === LState.WALK && s.canAssign(0, "lantern")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "lantern" });
    });
    expect(sim.open[1]).toBe(1);
    // The lantern-bearer lit it; the rest follow the default… unless it points there: the
    // default here is the cliff, so only the bearer gets home (the others need a guide).
    expect(sim.stats.saved).toBeGreaterThanOrEqual(1);
    const lit = new PathSim(two("spirit", { defaults: { 1: { 0: 1 } } }));
    run(lit, 60 * 60, (s) => {
      if (s.stats.spawned === 1 && s.lem.state[0] === LState.WALK && s.canAssign(0, "lantern")) s.push({ tick: s.tick, kind: "assign", driftling: 0, skill: "lantern" });
    });
    expect(lit.stats.saved).toBe(4);
  });
  it("a bounce mushroom throws everyone up to the ledge", () => {
    const sim = run(new PathSim(two("bounce", { defaults: { 1: { 0: 1 } } }, [12, 14, 0])));
    expect(sim.stats.saved).toBe(4);
  });
  it("a mine cart is quicker than walking", () => {
    const walk = run(new PathSim(two("walk", { defaults: { 1: { 0: 1 } } }, [30, 10, 0])));
    const cart = run(new PathSim(two("cart", { defaults: { 1: { 0: 1 } } }, [30, 10, 0])));
    expect(cart.stats.saved).toBe(4);
    expect(cart.stats.exitTicks[0]!).toBeLessThan(walk.stats.exitTicks[0]!);
  });
  it("a gust carries only umbrella-holders across", () => {
    const idle = run(new PathSim(two("gust", { defaults: { 1: { 0: 1 } } })));
    expect(idle.stats.saved).toBe(0);
    const sim = new PathSim(two("gust", { defaults: { 1: { 0: 1 } } }));
    run(sim, 60 * 60, (s) => {
      for (let i = 0; i < s.stats.spawned; i++) if (s.lem.state[i] === LState.WALK && s.canAssign(i, "floater")) s.push({ tick: s.tick, kind: "assign", driftling: i, skill: "floater" });
    });
    expect(sim.stats.saved).toBe(4);
  });
});
