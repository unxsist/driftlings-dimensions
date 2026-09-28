/**
 * Axis-aligned directions. Everything in the sim is expressed relative to a
 * lemming's gravity ("down") and facing ("forward"), so walls and ceilings
 * behave exactly like floors once gravity is rotated.
 */
export const enum Dir {
  PX = 0,
  NX = 1,
  PY = 2,
  NY = 3,
  PZ = 4,
  NZ = 5,
}

export type Vec3 = readonly [number, number, number];

export const DIR_VEC: readonly Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export function opposite(d: Dir): Dir {
  return (d ^ 1) as Dir;
}

export function axisOf(d: Dir): number {
  return d >> 1;
}

export function dirFromVec(x: number, y: number, z: number): Dir {
  if (x === 1) return Dir.PX;
  if (x === -1) return Dir.NX;
  if (y === 1) return Dir.PY;
  if (y === -1) return Dir.NY;
  if (z === 1) return Dir.PZ;
  return Dir.NZ;
}

/** Rotate `facing` 90° around the lemming's up axis. `right` follows the right-hand rule looking down gravity. */
export function turn(facing: Dir, gravity: Dir, right: boolean): Dir {
  const up = DIR_VEC[opposite(gravity)]!;
  const f = DIR_VEC[facing]!;
  // cross(f, up) gives the right-hand side when looking along f with `up` up.
  const cx = f[1] * up[2] - f[2] * up[1];
  const cy = f[2] * up[0] - f[0] * up[2];
  const cz = f[0] * up[1] - f[1] * up[0];
  const r = dirFromVec(cx, cy, cz);
  return right ? r : opposite(r);
}
