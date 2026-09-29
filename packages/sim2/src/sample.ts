import { Mat, type DensityField } from "@lr/field";

/**
 * Integer terrain queries on the density field. Positions are Q10 (1024 = one unit =
 * four 0.25-unit cells, so one cell = 256). Everything is integer arithmetic on
 * doubles below 2^53, so every JS engine gives identical results.
 */
export const CELL_Q = 256;

/** Trilinear density at a Q position. Positive = solid. Scale: ±127 · 2^24. */
export function density(f: DensityField, x: number, y: number, z: number): number {
  const fx = x - 128, fy = y - 128, fz = z - 128;
  const ix = fx >> 8, iy = fy >> 8, iz = fz >> 8;
  const tx = fx & 255, ty = fy & 255, tz = fz & 255;
  const ux = 256 - tx, uy = 256 - ty, uz = 256 - tz;
  const c00 = f.get(ix, iy, iz) * ux + f.get(ix + 1, iy, iz) * tx;
  const c10 = f.get(ix, iy + 1, iz) * ux + f.get(ix + 1, iy + 1, iz) * tx;
  const c01 = f.get(ix, iy, iz + 1) * ux + f.get(ix + 1, iy, iz + 1) * tx;
  const c11 = f.get(ix, iy + 1, iz + 1) * ux + f.get(ix + 1, iy + 1, iz + 1) * tx;
  const c0 = c00 * uy + c10 * ty;
  const c1 = c01 * uy + c11 * ty;
  const d = c0 * uz + c1 * tz;
  if (f.overlay) {
    const o = f.overlay(x, y, z);
    if (o > d) return o;
  }
  return d;
}

/** Density units per Q10 of signed distance (64 per 0.25-unit cell, times the 2^24 trilinear weights). */
export const DENSITY_PER_Q = 4194304;
export const DENSITY_MAX = 127 * 16777216;

export function solid(f: DensityField, x: number, y: number, z: number): boolean {
  return density(f, x, y, z) > 0;
}

/** Material of the cell containing a Q position. */
export function materialAt(f: DensityField, x: number, y: number, z: number): number {
  // Bodies (boulders, blocks…) can't be dug or bashed: they read as stone.
  if (f.overlay && f.overlay(x, y, z) > 0) return Mat.STONE;
  return f.mat(x >> 8, y >> 8, z >> 8);
}

export const GROUND_NONE = -0x7fffffff;
export const GROUND_BLOCKED = 0x7fffffff;

/**
 * Scan down from `top` to `bottom` at (x, z) in 1/16-unit steps and return the Q height of
 * the first air→solid crossing, GROUND_BLOCKED if `top` is already inside solid, or
 * GROUND_NONE if there is only air.
 */
export function groundBetween(f: DensityField, x: number, top: number, bottom: number, z: number): number {
  let prev = density(f, x, top, z);
  if (prev > 0) return GROUND_BLOCKED;
  for (let y = top - 64; y >= bottom; y -= 64) {
    const d = density(f, x, y, z);
    if (d > 0) {
      // Linear interpolation between the air sample (prev ≤ 0) and the solid one.
      return y + 64 - Math.floor((64 * -prev) / (d - prev));
    }
    prev = d;
  }
  return GROUND_NONE;
}

/** Horizontal outward normal of the surface near a point, as integers (unnormalized). */
export function wallNormal(f: DensityField, x: number, y: number, z: number): [number, number] {
  const gx = density(f, x + 96, y, z) - density(f, x - 96, y, z);
  const gz = density(f, x, y, z + 96) - density(f, x, y, z - 96);
  return [-gx, -gz];
}
