/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { Mat, bake, sdBox, toQ } from "@lr/field";
import { Down, FRAMES, FrameMap, LState, Sim2, dirToLocal, dirToWorld, frameView, groundBetween, type Level2 } from "@lr/sim2";

const q = toQ;
/** A floating slab, x 4..20, y 6..10, z 2..10, in a 24 × 16 × 12 field. */
const slab = () => bake({ size: [24, 16, 12], sdf: (x, y, z) => sdBox(x, y, z, 12, 8, 6, 8, 2, 4), material: () => Mat.SOIL });

function level(extra: Partial<Level2> = {}): Level2 {
  return {
    id: "gravity-test", name: "gravity", entrances: [{ pos: [q(6), q(10.2), q(6)], heading: 1024 }], exits: [], water: [],
    lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: { blocker: 1, builder: 1 }, timeLimit: 3000, parTime: 3000, wander: 0, ...extra,
    gravityStones: [
      // Over the east edge: down becomes -x, onto the cliff face.
      { pos: [q(20.6), q(9.4), q(6)], half: [q(0.5), q(0.7), q(3)], down: Down.NX },
      // Round the bottom corner: down becomes +y, onto the underside.
      { pos: [q(19.35), q(5.7), q(6)], half: [q(0.45), q(0.35), q(3)], down: Down.PY },
    ],
  };
}

describe("gravity frames", () => {
  it("frames are rotations that round-trip positions and directions", () => {
    const M = new FrameMap([96, 64, 48]);
    for (let g = 0; g < FRAMES.length; g++) {
      const p = M.toLocal(g, 1234, 5678, 910);
      expect(M.toWorld(g, p[0], p[1], p[2])).toEqual([1234, 5678, 910]);
      expect(dirToLocal(g, dirToWorld(g, [3, -5, 7]))).toEqual([3, -5, 7]);
    }
    // Down +y: local up is world -y.
    expect(dirToWorld(Down.PY, [0, 1, 0])).toEqual([0, -1, 0]);
    expect(dirToWorld(Down.NX, [0, 1, 0])).toEqual([1, 0, 0]);
  });

  it("the rotated field view finds the slab's underside as a floor", () => {
    const f = slab();
    const view = frameView(Down.PY, () => f);
    const M = new FrameMap([f.nx, f.ny, f.nz]);
    // Just under the slab (world y 5.5) is local height above the "floor" at world y 6.
    const [lx, ly, lz] = M.toLocal(Down.PY, q(12), q(5.5), q(6));
    const g = groundBetween(view, lx, ly + 64, ly - 1024, lz);
    const w = M.toWorld(Down.PY, lx, g, lz);
    expect(Math.abs(w[1] - q(6))).toBeLessThan(80);
  });

  it("a lemming walks off the edge, down the cliff face and along the underside", () => {
    const sim = new Sim2(level({ exits: [{ pos: [q(9), q(5.8), q(6)], radius: q(0.9) }] }), slab());
    const seen: number[] = [];
    let minY = Infinity;
    while (!sim.finished && sim.tick < 3000) {
      for (const e of sim.step()) if (e.t === "gravity") seen.push(e.down);
      if (sim.lem.grav[0] === Down.PY) minY = Math.min(minY, sim.lem.y[0]!);
    }
    expect(seen).toEqual([Down.NX, Down.PY]);
    expect(sim.stats.saved).toBe(1);
    // Hanging under the slab the whole way (never fell off into the sky below).
    expect(minY).toBeGreaterThan(q(5));
  });

  it("upside down, only ground-shaping skills are refused", () => {
    const sim = new Sim2(level(), slab());
    while (sim.lem.grav[0] !== Down.PY || sim.lem.state[0] !== LState.WALK) sim.step();
    expect(sim.whyNot(0, "builder")).toBe("sideways");
    expect(sim.canAssign(0, "blocker")).toBe(true);
  });
});
