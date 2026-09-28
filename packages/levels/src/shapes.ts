import { LevelBuilder, Mat, type Pos } from "@lr/sim";

/**
 * A floating-island slab: flat walkable earth on top, with a rocky underside that
 * tapers down like the islands in the art direction.
 */
export function slab(b: LevelBuilder, x0: number, x1: number, z0: number, z1: number, top: number, depth = 3, seed = 1): void {
  b.box([x0, top - 1, z0], [x1, top, z1], Mat.EARTH);
  let r = seed * 9301 + 49297;
  const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (let d = 1; d <= depth; d++) {
    const y = top - 1 - d;
    if (y < 0) break;
    const inset = d;
    for (let x = x0 + inset; x <= x1 - inset; x++)
      for (let z = z0 + inset; z <= z1 - inset; z++) {
        if (d === depth && rand() < 0.5) continue;
        b.set(x, y, z, d > 1 ? Mat.STONE : Mat.EARTH);
      }
  }
}

export function column(b: LevelBuilder, x: number, z: number, y0: number, y1: number, m: number = Mat.STONE): void {
  b.box([x, y0, z], [x, y1, z], m);
}

export const P = (x: number, y: number, z: number): Pos => [x, y, z];
