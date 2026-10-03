/// <reference types="node" />
// The teaching demos (demos/*.demo.json5): each tiny island compiles and validates cleanly, and
// its solution, replayed from the recorded inputs the way the game loops it, shows its thing
// within twenty seconds and then brings everyone home (but for a deliberate loss).
import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { Cause, LState, PathSim, type Input, type SimEvent } from "@driftlings/pathsim";
import { DEMOS, THINGS, THING_DEMOS, compile, runPlan, validate, type Compiled, type DemoKey } from "../src";
import { loadDemo } from "./demoFiles";

/** The longest a demo may run before it loops (20 s). */
const MAX_TICKS = 1200;

interface Run {
  c: Compiled;
  events: SimEvent[];
  /** Every state any Driftling was seen in. */
  states: Set<number>;
  sim: PathSim;
  inputs: Input[];
}

/** Record the solution's inputs, then replay them on a fresh sim (as the demo stage loops it). */
function play(key: DemoKey): Run {
  const c = compile(loadDemo(key));
  const { inputs } = runPlan(c, c.spec.solution ?? [], 1, MAX_TICKS + 1);
  const sim = new PathSim(c.level, 1);
  for (const i of inputs) sim.push(i);
  const events: SimEvent[] = [], states = new Set<number>();
  while (!sim.finished && sim.tick <= MAX_TICKS) {
    events.push(...sim.step());
    for (let i = 0; i < sim.stats.spawned; i++) states.add(sim.lem.state[i]!);
  }
  return { c, events, states, sim, inputs };
}

const kindOf = (r: Run, e: number) => r.c.level.edges[e]!.kind;
const of = <T extends SimEvent["t"]>(r: Run, t: T) => r.events.filter((e): e is Extract<SimEvent, { t: T }> => e.t === t);
const opened = (r: Run, kind: string) => of(r, "open").some((e) => kindOf(r, e.edge) === kind);
const worked = (r: Run, kind: string) => of(r, "work").some((e) => e.kind === kind);

/** What each demo must show, and who may be lost doing it. */
const SHOWS: Record<DemoKey, { check: (r: Run) => boolean; lost?: number }> = {
  guide: { check: (r) => of(r, "guide").some((e) => e.node >= 0) && of(r, "release").length > 0 },
  builder: { check: (r) => worked(r, "bridge") && opened(r, "bridge") },
  basher: { check: (r) => worked(r, "tunnel") && opened(r, "tunnel") },
  digger: { check: (r) => worked(r, "dig") && opened(r, "dig") },
  floater: { check: (r) => of(r, "float").length >= 2 && of(r, "death").every((e) => e.cause === Cause.SPLAT), lost: 1 },
  climber: { check: (r) => r.states.has(LState.CLIMB) },
  bomber: { check: (r) => of(r, "explode").some((e) => e.opened.some((k) => kindOf(r, k) === "blast")), lost: 1 },
  wisp: { check: (r) => of(r, "lift").length > 0 && of(r, "lift").every((e) => !e.stone) && of(r, "assign").some((e) => e.skill === "wisp") },
  lantern: { check: (r) => of(r, "lit").length === 1 && of(r, "assign").some((e) => e.skill === "lantern") },
  // The beam stops at the spot; with the prism down it splits two ways, and the door opens.
  prism: { check: (r) => {
    const light = of(r, "light");
    return of(r, "prism").length === 1 && light.length === 2 && light[0]!.beams.length === 1 && light[1]!.beams.length === 3 && of(r, "door").some((e) => e.open);
  } },
  kite: { check: (r) => of(r, "soar").length >= 2 },
  // Short drops: everyone falls and lands unhurt.
  drop: { check: (r) => r.states.has(LState.FALL) && r.sim.stats.dead === 0 && of(r, "float").length === 0 },
  "stone-lift": { check: (r) => of(r, "lift").length > 0 && of(r, "lift").every((e) => e.stone) },
  bounce: { check: (r) => of(r, "bounce").length >= 2 },
  cart: { check: (r) => of(r, "ride").length >= 2 },
  gust: { check: (r) => of(r, "glide").length >= 2 },
  crumble: { check: (r) => of(r, "crack").length >= 2 && of(r, "crumble").length === 1 },
  gate: { check: (r) => of(r, "gate").some((e) => e.open) && of(r, "release").length > 0 },
  // The door is shut when the first Driftling reaches it, and opens once a prism is down.
  door: { check: (r) => of(r, "turn").length > 0 && of(r, "prism").length === 1 && of(r, "door").some((e) => e.open) },
  rune: { check: (r) => of(r, "warp").length >= 2 },
  // The glass turns someone back before a lantern wakes it.
  spirit: { check: (r) => {
    const lit = r.events.findIndex((e) => e.t === "lit");
    return lit > 0 && r.events.slice(0, lit).some((e) => e.t === "turn");
  } },
  // Only the kite-bearers ride; the others walk home another way.
  updraft: { check: (r) => of(r, "soar").length === 2 && r.sim.stats.saved === r.c.level.driftlings },
  // Coral Cove. The sea comes in (washing back whoever's out on the bar) and goes out again, and
  // everyone waits on the shore for it.
  tide: { check: (r) => of(r, "tide").some((e) => e.high) && of(r, "tide").some((e) => !e.high) && of(r, "wash").length >= 1 && of(r, "wait").length >= 3 },
  // The raft-bearers paddle over; the others walk round.
  raft: { check: (r) => of(r, "paddle").length === 2 && of(r, "ashore").length === 2 && r.sim.stats.saved === r.c.level.driftlings },
};

describe("teaching demos", () => {
  it("every demo has a file, and every file is a demo", () => {
    const files = readdirSync(new URL("../demos/", import.meta.url)).filter((f) => f.endsWith(".demo.json5")).map((f) => f.replace(".demo.json5", "")).sort();
    expect(files).toEqual([...DEMOS].sort());
  });

  it("every thing the campaign teaches has a demo", () => {
    for (const t of THINGS) expect(THING_DEMOS[t].length, t).toBeGreaterThan(0);
    expect(new Set(Object.values(THING_DEMOS).flat()).size).toBe(DEMOS.length);
  });

  for (const key of DEMOS) {
    it(`${key}: validates cleanly, with a caption, a camera and a poster frame`, () => {
      const spec = loadDemo(key);
      expect(validate(spec)).toEqual([]);
      expect(spec.id).toBe(`demo-${key}`);
      expect(spec.demo?.caption).toMatch(/^[A-Z].*\.$/);
      expect(spec.demo?.loop).toBe(true);
      expect(spec.driftlings).toBeGreaterThanOrEqual(3);
      expect(spec.driftlings).toBeLessThanOrEqual(6);
      expect(Object.values(spec.nodes).filter((n) => n.exit)).toHaveLength(1);
    });

    it(`${key}: shows its thing within ${MAX_TICKS / 60} s, then everyone is home`, () => {
      const r = play(key);
      expect(r.sim.finished).toBe(true);
      expect(r.sim.tick).toBeLessThanOrEqual(MAX_TICKS);
      expect(SHOWS[key].check(r)).toBe(true);
      const lost = SHOWS[key].lost ?? 0;
      expect(r.sim.stats.saved).toBe(r.c.level.driftlings - lost);
      expect(r.sim.stats.dead).toBe(lost);
      expect(r.sim.stats.saved).toBeGreaterThanOrEqual(r.c.level.saveQuota);
      // The poster frame falls while it's playing.
      expect(r.c.spec.demo!.poster ?? 0).toBeLessThan(r.sim.tick);
    });

    it(`${key}: loops cleanly (every replay of its inputs ends the same way)`, () => {
      const a = play(key), b = play(key);
      const recorded = runPlan(a.c, a.c.spec.solution ?? [], 1, MAX_TICKS + 1).sim;
      expect(b.sim.hash()).toBe(a.sim.hash());
      expect(a.sim.hash()).toBe(recorded.hash());
      expect(b.events).toEqual(a.events);
      expect(b.inputs).toEqual(a.inputs);
    });
  }
});
