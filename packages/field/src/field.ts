/**
 * Chunked Int8 density field. Positive = solid, negative = air, surface at 0.
 * Cells are 0.25 world units (4 per driftling height). A parallel Uint8 array stores
 * the material of each cell. Chunks that are entirely air or solid store no data.
 */
export const CELL = 0.25;
export const CELLS_PER_UNIT = 4;
export const CHUNK = 32;
/** Density units per cell of signed distance: the field saturates ~2 cells from the surface. */
export const DENSITY_PER_CELL = 64;

export const enum Mat {
  AIR = 0,
  SOIL = 1,
  STONE = 2,
  WOOD = 3,
  SAND = 4,
  MOSS = 5,
  /** Cracked sandstone: skills and bombs can't break it, but a hurtling boulder can. */
  CRUMBLE = 6,
}

export function isIndestructible(m: number): boolean {
  return m === Mat.STONE;
}

/** Too hard for diggers, bashers and bombs. */
export function isHard(m: number): boolean {
  return m === Mat.STONE || m === Mat.CRUMBLE;
}

interface Chunk {
  d: Int8Array | null;
  m: Uint8Array | null;
  /** When d is null: the uniform density value. */
  fill: number;
  fillMat: number;
  version: number;
}

export class DensityField {
  /** Size in cells. */
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  /**
   * The world cell row of the field's first row: 0, or below zero when an island's root hangs
   * beneath the play space. Cell coordinates stay field-local; meshes and bakes add this.
   */
  readonly oy: number;
  private chunks: Chunk[];
  private dirty = new Set<number>();
  /**
   * Extra solids layered over the terrain (the sim's moving bodies): returns a density in
   * the same scale as sample.ts `density` for a Q10 point. Not copied by clone().
   */
  overlay: ((x: number, y: number, z: number) => number) | null = null;

  constructor(nx: number, ny: number, nz: number, oy = 0) {
    this.nx = nx;
    this.ny = ny;
    this.nz = nz;
    this.oy = oy;
    this.cx = Math.ceil(nx / CHUNK);
    this.cy = Math.ceil(ny / CHUNK);
    this.cz = Math.ceil(nz / CHUNK);
    this.chunks = Array.from({ length: this.cx * this.cy * this.cz }, () => ({ d: null, m: null, fill: -127, fillMat: 0, version: 0 }));
  }

  chunkIndex(cx: number, cy: number, cz: number): number {
    return cx + this.cx * (cz + this.cz * cy);
  }

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.nx && y < this.ny && z < this.nz;
  }

  /** Density at a cell; outside the field is air. */
  get(x: number, y: number, z: number): number {
    if (!this.inBounds(x, y, z)) return -127;
    const c = this.chunks[this.chunkIndex(x >> 5, y >> 5, z >> 5)]!;
    if (!c.d) return c.fill;
    return c.d[(x & 31) + ((z & 31) << 5) + ((y & 31) << 10)]!;
  }

  mat(x: number, y: number, z: number): number {
    if (!this.inBounds(x, y, z)) return Mat.AIR;
    const c = this.chunks[this.chunkIndex(x >> 5, y >> 5, z >> 5)]!;
    if (!c.m) return c.fillMat;
    return c.m[(x & 31) + ((z & 31) << 5) + ((y & 31) << 10)]!;
  }

  private materialize(c: Chunk): void {
    if (c.d) return;
    c.d = new Int8Array(CHUNK * CHUNK * CHUNK).fill(c.fill);
    c.m = new Uint8Array(CHUNK * CHUNK * CHUNK).fill(c.fillMat);
  }

  set(x: number, y: number, z: number, d: number, m?: number): void {
    if (!this.inBounds(x, y, z)) return;
    const ci = this.chunkIndex(x >> 5, y >> 5, z >> 5);
    const c = this.chunks[ci]!;
    this.materialize(c);
    const i = (x & 31) + ((z & 31) << 5) + ((y & 31) << 10);
    c.d![i] = d < -127 ? -127 : d > 127 ? 127 : d;
    if (m !== undefined) c.m![i] = m;
    c.version++;
    this.markDirtyAround(x, y, z);
  }

  /** Write a cell without marking anything dirty (baking a fresh field). */
  put(x: number, y: number, z: number, d: number, m: number): void {
    const c = this.chunks[this.chunkIndex(x >> 5, y >> 5, z >> 5)]!;
    this.materialize(c);
    const i = (x & 31) + ((z & 31) << 5) + ((y & 31) << 10);
    c.d![i] = d;
    c.m![i] = m;
  }

  /**
   * True when a chunk can't hold any surface: it and every neighbour the mesher reads from
   * are uniform, and all the same side (all air or all solid). Meshing it gives nothing.
   */
  quiet(ci: number): boolean {
    const [cx, cy, cz] = this.chunkCoords(ci);
    let sign = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx, y = cy + dy, z = cz + dz;
          // Outside the field reads as air.
          const out = x < 0 || y < 0 || z < 0 || x >= this.cx || y >= this.cy || z >= this.cz;
          const c = out ? null : this.chunks[this.chunkIndex(x, y, z)]!;
          if (c?.d) return false;
          const s = !c || c.fill <= 0 ? -1 : 1;
          if (sign && s !== sign) return false;
          sign = s;
        }
    return true;
  }

  /** A changed cell can affect the mesh of neighbouring chunks (surface nets reads a 1-cell border). */
  private markDirtyAround(x: number, y: number, z: number): void {
    for (let dy = -1; dy <= 1; dy += 2)
      for (let dz = -1; dz <= 1; dz += 2)
        for (let dx = -1; dx <= 1; dx += 2) {
          const X = x + dx, Y = y + dy, Z = z + dz;
          if (X < 0 || Y < 0 || Z < 0) continue;
          const cx = X >> 5, cy = Y >> 5, cz = Z >> 5;
          if (cx < this.cx && cy < this.cy && cz < this.cz) this.dirty.add(this.chunkIndex(cx, cy, cz));
        }
    this.dirty.add(this.chunkIndex(x >> 5, y >> 5, z >> 5));
  }

  takeDirty(): number[] {
    const d = [...this.dirty].sort((a, b) => a - b);
    this.dirty.clear();
    return d;
  }

  allChunks(): number[] {
    return this.chunks.map((_, i) => i);
  }

  chunkCoords(i: number): [number, number, number] {
    const cx = i % this.cx;
    const cz = Math.floor(i / this.cx) % this.cz;
    const cy = Math.floor(i / (this.cx * this.cz));
    return [cx, cy, cz];
  }

  /** Collapse chunks that ended up uniform (after baking) to save memory. */
  compact(): void {
    for (const c of this.chunks) {
      if (!c.d) continue;
      const v = c.d[0]!, m = c.m![0]!;
      let uniform = v === 127 || v === -127;
      for (let i = 1; uniform && i < c.d.length; i++) if (c.d[i] !== v || c.m![i] !== m) uniform = false;
      if (uniform) {
        c.fill = v;
        c.fillMat = m;
        c.d = null;
        c.m = null;
      }
    }
  }

  /**
   * Copy a chunk's region plus a 1-cell border on the high side into flat arrays for the
   * mesher (which runs in a worker and must not touch the field directly). The origin is in
   * world cells (the field's `oy` added), so the mesh comes out in world units.
   */
  extract(ci: number): { d: Int8Array; m: Uint8Array; origin: [number, number, number]; size: number } {
    const [cx, cy, cz] = this.chunkCoords(ci);
    const S = CHUNK + 3;
    const ox = cx * CHUNK - 1, oy = cy * CHUNK - 1, oz = cz * CHUNK - 1;
    const d = new Int8Array(S * S * S);
    const m = new Uint8Array(S * S * S);
    for (let y = 0; y < S; y++)
      for (let z = 0; z < S; z++)
        for (let x = 0; x < S; x++) {
          const i = x + S * (z + S * y);
          d[i] = this.get(ox + x, oy + y, oz + z);
          m[i] = this.mat(ox + x, oy + y, oz + z);
        }
    return { d, m, origin: [ox, oy + this.oy, oz], size: S };
  }

  /** Raw chunk access for serialization (not for gameplay code). */
  rawChunks(): readonly { d: Int8Array | null; m: Uint8Array | null; fill: number; fillMat: number }[] {
    return this.chunks;
  }

  setRawChunk(i: number, d: Int8Array | null, m: Uint8Array | null, fill: number, fillMat: number): void {
    const c = this.chunks[i]!;
    c.d = d;
    c.m = m;
    c.fill = fill;
    c.fillMat = fillMat;
    c.version++;
  }

  clone(): DensityField {
    const f = new DensityField(this.nx, this.ny, this.nz, this.oy);
    this.chunks.forEach((c, i) => f.setRawChunk(i, c.d ? c.d.slice() : null, c.m ? c.m.slice() : null, c.fill, c.fillMat));
    return f;
  }

  /** Stable hash of all density + material data (for determinism tests / server checks). */
  hash(): number {
    let h = 0x811c9dc5;
    for (const c of this.chunks) {
      if (!c.d) {
        h = Math.imul(h ^ (c.fill & 0xff), 0x01000193);
        h = Math.imul(h ^ c.fillMat, 0x01000193);
        continue;
      }
      for (let i = 0; i < c.d.length; i++) h = Math.imul(h ^ ((c.d[i]! & 0xff) | (c.m![i]! << 8)), 0x01000193);
    }
    return h >>> 0;
  }
}
