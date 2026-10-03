import { describe, expect, it } from "vitest";
import { FLAG_KITE, LState, PathSim, SOAR_SPEED, WARP_TICKS, bakeEdge, bakeLight, edgeLen, lanesAt, shine, type Input, type PathLevel, type QVec, type SimEvent, type Skill } from "../src";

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

/**
 * fork:  0 ──e0── 1 ──e1── 2 (exit)
 *                 └──e2── 3 (a dead end, the junction's default)
 */
function forkLevel(releaseInterval = 15): PathLevel {
  return {
    id: "fork", name: "Fork",
    nodes: [{ pos: [0, 10240, 0] }, { pos: [6144, 10240, 0] }, { pos: [12288, 10240, 0], exit: true }, { pos: [6144, 10240, 6144] }],
    edges: [bakeEdge(0, 1, "walk", [[0, 10, 0], [6, 10, 0]]), bakeEdge(1, 2, "walk", [[6, 10, 0], [12, 10, 0]]), bakeEdge(1, 3, "walk", [[6, 10, 0], [6, 10, 6]])],
    defaults: { 1: { 0: 2 } }, entrance: { node: 0, edge: 0 }, skills: { guide: 3 }, ...base, driftlings: 3, releaseInterval,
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

// ─── Gate E: prisms and light, kites and updrafts, teleport runes ─────────────

const Q = (x: number, y: number, z: number): QVec => [x * 1024, y * 1024, z * 1024];

/** Run to the end, giving each driftling its skill as soon as it can take it. */
function runWith(sim: PathSim, gifts: { who: number; skill: Skill }[] = []) {
  const ev: SimEvent[] = [];
  const done = gifts.map(() => false);
  while (!sim.finished) {
    gifts.forEach((g, k) => {
      if (!done[k] && sim.canAssign(g.who, g.skill)) {
        sim.push({ tick: sim.tick, kind: "assign", driftling: g.who, skill: g.skill });
        done[k] = true;
      }
    });
    ev.push(...sim.step());
  }
  return ev;
}

describe("one guide to a junction", () => {
  /** How far driftling i is from the junction (node 1) along the first path. */
  const ahead = (sim: PathSim, i: number) => (sim.lem.edge[i] === 0 ? edgeLen(sim.level.edges[0]!) - sim.lem.s[i]! : Infinity);
  const guides = (sim: PathSim) => Array.from({ length: sim.stats.spawned }, (_, i) => i).filter((i) => sim.lem.state[i] === LState.GUIDE);

  it("can't send a second guide to a junction that has one", () => {
    const sim = new PathSim(forkLevel(200));
    while (ahead(sim, 0) > 1200) sim.step();
    sim.push({ tick: sim.tick, kind: "assign", driftling: 0, skill: "guide" });
    while (sim.guideAt(1) !== 0) sim.step();
    while (ahead(sim, 1) > 1200) sim.step();
    expect(sim.whyNot(1, "guide")).toBe("guided");
    // Far enough back, it would stand right where it is: that's still allowed.
    while (ahead(sim, 2) > 2500) sim.step();
    expect(ahead(sim, 2)).toBeGreaterThan(1700);
    expect(sim.whyNot(2, "guide")).toBeNull();
  });

  it("two on their way to one junction: the second's guide goes back in the bag, and it walks on", () => {
    const sim = new PathSim(forkLevel());
    while (sim.stats.spawned < 2 || ahead(sim, 1) > 1500) sim.step();
    expect(ahead(sim, 0)).toBeGreaterThan(0);
    sim.push({ tick: sim.tick, kind: "assign", driftling: 0, skill: "guide" });
    sim.push({ tick: sim.tick, kind: "assign", driftling: 1, skill: "guide" });
    sim.step();
    expect(sim.skills.guide).toBe(1);
    // d0 gets there first and stands guide; pointed home, everyone else goes that way.
    const ev: SimEvent[] = [];
    while (sim.guideAt(1) !== 0) ev.push(...sim.step());
    sim.push({ tick: sim.tick, kind: "point", driftling: 0, edge: 1 });
    // d1 arrives with its guide still to give: it's given back, and it walks on.
    ev.push(...run(sim));
    expect(guides(sim)).toEqual([0]);
    expect(ev.filter((e) => e.t === "guide").map((e) => (e as { id: number }).id)).toEqual([0, 0]);
    expect(sim.skills.guide).toBe(2);
    expect(sim.stats.skillsUsed).toBe(1);
    expect(sim.lem.state[1]).toBe(LState.SAVED);
    expect(sim.stats.saved).toBe(2);
  });

  it("a guide on its way to a planted signpost takes its place, and points where it did", () => {
    const sim = new PathSim(forkLevel());
    while (ahead(sim, 0) > 1200) sim.step();
    sim.push({ tick: sim.tick, kind: "assign", driftling: 0, skill: "guide" });
    sim.step();
    // A signpost home, planted while d0 is still on its way.
    sim.push({ tick: sim.tick, kind: "post", node: 1, edge: 1 });
    sim.step();
    expect(sim.posts[1]).toBe(1);
    const ev = run(sim);
    expect(guides(sim)).toEqual([0]);
    expect(sim.lem.gEdge[0]).toBe(1);
    expect(sim.posts[1]).toBe(-1);
    expect(ev.some((e) => e.t === "unpost" && e.node === 1)).toBe(true);
    // Only d0's guide was spent; the others followed it home.
    expect(sim.skills.guide).toBe(2);
    expect(sim.stats.saved).toBe(2);
  });
});

describe("light graphs", () => {
  // A → B, then on to C (17° off), F (39° off) or E (90° off).
  const pts = [Q(0, 0, 0), Q(10, 0, 0), Q(20, 0, 3), Q(10, 0, 10), Q(20, 0, -8)];
  const lanes: [number, number][] = [[0, 1], [1, 2], [1, 3], [1, 4]];

  it("carries light straight on: the most straight-on lane within about 60°", () => {
    const g = bakeLight(pts, [-1, 0, -1, -1, -1], lanes, [0]);
    expect(g.through[0]).toBe(2); // A→B carries on B→C
    expect(g.through[1]).toBe(-1); // B→A: nothing beyond A
    expect(g.through[5]).toBe(6); // E→B carries on to F (51° off), not A (90°) or C (107°)
    const lit = shine(g, lanesAt(pts.length, lanes), () => false);
    expect([...lit.points]).toEqual([1, 1, 1, 0, 0]);
    expect([...lit.beams]).toEqual([1, 0, 1, 0, 0, 0, 0, 0]);
  });

  it("stops where no lane is straight enough", () => {
    const g = bakeLight([Q(0, 0, 0), Q(10, 0, 0), Q(10, 0, 10)], [-1, -1, -1], [[0, 1], [1, 2]], [0]);
    expect(g.through[0]).toBe(-1);
    expect([...shine(g, lanesAt(3, g.lanes), () => false).points]).toEqual([1, 1, 0]);
  });

  it("breaks ties by lane order", () => {
    // Two lanes leave B at exactly the same angle either side.
    const g = bakeLight([Q(0, 0, 0), Q(10, 0, 0), Q(20, 0, 5), Q(20, 0, -5)], [-1, -1, -1, -1], [[0, 1], [1, 3], [1, 2]], [0]);
    expect(g.through[0]).toBe(2);
  });

  it("a prism splits the light along every other lane", () => {
    const g = bakeLight(pts, [-1, 0, -1, -1, -1], lanes, [0]);
    const lit = shine(g, lanesAt(pts.length, lanes), (p) => p === 1);
    expect([...lit.points]).toEqual([1, 1, 1, 1, 1]);
    expect([...lit.beams]).toEqual([1, 0, 1, 0, 1, 0, 1, 0]);
  });
});

/**
 * Prism Hall:
 *
 *   0 start ──e0── 1 (prism spot) ──e1── 2 ──e2 (door, powered by D)── 3 (exit)
 *                                       └──e3── 4 ~~e4 drop~~> 5 (the sky)
 *
 * Light: a crystal S shines down onto the prism spot; D, by the door, is off to the side, so
 * the light only reaches it once a prism at 1 splits it.
 */
function prismHall(): PathLevel {
  const light = bakeLight([Q(6, 14, -6), Q(6, 10, 0), Q(12, 14, 0)], [-1, 1, -1], [[0, 1], [1, 2]], [0]);
  return {
    id: "prism", name: "Prism",
    nodes: [{ pos: Q(0, 10, 0) }, { pos: Q(6, 10, 0), facet: true }, { pos: Q(12, 10, 0) }, { pos: Q(18, 10, 0), exit: true }, { pos: Q(12, 10, 6) }, { pos: Q(12.5, 0, 7) }],
    edges: [
      bakeEdge(0, 1, "walk", [[0, 10, 0], [6, 10, 0]]),
      bakeEdge(1, 2, "walk", [[6, 10, 0], [12, 10, 0]]),
      { ...bakeEdge(2, 3, "door", [[12, 10, 0], [18, 10, 0]]), power: 2 },
      bakeEdge(2, 4, "walk", [[12, 10, 0], [12, 10, 6]]),
      bakeEdge(4, 5, "drop", [[12, 10, 6], [12.3, 5, 6.5], [12.5, 0, 7]], { oneWay: true, drop: 10 }),
    ],
    defaults: { 2: { 1: 2 } }, entrance: { node: 0, edge: 0 }, skills: { prism: 1 }, light, ...base,
  };
}

describe("prisms and crystal doors", () => {
  it("the light shines from the start, but the door stays dark: nobody gets home", () => {
    const sim = new PathSim(prismHall());
    const ev = runWith(sim);
    const first = ev.find((e) => e.t === "light");
    expect(first).toEqual({ t: "light", beams: [0], points: [0, 1] });
    expect(sim.open[2]).toBe(0);
    expect(sim.stats.saved).toBe(0);
    expect(sim.stats.dead).toBe(5);
  });

  it("a prism is carried to the prism spot and set down; the door opens and everyone gets home", () => {
    const sim = new PathSim(prismHall());
    const ev = runWith(sim, [{ who: 0, skill: "prism" }]);
    const placed = ev.find((e) => e.t === "prism");
    expect(placed).toEqual({ t: "prism", node: 1, by: 0 });
    expect(sim.prisms[1]).toBe(1);
    expect(sim.lem.kit[0]).toBe(0);
    // The light now reaches D (beam 2: the prism spot → D), and the door opens.
    expect(ev.filter((e) => e.t === "light").at(-1)).toEqual({ t: "light", beams: [0, 2], points: [0, 1, 2] });
    expect(ev.filter((e) => e.t === "door")).toEqual([{ t: "door", edge: 2, open: true }]);
    expect(sim.powered(2)).toBe(true);
    expect(sim.stats.saved).toBe(5);
  });

  it("a prism-carrier is busy like a builder: one kit at a time, only while walking", () => {
    const sim = new PathSim(prismHall());
    while (sim.stats.spawned === 0 || sim.lem.state[0] !== LState.WALK) {
      expect(sim.stats.spawned === 0 ? "gone" : sim.whyNot(0, "prism")).toMatch(/gone|busy/);
      sim.step();
    }
    expect(sim.whyNot(0, "prism")).toBe(null);
    sim.push({ tick: sim.tick, kind: "assign", driftling: 0, skill: "prism" });
    sim.step();
    expect(sim.whyNot(0, "prism")).toBe("already");
  });

  it("the light survives a snapshot and restore, and a rewind by replay", () => {
    const inputs: Input[] = [];
    const a = new PathSim(prismHall());
    while (!a.prisms[1]) {
      if (!inputs.length && a.canAssign(0, "prism")) {
        inputs.push({ tick: a.tick, kind: "assign", driftling: 0, skill: "prism" });
        a.push(inputs[0]!);
      }
      a.step();
    }
    for (let k = 0; k < 30; k++) a.step();
    const snap = a.snapshot(), h = a.hash(), at = a.tick;
    // Restore into a fresh sim.
    const b = new PathSim(prismHall());
    b.restore(snap);
    expect(b.hash()).toBe(h);
    expect([...b.litPoint]).toEqual([1, 1, 1]);
    expect(b.open[2]).toBe(1);
    // Rewind: replay the inputs from the start.
    const c = new PathSim(prismHall());
    for (const i of inputs) c.push(i);
    while (c.tick < at) c.step();
    expect(c.hash()).toBe(h);
    expect([...c.litBeam]).toEqual([...a.litBeam]);
    runWith(a);
    runWith(b);
    runWith(c);
    expect(b.hash()).toBe(a.hash());
    expect(c.hash()).toBe(a.hash());
    // Restoring an earlier, darker snapshot puts the dark back.
    const d = new PathSim(prismHall());
    const dark = d.snapshot();
    d.restore(snap);
    d.restore(dark);
    expect([...d.litPoint]).toEqual([1, 1, 0]);
    expect(d.prisms[1]).toBe(0);
    expect(d.open[2]).toBe(0);
  });

  it("lifts and runes with power work only while lit (and a lift still takes a wisp)", () => {
    for (const kind of ["lift", "rune"] as const) {
      const lv = prismHall();
      // Swap the door for a powered lift (or rune) up to the exit.
      lv.nodes[3] = { pos: Q(18, 16, 0), exit: true };
      lv.edges[2] = { ...bakeEdge(2, 3, kind, [[12, 10, 0], [15, 13, 0], [18, 16, 0]], { oneWay: true }), power: 2 };
      lv.skills = { prism: 1, wisp: 1 };
      const idle = new PathSim(lv);
      runWith(idle);
      expect(idle.stats.saved).toBe(0);
      const lit = new PathSim(lv);
      runWith(lit, [{ who: 0, skill: "prism" }]);
      expect(lit.stats.saved).toBe(5);
      // Unlit: a wisp still floats one up a lift; a rune stays dead.
      const wisp = new PathSim(lv);
      runWith(wisp, [{ who: 1, skill: "wisp" }]);
      expect(wisp.stats.saved).toBe(kind === "lift" ? 1 : 0);
    }
  });

  it("plays the same every time", () => {
    const go = () => {
      const sim = new PathSim(prismHall(), 3);
      const ev = runWith(sim, [{ who: 2, skill: "prism" }]);
      return { h: sim.hash(), n: ev.length, saved: sim.stats.saved };
    };
    expect(go()).toEqual(go());
  });
});

/**
 * Kite Hill:   0 ──e0── 1 ──e1 (updraft up to the ledge)── 2 (exit, high)
 *                       ├──e2── 4 (a dead end, the junction's default)
 *                       └──e3 (gust across, optional)── 3 (exit)
 */
function kiteHill(withGust = false): PathLevel {
  const edges = [
    bakeEdge(0, 1, "walk", [[0, 10, 0], [6, 10, 0]]),
    bakeEdge(1, 2, "updraft", [[6, 10, 0], [7, 14, 0], [8, 18, 0]], { oneWay: true }),
    bakeEdge(1, 4, "walk", [[6, 10, 0], [6, 10, 6]]),
  ];
  if (withGust) edges.push(bakeEdge(1, 3, "gust", [[6, 10, 0], [9, 11, -3], [12, 10, -6]], { oneWay: true }));
  return {
    id: "kite", name: "Kite",
    nodes: [{ pos: Q(0, 10, 0) }, { pos: Q(6, 10, 0) }, { pos: Q(8, 18, 0), exit: true }, { pos: Q(12, 10, -6), exit: true }, { pos: Q(6, 10, 6) }],
    edges, defaults: { 1: { 0: 2 } }, entrance: { node: 0, edge: 0 }, skills: { kite: 2, floater: 2 },
    ...base, timeLimit: 3000,
  };
}

describe("kites and updrafts", () => {
  it("only a kite-bearer rides the updraft; an umbrella doesn't", () => {
    const sim = new PathSim(kiteHill());
    const ev = runWith(sim, [{ who: 0, skill: "kite" }, { who: 1, skill: "floater" }]);
    expect(sim.lem.state[0]).toBe(LState.SAVED);
    expect(sim.lem.flags[0]! & FLAG_KITE).toBe(FLAG_KITE);
    expect(ev.filter((e) => e.t === "soar")).toEqual([{ t: "soar", id: 0 }]);
    expect(sim.lem.state[1]).not.toBe(LState.SAVED);
    expect(sim.stats.saved).toBe(1);
  });

  it("soars up at its own pace", () => {
    const sim = new PathSim(kiteHill());
    let soaring = 0;
    while (!sim.finished) {
      if (sim.canAssign(0, "kite")) sim.push({ tick: sim.tick, kind: "assign", driftling: 0, skill: "kite" });
      sim.step();
      if (sim.lem.state[0] === LState.SOAR) soaring++;
    }
    const len = edgeLen(sim.level.edges[1]!);
    expect(soaring).toBeGreaterThanOrEqual(Math.floor(len / SOAR_SPEED) - 1);
    expect(soaring).toBeLessThanOrEqual(Math.ceil(len / SOAR_SPEED) + 1);
  });

  it("a kite can't ride a gust, and an umbrella still glides one as before", () => {
    const kite = new PathSim(kiteHill(true));
    const kev = runWith(kite, [{ who: 0, skill: "kite" }]);
    // The kite-bearer takes the updraft, never the gust.
    expect(kite.stats.saved).toBe(1);
    expect(kev.some((e) => e.t === "glide")).toBe(false);
    const umbrella = new PathSim(kiteHill(true));
    const ev = runWith(umbrella, [{ who: 0, skill: "floater" }]);
    expect(umbrella.lem.state[0]).toBe(LState.SAVED);
    expect(ev.some((e) => e.t === "glide" && e.id === 0)).toBe(true);
    expect(ev.some((e) => e.t === "soar")).toBe(false);
  });

  it("a kite in a snapshot stays a kite", () => {
    const a = new PathSim(kiteHill());
    while (!a.canAssign(0, "kite")) a.step();
    a.push({ tick: a.tick, kind: "assign", driftling: 0, skill: "kite" });
    for (let k = 0; k < 120; k++) a.step();
    const b = new PathSim(kiteHill());
    b.restore(a.snapshot());
    runWith(a);
    runWith(b);
    expect(b.hash()).toBe(a.hash());
    expect(b.stats.saved).toBe(1);
  });
});

/** Rune Hollow: 0 ──e0── 1 ══e1 (runes, `len` apart)══ 2 ──e2── 3 (exit). */
function runeHollow(len: number, oneWay = false): PathLevel {
  return {
    id: "rune", name: "Rune",
    nodes: [{ pos: Q(0, 10, 0) }, { pos: Q(6, 10, 0) }, { pos: Q(6 + len, 10, 0) }, { pos: Q(10 + len, 10, 0), exit: true }],
    edges: [
      bakeEdge(0, 1, "walk", [[0, 10, 0], [6, 10, 0]]),
      bakeEdge(1, 2, "rune", [[6, 10, 0], [6 + len, 10, 0]], { oneWay }),
      bakeEdge(2, 3, "walk", [[6 + len, 10, 0], [10 + len, 10, 0]]),
    ],
    defaults: {}, entrance: { node: 0, edge: 0 }, skills: {}, ...base,
  };
}

describe("teleport runes", () => {
  for (const len of [2, 9, 40]) {
    it(`warps across ${len} units in exactly ${WARP_TICKS} ticks`, () => {
      const sim = new PathSim(runeHollow(len));
      const warpAt = new Map<number, number>(), landAt = new Map<number, number>();
      let lastS = -1, reachedEndEarly = false;
      while (!sim.finished) {
        const tick = sim.tick;
        for (const e of sim.step()) {
          if (e.t === "warp") warpAt.set(e.id, tick);
          if (e.t === "land" && warpAt.has(e.id) && !landAt.has(e.id)) landAt.set(e.id, tick);
        }
        if (sim.lem.state[0] === LState.WARP) {
          expect(sim.lem.s[0]!).toBeGreaterThanOrEqual(lastS);
          lastS = sim.lem.s[0]!;
          if (lastS > edgeLen(sim.level.edges[1]!)) reachedEndEarly = true;
        }
      }
      expect(sim.stats.saved).toBe(5);
      expect(warpAt.size).toBe(5);
      for (const [id, t] of warpAt) expect(landAt.get(id)! - t).toBe(WARP_TICKS);
      expect(reachedEndEarly).toBe(false);
    });
  }

  it("works both ways unless one-way", () => {
    // Set off from the far side: the entrance at 3, home at 0.
    const flip = (lv: PathLevel): PathLevel => ({
      ...lv,
      nodes: [{ pos: Q(0, 10, 0), exit: true }, lv.nodes[1]!, lv.nodes[2]!, { pos: lv.nodes[3]!.pos }],
      entrance: { node: 3, edge: 2 },
      timeLimit: 2000,
    });
    const both = new PathSim(flip(runeHollow(9)));
    runWith(both);
    expect(both.stats.saved).toBe(5);
    const one = new PathSim(flip(runeHollow(9, true)));
    runWith(one);
    expect(one.stats.saved).toBe(0);
  });
});
