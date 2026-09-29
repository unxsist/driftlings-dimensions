/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { Mat, bake, sdBox, type DensityField } from "@lr/field";
import { BodyKind, BodyState, Cause, LState, Sim2, solid, type BodyDef, type Level2 } from "@lr/sim2";

const Q = 1024;
const q = (v: number) => Math.round(v * Q);

/**
 * A physics playground, 40 × 12 × 12 units:
 * - x 0..14: a ramp falling from y 6 down to a flat floor at y 2
 * - x 14..24: flat floor at y 2 with a pillar (block perch) at x 18
 * - x 24..40: flat floor, walled at both ends
 */
function playground(): DensityField {
  return bake({
    size: [40, 12, 12],
    sdf(x, y, z) {
      const ramp = x < 14 ? 2 + ((14 - x) / 14) * 4 : 2;
      let d = y - ramp;
      d = Math.min(d, sdBox(x, y, z, 0.5, 6, 6, 0.5, 6, 6), sdBox(x, y, z, 39.5, 6, 6, 0.5, 6, 6));
      return Math.min(d, sdBox(x, y, z, 18, 3, 6, 0.4, 1, 0.4));
    },
    material: () => Mat.SOIL,
  });
}

function level(bodies: BodyDef[], extra: Partial<Level2> = {}): Level2 {
  return {
    id: "physics-test", name: "physics", entrances: [{ pos: [q(26), q(3), q(6)], heading: 1024 }], exits: [], water: [],
    lemmings: 0, saveQuota: 0, releaseInterval: 60, skills: {}, timeLimit: 60 * 60, parTime: 60 * 60, bodies, wander: 0, ...extra,
  };
}

/** Step regardless of the level being "over" (these playgrounds have few or no lemmings). */
function run(sim: Sim2, ticks: number) {
  for (let t = 0; t < ticks; t++) {
    sim.finished = false;
    sim.step();
  }
}

/** The playground with a crumble wall across the flat at x 16..16.8. */
function crumbleGround(): DensityField {
  const wall = (x: number, y: number, z: number) => sdBox(x, y, z, 16.4, 3.5, 6, 0.4, 1.5, 6);
  return bake({
    size: [40, 12, 12],
    sdf(x, y, z) {
      const ramp = x < 14 ? 2 + ((14 - x) / 14) * 4 : 2;
      return Math.min(y - ramp, sdBox(x, y, z, 0.5, 6, 6, 0.5, 6, 6), sdBox(x, y, z, 39.5, 6, 6, 0.5, 6, 6), wall(x, y, z));
    },
    material: (x, y, z) => (wall(x, y, z) < 0.2 && y > 2.1 ? Mat.CRUMBLE : Mat.SOIL),
  });
}

describe("physics bodies", () => {
  it("a fast boulder bursts through crumble; bombs and slow boulders don't", () => {
    const sim = new Sim2(level([{ kind: "boulder", pos: [q(4), q(6.2) + 700, q(6)], r: 700 }]), crumbleGround());
    // A bomb-sized carve next to the wall leaves the crumble standing.
    (sim as unknown as { brush(i: number, b: unknown): void }).brush(-1, { op: "sphere", x: q(17.5) >> 4, y: q(3) >> 4, z: q(6) >> 4, r: 1536 >> 4, rough: 0 });
    expect(solid(sim.field, q(16.4), q(3), q(6))).toBe(true);
    const smashed: number[] = [];
    for (let t = 0; t < 900; t++) {
      sim.finished = false;
      for (const e of sim.step()) if (e.t === "body" && e.hit.kind === "smash") smashed.push(t);
    }
    expect(smashed.length).toBeGreaterThan(0);
    expect(solid(sim.field, q(16.4), q(3), q(6))).toBe(false);
    expect(sim.bodies.x(0)).toBeGreaterThan(q(17));

    // Released lower down the ramp, it's too slow to break through and bounces off.
    const slow = new Sim2(level([{ kind: "boulder", pos: [q(13.6), q(2.15) + 700, q(6)], r: 700 }]), crumbleGround());
    run(slow, 900);
    expect(solid(slow.field, q(16.4), q(3), q(6))).toBe(true);
  });

  it("a boulder rolls down the ramp and comes to rest on the flat", () => {
    const sim = new Sim2(level([{ kind: "boulder", pos: [q(4), q(6.2) + 700, q(6)], r: 700 }]), playground());
    const B = sim.bodies;
    run(sim, 30);
    expect(B.state[0]).toBe(BodyState.MOVING);
    run(sim, 1500);
    expect(B.state[0]).toBe(BodyState.REST);
    expect(B.x(0)).toBeGreaterThan(q(14));
    expect(Math.abs(B.y(0) - (q(2) + 700))).toBeLessThan(80);
  });

  it("a boulder on flat ground stays put, and lemmings treat it as a wall", () => {
    const sim = new Sim2(level([{ kind: "boulder", pos: [q(31), q(2) + 700, q(6)], r: 700 }], { lemmings: 1 }), playground());
    run(sim, 600);
    expect(sim.bodies.state[0]).toBe(BodyState.REST);
    expect(sim.bodies.x(0)).toBe(q(31));
    // The lemming walked east (+x), met the boulder and turned back west (give or take a wobble).
    expect(Math.abs(sim.lem.heading[0]! - 3072)).toBeLessThanOrEqual(100);
    expect(sim.lem.state[0]).toBe(LState.WALK);
  });

  it("is deterministic: the same run twice gives the same hash", () => {
    const defs: BodyDef[] = [{ kind: "boulder", pos: [q(4), q(6.2) + 700, q(6)], r: 700 }, { kind: "log", pos: [q(8), q(4.7) + 400, q(6)], r: 400, halfLen: 1500, axis: 0 }];
    const a = new Sim2(level(defs), playground()), b = new Sim2(level(defs), playground());
    run(a, 900);
    run(b, 900);
    expect(a.hash()).toBe(b.hash());
  });

  it("a block drops when its pillar is dug away and settles into terrain", () => {
    const sim = new Sim2(level([{ kind: "block", pos: [q(18), q(4) + 400, q(6)], half: [500, 400, 500], mat: Mat.STONE }]), playground());
    run(sim, 60);
    expect(sim.bodies.state[0]).toBe(BodyState.REST);
    // Knock the pillar out (as a digger/bomb would).
    (sim as unknown as { brush(i: number, b: unknown): void }).brush(-1, { op: "sphere", x: q(18) >> 4, y: q(3) >> 4, z: q(6) >> 4, r: (q(1.4)) >> 4, rough: 0 });
    run(sim, 240);
    expect(sim.bodies.state[0]).toBe(BodyState.GONE);
    // It became terrain on the floor: solid where the block now sits.
    expect(solid(sim.field, q(18), q(2) + 300, q(6))).toBe(true);
    expect(sim.field.mat(q(18) >> 8, (q(2) + 300) >> 8, q(6) >> 8)).toBe(Mat.STONE);
  });

  it("a rolling boulder crushes a lemming in its path", () => {
    const sim = new Sim2(level([{ kind: "boulder", pos: [q(3), q(6.4) + 700, q(6)], r: 700 }], { lemmings: 1, entrances: [{ pos: [q(15), q(3), q(6)], heading: 3072 }] }), playground());
    run(sim, 1200);
    expect(sim.lem.state[0]).toBe(LState.DEAD);
    expect(sim.lem.cause[0]).toBe(Cause.CRUSHED);
  });

  it("a walking lemming pushes a log along the floor", () => {
    const sim = new Sim2(level([{ kind: "log", pos: [q(29), q(2) + 400, q(6)], r: 400, halfLen: 1400, axis: 0 }], { lemmings: 1 }), playground());
    const x0 = sim.bodies.x(0);
    run(sim, 900);
    expect(sim.bodies.kind[0]).toBe(BodyKind.LOG);
    expect(sim.bodies.x(0)).toBeGreaterThan(x0 + q(3));
  });

  it("a seesaw tips toward the side the lemmings walk onto", () => {
    const sim = new Sim2(level([{ kind: "seesaw", pos: [q(31), q(2) + 900, q(6)], halfLen: q(3), axis: 1024, maxTilt: 300, tilt: 300 }], { lemmings: 3, releaseInterval: 40 }), playground());
    expect(sim.bodies.tilt[0]).toBe(300);
    // Lemmings come from the west, climb the low (west) end and walk past the pivot…
    let t = 0;
    while (sim.bodies.tilt[0] !== -300 && t++ < 2000) run(sim, 1);
    expect(sim.bodies.tilt[0]).toBe(-300);
    // …then turn at the far wall and walk back over: it tips back.
    t = 0;
    while (sim.bodies.tilt[0] !== 300 && t++ < 2000) run(sim, 1);
    expect(sim.bodies.tilt[0]).toBe(300);
  });
});
