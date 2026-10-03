/**
 * The distance (across the ground: x and z) from anywhere to the nearest of `pts`. The dressing
 * asks it of the paths' points a few hundred thousand times while it scatters grass, flowers and
 * homesteads, and visiting every point each time was a third of a second of a big level's load.
 * The points go in a grid, and a question looks in rings of cells out from its own until nothing
 * nearer can be left: the same answer, to the last bit, as visiting them all.
 */
export function nearestOn(pts: { x: number; z: number }[], cell = 2): (x: number, z: number) => number {
  if (!pts.length) return () => Infinity;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    z0 = Math.min(z0, p.z);
    x1 = Math.max(x1, p.x);
    z1 = Math.max(z1, p.z);
  }
  const nx = Math.floor((x1 - x0) / cell) + 1, nz = Math.floor((z1 - z0) / cell) + 1;
  const cellOf = (x: number, z: number) => Math.floor((x - x0) / cell) + Math.floor((z - z0) / cell) * nx;
  // Each cell's points, one after another: cell c's are from start[c] to start[c + 1].
  const start = new Int32Array(nx * nz + 1);
  for (const p of pts) start[cellOf(p.x, p.z) + 1]!++;
  for (let c = 0; c < nx * nz; c++) start[c + 1]! += start[c]!;
  const fill = start.slice(0, nx * nz);
  const xs = new Float64Array(pts.length), zs = new Float64Array(pts.length);
  for (const p of pts) {
    const k = fill[cellOf(p.x, p.z)]!++;
    xs[k] = p.x;
    zs[k] = p.z;
  }
  return (x, z) => {
    const cx = Math.floor((x - x0) / cell), cz = Math.floor((z - z0) / cell);
    // Past this ring, every cell has been looked in.
    const last = Math.max(cx, nx - 1 - cx, cz, nz - 1 - cz);
    let best = Infinity;
    const visit = (gx: number, gz: number) => {
      if (gx < 0 || gz < 0 || gx >= nx || gz >= nz) return;
      const c = gx + gz * nx;
      for (let k = start[c]!; k < start[c + 1]!; k++) best = Math.min(best, (xs[k]! - x) ** 2 + (zs[k]! - z) ** 2);
    };
    for (let r = 0; r <= last; r++) {
      if (r === 0) visit(cx, cz);
      else {
        for (let gx = cx - r; gx <= cx + r; gx++) {
          visit(gx, cz - r);
          visit(gx, cz + r);
        }
        for (let gz = cz - r + 1; gz <= cz + r - 1; gz++) {
          visit(cx - r, gz);
          visit(cx + r, gz);
        }
      }
      // Anything in a ring further out is at least r cells away.
      if (best <= (r * cell) ** 2) break;
    }
    return Math.sqrt(best);
  };
}
