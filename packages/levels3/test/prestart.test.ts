/// <reference types="node" />
// The calm start: the Driftlings wait at the portal until the player lets them out, and whatever
// is planned while they wait (signposts planted, the release rate) is an input at tick 0. The sim
// never runs before the start, so such a run is an ordinary replay: it records, verifies and scores
// exactly as played, on the same SIM_VERSION.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PathSim, SIM_VERSION, decodeReplay, encodeReplay, replayLimits, score3, verifyReplay, type Input } from "@driftlings/pathsim";
import { compile, parseSpec, type Compiled } from "../src";

const load = (n: string) => compile(parseSpec(readFileSync(new URL(`../levels/${n}.level.json5`, import.meta.url), "utf8")));

/** A signpost at node `at`, pointing along the edge toward `to` (node names), planted at `tick`. */
function post(c: Compiled, at: string, to: string, tick = 0): Input & { kind: "post" } {
  const n = c.nodeNames.indexOf(at), m = c.nodeNames.indexOf(to);
  const edge = c.level.edges.findIndex((e) => (e.a === n && e.b === m) || (e.b === n && e.a === m));
  if (n < 0 || edge < 0) throw new Error(`no path from ${at} to ${to}`);
  return { tick, kind: "post", node: n, edge };
}

/**
 * Play as the game does with the calm start: each input planned while they wait is sent at tick 0
 * and settled at once (a planted signpost shows straight away); "Let them out" then runs the level,
 * with the later inputs sent on their ticks. `settle: false` leaves the planned inputs for the
 * first step instead (as a replay plays them).
 */
function play(c: Compiled, planned: Input[], later: Input[] = [], o: { settle?: boolean } = {}) {
  const sim = new PathSim(c.level, 1);
  const inputs: Input[] = [];
  for (const inp of planned) {
    sim.push(inp);
    inputs.push(inp);
    if (o.settle !== false) sim.settle();
  }
  let k = 0;
  while (!sim.finished) {
    while (k < later.length && later[k]!.tick <= sim.tick) {
      sim.push(later[k]!);
      inputs.push(later[k]!);
      k++;
    }
    sim.step();
  }
  return { sim, inputs };
}

/** Record a run as the game does, read it back as a server does, and play it again. */
function verified(c: Compiled, sim: PathSim, inputs: Input[]) {
  const text = encodeReplay({ v: SIM_VERSION, seed: 1, ticks: sim.tick, inputs });
  return { text, v: verifyReplay(c.level, decodeReplay(text, replayLimits(c.level))) };
}

describe("planning before the start", () => {
  it("a signpost planted while they wait stands at once, and nothing else moves", () => {
    const c = load("first-steps");
    const sim = new PathSim(c.level, 1);
    const p = post(c, "fork", "home");
    sim.push(p);
    const events = sim.settle();
    expect(events).toEqual([{ t: "post", node: p.node, edge: p.edge }]);
    expect(sim.posts[p.node]).toBe(p.edge);
    expect(sim.left("guide")).toBe(0);
    expect(sim.tick).toBe(0);
    expect(sim.stats.spawned).toBe(0);
    // The first step finds it done: nothing is applied twice.
    expect(sim.step().filter((e) => e.t === "post")).toEqual([]);
  });

  it("First Steps with its signpost planted before the start: recorded, verified and scored exactly as played", () => {
    const c = load("first-steps");
    const { sim, inputs } = play(c, [post(c, "fork", "home")]);
    const sc = score3(c.level, sim.stats, sim.tick, sim.skills);
    expect(sim.stats.saved).toBeGreaterThanOrEqual(c.level.saveQuota);
    const { text, v } = verified(c, sim, inputs);
    expect(text.startsWith(`${SIM_VERSION};1;${sim.tick};0S`)).toBe(true);
    expect(v.hash).toBe(sim.hash());
    expect(v.stats).toEqual(sim.stats);
    expect(v.ticks).toBe(sim.tick);
    expect(v.score).toBe(sc.total);
    expect(v.stars).toBe(sc.stars);
    expect(v.passed).toBe(true);
    expect(v.complete).toBe(true);
  });

  it("settling the planned inputs while they wait changes nothing about the run", () => {
    const c = load("first-steps");
    const planned = [post(c, "fork", "home"), { tick: 0, kind: "rate", rate: 80 } as Input];
    const a = play(c, planned), b = play(c, planned, [], { settle: false });
    expect(a.sim.hash()).toBe(b.sim.hash());
    expect(a.sim.tick).toBe(b.sim.tick);
    expect(a.sim.stats).toEqual(b.sim.stats);
  });

  it("every kind of planning at tick 0 (plant, re-point, pull up and plant again, the release rate), then a guide let go later, verifies", () => {
    const c = load("first-steps");
    const fork = post(c, "fork", "home");
    const planned: Input[] = [
      post(c, "fork", "lip"),
      fork,
      { tick: 0, kind: "unpost", node: fork.node },
      fork,
      { tick: 0, kind: "rate", rate: 70 },
      { tick: 0, kind: "rate", rate: 60 },
    ];
    // Let the guide go once most are home (it walks home the way it points).
    const first = play(c, planned);
    const guideHomeAt = first.sim.stats.exitTicks[5]!;
    const { sim, inputs } = play(c, planned, [{ tick: guideHomeAt, kind: "release", driftling: 0 }]);
    expect(sim.stats.saved).toBe(c.level.driftlings);
    const { v } = verified(c, sim, inputs);
    expect(v.hash).toBe(sim.hash());
    expect(v.stats).toEqual(sim.stats);
    expect(v.score).toBe(score3(c.level, sim.stats, sim.tick, sim.skills).total);
    expect(v.complete).toBe(true);
  });
});
