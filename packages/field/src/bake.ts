import { CELL, DENSITY_PER_CELL, DensityField, Mat } from "./field";

/** A float SDF scene used only for authoring; baking quantizes it once. */
export interface SdfScene {
  /** World-space size in units (x and z from 0; y from `floor` up to size[1]). */
  size: [number, number, number];
  /** Where the field starts below (world y, ≤ 0; rounded down to a whole cell). Default 0. */
  floor?: number;
  /**
   * Below this world y the bake looks closer before evaluating every cell: a block near a surface
   * is checked again in 2×2×2 parts, and only the parts near it are filled in cell by cell (the
   * island's root, a lot of surface whose cells are mostly saturated). Above it, as ever.
   */
  fineBelow?: number;
  /** Signed distance in world units (negative inside solid). */
  sdf(x: number, y: number, z: number): number;
  /** Material for a solid point. */
  material(x: number, y: number, z: number): number;
}

/**
 * One of `count` shares of a bake (for baking in parallel): the lines of chunks (a row of chunks
 * along x, at one chunk height and depth) whose index is `index` modulo `count`. Every cell comes
 * out exactly as a whole bake makes it; the shares' chunks together are the whole field.
 */
export interface BakeShare {
  index: number;
  count: number;
}

/** Whether a share bakes the chunk line at chunk height `cy` and depth `cz` (of `czs` deep). */
export function sharesLine(share: BakeShare | undefined, cy: number, cz: number, czs: number): boolean {
  return !share || (cy * czs + cz) % share.count === share.index;
}

export function bake(scene: SdfScene, share?: BakeShare): DensityField {
  const oy = Math.min(0, Math.floor((scene.floor ?? 0) / CELL));
  const nx = Math.ceil(scene.size[0] / CELL), ny = Math.ceil(scene.size[1] / CELL) - oy, nz = Math.ceil(scene.size[2] / CELL);
  const f = new DensityField(nx, ny, nz, oy);
  // Coarse pass: 4x4x4-cell blocks whose centre is far from any surface are uniform, so we
  // skip evaluating every cell in them (and below `fineBelow`, the same again for 2x2x2 parts).
  // SDFs are Lipschitz-1, so the bound is safe.
  const B = 4, H = 2;
  const reach = Math.sqrt(3) * (B / 2) * CELL + 2.5 * CELL;
  const reachH = Math.sqrt(3) * (H / 2) * CELL + 2.5 * CELL;
  const fine = scene.fineBelow ?? -Infinity;
  /** One cell, evaluated. */
  const cell = (x: number, y: number, z: number) => {
    const wx = (x + 0.5) * CELL, wy = (y + oy + 0.5) * CELL, wz = (z + 0.5) * CELL;
    const sd = scene.sdf(wx, wy, wz);
    const d = Math.max(-127, Math.min(127, Math.round((-sd / CELL) * DENSITY_PER_CELL)));
    if (d === -127) return;
    f.put(x, y, z, d, d > -40 ? scene.material(wx, wy, wz) : Mat.AIR);
  };
  /** A block near a surface, part by part (2×2×2 cells each). */
  const bakeParts = (bx: number, by: number, bz: number) => {
    for (let hy = by; hy < Math.min(by + B, ny); hy += H)
      for (let hz = bz; hz < Math.min(bz + B, nz); hz += H)
        for (let hx = bx; hx < Math.min(bx + B, nx); hx += H) {
          const ch = scene.sdf((hx + H / 2) * CELL, (hy + oy + H / 2) * CELL, (hz + H / 2) * CELL);
          if (ch > reachH) continue;
          const solid = ch < -reachH ? scene.material((hx + H / 2) * CELL, (hy + oy + H / 2) * CELL, (hz + H / 2) * CELL) : -1;
          for (let y = hy; y < Math.min(hy + H, ny); y++)
            for (let z = hz; z < Math.min(hz + H, nz); z++)
              for (let x = hx; x < Math.min(hx + H, nx); x++) {
                if (solid >= 0) f.put(x, y, z, 127, solid);
                else cell(x, y, z);
              }
        }
  };
  for (let by = 0; by < ny; by += B)
    for (let bz = 0; bz < nz; bz += B) {
      // (A block lies in one chunk: 4 divides the chunk's 32.)
      if (!sharesLine(share, by >> 5, bz >> 5, f.cz)) continue;
      for (let bx = 0; bx < nx; bx += B) {
        const c = scene.sdf((bx + B / 2) * CELL, (by + oy + B / 2) * CELL, (bz + B / 2) * CELL);
        if (c > reach) continue; // all air (the field's default)
        const solidBlock = c < -reach;
        const mat = solidBlock ? scene.material((bx + B / 2) * CELL, (by + oy + B / 2) * CELL, (bz + B / 2) * CELL) : 0;
        if (!solidBlock && (by + oy + B) * CELL <= fine) {
          bakeParts(bx, by, bz);
          continue;
        }
        for (let y = by; y < Math.min(by + B, ny); y++)
          for (let z = bz; z < Math.min(bz + B, nz); z++)
            for (let x = bx; x < Math.min(bx + B, nx); x++) {
              if (solidBlock) {
                f.put(x, y, z, 127, mat);
                continue;
              }
              cell(x, y, z);
            }
      }
    }
  f.compact();
  return f;
}

/** A baked chunk as a share hands it over (its index in the field, and its raw data). */
export interface BakedChunk {
  i: number;
  d: Int8Array | null;
  m: Uint8Array | null;
  fill: number;
  fillMat: number;
}

/** The chunks of `f` that `share` baked. */
export function sharedChunks(f: DensityField, share: BakeShare): BakedChunk[] {
  const out: BakedChunk[] = [];
  f.rawChunks().forEach((c, i) => {
    const [, cy, cz] = f.chunkCoords(i);
    if (sharesLine(share, cy, cz, f.cz)) out.push({ i, d: c.d, m: c.m, fill: c.fill, fillMat: c.fillMat });
  });
  return out;
}

/** A field put together from every share's chunks (the same as baking it whole). */
export function joinShares(dims: { nx: number; ny: number; nz: number; oy: number }, chunks: Iterable<BakedChunk>): DensityField {
  const f = new DensityField(dims.nx, dims.ny, dims.nz, dims.oy);
  for (const c of chunks) f.setRawChunk(c.i, c.d, c.m, c.fill, c.fillMat);
  f.takeDirty();
  return f;
}

// ─── Float SDF authoring helpers (never used by the sim) ────────────────────

export const sdSphere = (x: number, y: number, z: number, cx: number, cy: number, cz: number, r: number) => Math.hypot(x - cx, y - cy, z - cz) - r;

export function sdEllipsoid(x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): number {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
  const k0 = Math.hypot(px, py, pz);
  const k1 = Math.hypot(px / rx, py / ry, pz / rz);
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

export function sdCapsule(x: number, y: number, z: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): number {
  const pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}

export function sdBox(x: number, y: number, z: number, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, round = 0): number {
  const qx = Math.abs(x - cx) - hx + round, qy = Math.abs(y - cy) - hy + round, qz = Math.abs(z - cz) - hz + round;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - round;
}

export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

export function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

/** Cheap value noise for organic breakup during authoring. */
export function vnoise(x: number, y: number, z: number): number {
  const h = (i: number, j: number, k: number) => {
    let n = (i * 374761393 + j * 668265263 + k * 1274126177) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

export function fbm(x: number, y: number, z: number, oct = 4): number {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x * f, y * f, z * f);
    f *= 2.03;
    a *= 0.5;
  }
  return s;
}
