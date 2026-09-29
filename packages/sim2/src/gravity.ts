import type { DensityField } from "@lr/field";

/**
 * Gravity frames. Each lemming has one of six "downs"; it walks, falls and climbs in a local
 * frame where its down is -y, using the same code as everyone else. The frame is a rotation
 * of the world by quarter turns (axis permutation + sign flips), so every coordinate maps
 * exactly between world and local, and the terrain can be read through a rotated view.
 *
 *   0: down -y (normal)   1: down +y (ceilings, the island's underside)
 *   2: down -x            3: down +x
 *   4: down -z            5: down +z        (walls)
 */
export const enum Down {
  NY = 0,
  PY = 1,
  NX = 2,
  PX = 3,
  NZ = 4,
  PZ = 5,
}

const K = [0, 1, 2] as const;

/** world axis k = sign[k] · local axis perm[k] (orientation-preserving). */
export interface Frame {
  perm: [number, number, number];
  sign: [number, number, number];
}

export const FRAMES: readonly Frame[] = [
  { perm: [0, 1, 2], sign: [1, 1, 1] },
  { perm: [0, 1, 2], sign: [1, -1, -1] },
  { perm: [1, 0, 2], sign: [1, -1, 1] },
  { perm: [1, 0, 2], sign: [-1, 1, 1] },
  { perm: [0, 2, 1], sign: [1, -1, 1] },
  { perm: [0, 2, 1], sign: [1, 1, -1] },
];

/** The world direction of a local vector in frame g (no translation). */
export function dirToWorld(g: number, l: readonly number[]): [number, number, number] {
  const F = FRAMES[g]!;
  return [F.sign[0] * l[F.perm[0]]! + 0, F.sign[1] * l[F.perm[1]]! + 0, F.sign[2] * l[F.perm[2]]! + 0];
}

/** The local direction (frame g) of a world vector. */
export function dirToLocal(g: number, w: readonly number[]): [number, number, number] {
  const F = FRAMES[g]!, l: [number, number, number] = [0, 0, 0];
  for (const k of K) l[F.perm[k]] = F.sign[k] * w[k]! + 0;
  return l;
}

/** World "up" of frame g as a unit axis vector. */
export const upOf = (g: number) => dirToWorld(g, [0, 1, 0]);

/** The frame whose down is the given world axis vector (one non-zero component). */
export function downFrame(d: readonly number[]): number {
  if (d[1]! < 0) return Down.NY;
  if (d[1]! > 0) return Down.PY;
  if (d[0]! < 0) return Down.NX;
  if (d[0]! > 0) return Down.PX;
  return d[2]! < 0 ? Down.NZ : Down.PZ;
}

/** Maps positions (Q) between the world and frame g, for a field of n cells per axis. */
export class FrameMap {
  constructor(readonly n: readonly [number, number, number]) {}
  toLocal(g: number, x: number, y: number, z: number): [number, number, number] {
    const F = FRAMES[g]!, w = [x, y, z], l: [number, number, number] = [0, 0, 0];
    for (const k of K) l[F.perm[k]] = F.sign[k] > 0 ? w[k]! : this.n[k] * 256 - w[k]!;
    return l;
  }
  toWorld(g: number, x: number, y: number, z: number): [number, number, number] {
    const F = FRAMES[g]!, l = [x, y, z], w: [number, number, number] = [0, 0, 0];
    for (const k of K) w[k] = F.sign[k] > 0 ? l[F.perm[k]]! : this.n[k] * 256 - l[F.perm[k]]!;
    return w;
  }
}

/**
 * The terrain as seen from frame g: cell lookups, materials and the body/spirit overlay all
 * map through the rotation, so `density`, `groundBetween` and friends work unchanged.
 * Cell centres map onto cell centres, so sampling is exact.
 */
export function frameView(g: number, base: () => DensityField): DensityField {
  const F = FRAMES[g]!;
  const n = () => { const f = base(); return [f.nx, f.ny, f.nz] as const; };
  const cell = (c: readonly number[]): [number, number, number] => {
    const N = n();
    const w: [number, number, number] = [0, 0, 0];
    for (const k of K) w[k] = F.sign[k] > 0 ? c[F.perm[k]]! : N[k]! - 1 - c[F.perm[k]]!;
    return w;
  };
  const view = {
    get(x: number, y: number, z: number) {
      const w = cell([x, y, z]);
      return base().get(w[0], w[1], w[2]);
    },
    mat(x: number, y: number, z: number) {
      const w = cell([x, y, z]);
      return base().mat(w[0], w[1], w[2]);
    },
    get overlay() {
      const f = base();
      if (!f.overlay) return null;
      const o = f.overlay;
      return (x: number, y: number, z: number) => {
        const N = [f.nx, f.ny, f.nz], l = [x, y, z], w = [0, 0, 0];
        for (const k of K) w[k] = F.sign[k] > 0 ? l[F.perm[k]]! : N[k]! * 256 - l[F.perm[k]]!;
        return o(w[0]!, w[1]!, w[2]!);
      };
    },
  };
  return view as unknown as DensityField;
}

/**
 * The heading (0..4095) in frame g of a world direction lying in that frame's walking plane —
 * for authoring guides on walls and ceilings (float maths; not used by the sim itself).
 */
export function headingIn(g: number, dx: number, dy: number, dz: number): number {
  const l = dirToLocal(g, [dx, dy, dz]);
  return ((Math.round((Math.atan2(l[0], l[2]) / (Math.PI * 2)) * 4096) % 4096) + 4096) % 4096;
}
