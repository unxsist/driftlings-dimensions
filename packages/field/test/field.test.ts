import { describe, expect, it } from "vitest";
import { CELL, DensityField, Mat, SUB, bake, carveSphere, icos, isin, isqrt, joinShares, meshChunk, sdSphere, sharedChunks } from "../src";

describe("fixed", () => {
  it("isqrt matches floor(sqrt)", () => {
    for (const n of [0, 1, 2, 3, 4, 15, 16, 17, 99, 1e6, 123456789, 2 ** 31 - 1]) expect(isqrt(n)).toBe(Math.floor(Math.sqrt(n)));
  });
  it("trig table is a unit circle", () => {
    for (let a = 0; a < 4096; a += 37) {
      const r = Math.hypot(isin(a), icos(a));
      expect(Math.abs(r - 16384)).toBeLessThan(3);
    }
  });
});

describe("field", () => {
  const ball = () => bake({ size: [8, 8, 8], sdf: (x, y, z) => sdSphere(x, y, z, 4, 4, 4, 2.5), material: () => Mat.SOIL });

  it("bakes a sphere and meshes a closed smooth surface", () => {
    const f = ball();
    expect(f.get(16, 16, 16)).toBe(127);
    expect(f.get(0, 0, 0)).toBe(-127);
    const e = f.extract(0);
    const mesh = meshChunk(e.d, e.m, e.origin, e.size);
    expect(mesh.indices.length).toBeGreaterThan(300);
    // Every vertex sits near the sphere surface (smooth, not blocky).
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const r = Math.hypot(mesh.positions[i]! - 4, mesh.positions[i + 1]! - 4, mesh.positions[i + 2]! - 4);
      expect(Math.abs(r - 2.5)).toBeLessThan(CELL * 0.6);
    }
  });

  it("a bake in shares, put back together, is the whole bake to the byte", () => {
    // Big enough for many chunk lines, a surface in most, and a floor below zero.
    const scene = { size: [24, 20, 20] as [number, number, number], floor: -6, fineBelow: 2, sdf: (x: number, y: number, z: number) => Math.min(sdSphere(x, y, z, 12, 6, 10, 8), sdSphere(x, y, z, 5, -2, 6, 3)), material: (_x: number, y: number) => (y > 8 ? Mat.SOIL : Mat.STONE) };
    const whole = bake(scene);
    for (const count of [2, 3, 5]) {
      const chunks = Array.from({ length: count }, (_, index) => sharedChunks(bake(scene, { index, count }), { index, count })).flat();
      expect(chunks.length).toBe(whole.rawChunks().length);
      const joined = joinShares(whole, chunks);
      expect(joined.hash()).toBe(whole.hash());
      expect(serializeField(joined, false)).toEqual(serializeField(whole, false));
    }
  });

  it("carving is deterministic and marks chunks dirty", () => {
    const a = ball(), b = ball();
    carveSphere(a, 64 * SUB / 4 * 1, 96 * SUB / 4, 64 * SUB / 4, 20);
    carveSphere(b, 64 * SUB / 4 * 1, 96 * SUB / 4, 64 * SUB / 4, 20);
    expect(a.hash()).toBe(b.hash());
    expect(a.takeDirty().length).toBeGreaterThan(0);
    expect(a.hash()).not.toBe(ball().hash());
  });

  it("stores uniform chunks compactly", () => {
    const f = new DensityField(96, 32, 32);
    f.compact();
    expect(f.get(50, 5, 5)).toBe(-127);
  });
});

import { deserializeField, serializeField } from "../src";
describe("serialize", () => {
  it("round-trips a baked field byte-identically", () => {
    const f = bake({ size: [12, 8, 12], sdf: (x, y, z) => sdSphere(x, y, z, 6, 3, 6, 3), material: () => Mat.SOIL });
    const g = deserializeField(serializeField(f));
    expect(g.hash()).toBe(f.hash());
    expect(g.get(24, 12, 24)).toBe(f.get(24, 12, 24));
  });

  it("keeps a field that starts below y = 0 (an island's root), meshing it in world units", () => {
    const f = bake({ size: [12, 4, 12], floor: -6, sdf: (x, y, z) => sdSphere(x, y, z, 6, -2, 6, 3), material: () => Mat.STONE });
    expect(f.oy).toBe(-24);
    expect(f.ny).toBe(40);
    const g = deserializeField(serializeField(f));
    expect(g.oy).toBe(-24);
    expect(g.hash()).toBe(f.hash());
    let lo = Infinity, hi = -Infinity;
    for (const ci of g.allChunks()) {
      const e = g.extract(ci);
      const m = meshChunk(e.d, e.m, e.origin, e.size);
      for (let i = 1; i < m.positions.length; i += 3) (lo = Math.min(lo, m.positions[i]!)), (hi = Math.max(hi, m.positions[i]!));
    }
    expect(Math.abs(lo - -5)).toBeLessThan(CELL);
    expect(Math.abs(hi - 1)).toBeLessThan(CELL);
  });
});
