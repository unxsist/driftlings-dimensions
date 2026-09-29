import { DENSITY_PER_CELL, DensityField, isHard, isIndestructible, Mat } from "./field";
import { isqrt } from "./fixed";

/**
 * Integer SDF brushes in cell units scaled by 16 (sub-cell precision), so the sim can
 * carve and add terrain deterministically. Positions are in "cell16" units: 1 cell = 16.
 */
export const SUB = 16;

function clampD(v: number): number {
  return v < -127 ? -127 : v > 127 ? 127 : v;
}

/** Density a brush of signed distance `sd16` (cell16 units, negative inside) imposes. */
function brushDensity(sd16: number): number {
  return clampD(Math.trunc((-sd16 * DENSITY_PER_CELL) / SUB));
}

function box(field: DensityField, cx: number, cy: number, cz: number, r: number) {
  const x0 = Math.max(0, ((cx - r) >> 4) - 2), x1 = Math.min(field.nx - 1, ((cx + r) >> 4) + 2);
  const y0 = Math.max(0, ((cy - r) >> 4) - 2), y1 = Math.min(field.ny - 1, ((cy + r) >> 4) + 2);
  const z0 = Math.max(0, ((cz - r) >> 4) - 2), z1 = Math.min(field.nz - 1, ((cz + r) >> 4) + 2);
  return { x0, x1, y0, y1, z0, z1 };
}

/** Carve a sphere (dig/bomb; `smash`: a boulder, which also breaks crumble). Returns the cells changed. */
export function carveSphere(field: DensityField, cx: number, cy: number, cz: number, r: number, rough = 0, smash = false): number {
  const b = box(field, cx, cy, cz, r);
  let n = 0;
  for (let y = b.y0; y <= b.y1; y++)
    for (let z = b.z0; z <= b.z1; z++)
      for (let x = b.x0; x <= b.x1; x++) {
        const m = field.mat(x, y, z);
        if (smash ? isIndestructible(m) : isHard(m)) continue;
        const dx = x * SUB + 8 - cx, dy = y * SUB + 8 - cy, dz = z * SUB + 8 - cz;
        let sd = isqrt(dx * dx + dy * dy + dz * dz) - r;
        if (rough) sd += ((((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) % (rough * 2 + 1)) - rough;
        const old = field.get(x, y, z);
        const nd = Math.min(old, -brushDensity(sd));
        if (nd !== old) {
          field.set(x, y, z, nd, nd < 0 ? Mat.AIR : m);
          n++;
        }
      }
  return n;
}

/** Add a sphere of material (builders, falling blocks). */
export function addSphere(field: DensityField, cx: number, cy: number, cz: number, r: number, mat: number): number {
  const b = box(field, cx, cy, cz, r);
  let n = 0;
  for (let y = b.y0; y <= b.y1; y++)
    for (let z = b.z0; z <= b.z1; z++)
      for (let x = b.x0; x <= b.x1; x++) {
        const dx = x * SUB + 8 - cx, dy = y * SUB + 8 - cy, dz = z * SUB + 8 - cz;
        const sd = isqrt(dx * dx + dy * dy + dz * dz) - r;
        const old = field.get(x, y, z);
        const nd = Math.max(old, brushDensity(sd));
        if (nd !== old) {
          field.set(x, y, z, nd, nd > 0 ? mat : field.mat(x, y, z));
          n++;
        }
      }
  return n;
}

/** Add an axis-aligned-in-heading box (builder planks). Heading given as integer unit vector (fx, fz) in Q14. */
export function addPlank(field: DensityField, cx: number, cy: number, cz: number, fx: number, fz: number, halfLen: number, halfW: number, halfH: number, mat = Mat.WOOD): number {
  const r = Math.max(halfLen, halfW) + halfH;
  const b = box(field, cx, cy, cz, r);
  let n = 0;
  for (let y = b.y0; y <= b.y1; y++)
    for (let z = b.z0; z <= b.z1; z++)
      for (let x = b.x0; x <= b.x1; x++) {
        const dx = x * SUB + 8 - cx, dy = y * SUB + 8 - cy, dz = z * SUB + 8 - cz;
        const along = Math.trunc((dx * fx + dz * fz) / 16384);
        const side = Math.trunc((-dx * fz + dz * fx) / 16384);
        const qx = Math.abs(along) - halfLen, qy = Math.abs(dy) - halfH, qz = Math.abs(side) - halfW;
        const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
        const sd = isqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0);
        const old = field.get(x, y, z);
        const nd = Math.max(old, brushDensity(sd));
        if (nd !== old) {
          field.set(x, y, z, nd, nd > 0 ? mat : field.mat(x, y, z));
          n++;
        }
      }
  return n;
}

/** Carve a box oriented along heading (fx, fz) in Q14 — a flat-floored breach. `smash` also breaks crumble. */
export function cutPlank(field: DensityField, cx: number, cy: number, cz: number, fx: number, fz: number, halfLen: number, halfW: number, halfH: number, smash = false): number {
  const r = Math.max(halfLen, halfW) + halfH;
  const b = box(field, cx, cy, cz, r);
  let n = 0;
  for (let y = b.y0; y <= b.y1; y++)
    for (let z = b.z0; z <= b.z1; z++)
      for (let x = b.x0; x <= b.x1; x++) {
        const m = field.mat(x, y, z);
        if (smash ? isIndestructible(m) : isHard(m)) continue;
        const dx = x * SUB + 8 - cx, dy = y * SUB + 8 - cy, dz = z * SUB + 8 - cz;
        const along = Math.trunc((dx * fx + dz * fz) / 16384);
        const side = Math.trunc((-dx * fz + dz * fx) / 16384);
        const qx = Math.abs(along) - halfLen, qy = Math.abs(dy) - halfH, qz = Math.abs(side) - halfW;
        const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
        const sd = isqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0);
        const old = field.get(x, y, z);
        const nd = Math.min(old, -brushDensity(sd));
        if (nd !== old) {
          field.set(x, y, z, nd, nd < 0 ? Mat.AIR : m);
          n++;
        }
      }
  return n;
}
