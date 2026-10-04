import { CHUNK, DENSITY_PER_CELL, Mat, SUB, deserializeField } from "@driftlings/field";

/** A sphere carved out of the island (a dig, a tunnel, a bomb), in brush units (64 per world unit). */
export interface Carve {
  x: number;
  y: number;
  z: number;
  r: number;
  /** A blast that breaks crumbly sandstone too. */
  smash?: number;
  /** A dug shaft (a hole to stop at the rim of, not ground to walk down into). */
  hole?: number;
}

/**
 * A slab of ground laid under a path where the baked island has none (path/pathFloor.ts): a box
 * along heading (fx, fz) (Q14), half its length, width and height `hl`, `hw`, `hh`, in brush units,
 * of material `mat` (as the terrain's `addPlank` lays it).
 */
export interface Slab {
  x: number;
  y: number;
  z: number;
  fx: number;
  fz: number;
  hl: number;
  hw: number;
  hh: number;
  mat: number;
}

const N = CHUNK * CHUNK * CHUNK;
/** Cells per world unit, and the world size of one. */
const PER = 4, CELL = 0.25;
/** A carve's density round its rim (as the field's carveSphere works it out). */
const carved = (sd16: number) => -Math.max(-127, Math.min(127, Math.trunc((-sd16 * DENSITY_PER_CELL) / SUB)));
/** A slab's density at signed distance sd16 (as the field's addPlank works it out). */
const filled = (sd16: number) => Math.max(-127, Math.min(127, Math.trunc((-sd16 * DENSITY_PER_CELL) / SUB)));

/**
 * Where the drawn island is solid, read straight from the baked terrain the meshes are made from
 * (the session's own bytes, never copied), with the carves the terrain has drawn so far laid over
 * it. Driftlings ask it where the ground under their feet really is, whether their body is in rock
 * and how low a cave's roof hangs: a few dozen byte reads a question, far cheaper than a raycast.
 *
 * Carves are added as the sim makes them and counted as shown once the terrain has meshed them
 * (`Terrain.edits` / `editsShown`), so a Driftling only steps into a hole once it's drawn.
 */
export class GroundProbe {
  private bytes: Uint8Array;
  private nx: number;
  private ny: number;
  private nz: number;
  private oy: number;
  private cx: number;
  private cz: number;
  /** Per chunk: where its densities start in `bytes` (-1: uniform, see `fill`). */
  private off: Int32Array;
  private fill: Int8Array;
  private fillMat: Uint8Array;
  private carves: (Carve & { seq: number })[] = [];
  /** Carves near the column being asked about. */
  private near: Carve[] = [];
  /** Slabs laid under paths (always there: the terrain draws them before play starts), and those near. */
  private slabs: Slab[] = [];
  private nearSlabs: Slab[] = [];
  /** How many of the terrain's edits are drawn: carves made after that aren't there yet. */
  shown = 0;

  constructor(field: Uint8Array) {
    let raw = field;
    if (field[0] === 0x1f && field[1] === 0x8b) raw = GroundProbe.raw(field);
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const v2 = raw[3] === 50;
    this.bytes = raw;
    this.nx = dv.getUint16(4, true);
    this.ny = dv.getUint16(6, true);
    this.nz = dv.getUint16(8, true);
    this.oy = v2 ? dv.getInt16(10, true) : 0;
    this.cx = Math.ceil(this.nx / CHUNK);
    this.cz = Math.ceil(this.nz / CHUNK);
    const count = this.cx * Math.ceil(this.ny / CHUNK) * this.cz;
    this.off = new Int32Array(count);
    this.fill = new Int8Array(count);
    this.fillMat = new Uint8Array(count);
    let p = v2 ? 12 : 10;
    for (let i = 0; i < count; i++) {
      if (raw[p++] === 0) {
        this.off[i] = -1;
        this.fill[i] = dv.getInt8(p);
        this.fillMat[i] = raw[p + 1]!;
        p += 2;
      } else {
        this.off[i] = p;
        p += N * 2;
      }
    }
  }

  /** A gzipped field (a file) as raw bytes: through the field's own reader, written back out flat. */
  private static raw(gz: Uint8Array): Uint8Array {
    const f = deserializeField(gz);
    const chunks = f.rawChunks();
    let size = f.oy ? 12 : 10;
    for (const c of chunks) size += c.d ? 1 + N * 2 : 3;
    const out = new Uint8Array(size), dv = new DataView(out.buffer);
    out.set([76, 82, 70, f.oy ? 50 : 49], 0);
    dv.setUint16(4, f.nx, true);
    dv.setUint16(6, f.ny, true);
    dv.setUint16(8, f.nz, true);
    if (f.oy) dv.setInt16(10, f.oy, true);
    let p = f.oy ? 12 : 10;
    for (const c of chunks) {
      if (!c.d) {
        out[p++] = 0;
        dv.setInt8(p++, c.fill);
        out[p++] = c.fillMat;
      } else {
        out[p++] = 1;
        out.set(new Uint8Array(c.d.buffer, c.d.byteOffset, N), p);
        out.set(c.m!, p + N);
        p += N * 2;
      }
    }
    return out;
  }

  /** Slabs laid under paths (path/pathFloor.ts): ground from now on, through restarts too. */
  lay(slabs: Slab[]) {
    this.slabs.push(...slabs);
  }

  /** Back to the island as baked (a restart): the carves go, the slabs under paths stay. */
  reset() {
    this.carves = [];
    this.shown = 0;
  }

  /** Carves the sim just made, drawn once the terrain's edit number `seq` is shown. */
  add(carves: Carve[], seq: number) {
    for (const c of carves) this.carves.push({ ...c, seq });
  }

  /** The carves within reach of the column at (x, z), shown ones only (for the next questions). */
  private gather(x: number, z: number, reach: number) {
    this.near.length = 0;
    const X = x * 64, Z = z * 64;
    for (const c of this.carves) {
      if (c.seq > this.shown) continue;
      const r = c.r + reach * 64;
      if (Math.abs(c.x - X) < r && Math.abs(c.z - Z) < r) this.near.push(c);
    }
    this.nearSlabs.length = 0;
    for (const b of this.slabs) {
      const r = Math.max(b.hl, b.hw) + b.hh + reach * 64;
      if (Math.abs(b.x - X) < r && Math.abs(b.z - Z) < r) this.nearSlabs.push(b);
    }
  }

  /** Whether a carve that's drawn reaches near the column at (x, z). */
  carvedNear(x: number, z: number, reach = 0.6): boolean {
    this.gather(x, z, reach);
    return this.near.some((c) => c.hole);
  }

  /** The density of field cell (i, j, k) (j counted from the field's first row): + solid, − air. */
  private cell(i: number, j: number, k: number): number {
    if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) return -127;
    const ci = (i >> 5) + this.cx * ((k >> 5) + this.cz * (j >> 5));
    const o = this.off[ci]!;
    const at = (i & 31) + ((k & 31) << 5) + ((j & 31) << 10);
    let d = o < 0 ? this.fill[ci]! : (this.bytes[o + at]! << 24) >> 24;
    let slabMat = -1;
    // Slabs under paths first (laid before anything was carved), as the field's addPlank lays them.
    for (const b of this.nearSlabs) {
      const dx = i * SUB + 8 - b.x, dy = (j + this.oy) * SUB + 8 - b.y, dz = k * SUB + 8 - b.z;
      const along = Math.trunc((dx * b.fx + dz * b.fz) / 16384), side = Math.trunc((-dx * b.fz + dz * b.fx) / 16384);
      const qx = Math.abs(along) - b.hl, qy = Math.abs(dy) - b.hh, qz = Math.abs(side) - b.hw;
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
      const fd = filled(Math.floor(Math.sqrt(ox * ox + oy * oy + oz * oz)) + Math.min(Math.max(qx, qy, qz), 0));
      if (fd > d) {
        d = fd;
        if (fd > 0) slabMat = b.mat;
      }
    }
    if (this.near.length && d > -127) {
      const m = slabMat >= 0 ? slabMat : o < 0 ? this.fillMat[ci]! : this.bytes[o + N + at]!;
      // Carves never break stone, and crumble only when they smash (the field's carveSphere).
      if (m !== Mat.STONE) {
        const x16 = i * SUB + 8, y16 = (j + this.oy) * SUB + 8, z16 = k * SUB + 8;
        for (const c of this.near) {
          if (m === Mat.CRUMBLE && !c.smash) continue;
          const dx = x16 - c.x, dy = y16 - c.y, dz = z16 - c.z;
          const sd = Math.floor(Math.sqrt(dx * dx + dy * dy + dz * dz)) - c.r;
          if (sd < 32) d = Math.min(d, carved(sd));
        }
      }
    }
    return d;
  }

  /** The density at a world point, smooth between cells (+ solid; 64 = a quarter unit in). */
  density(x: number, y: number, z: number): number {
    this.gather(x, z, 0.5);
    return this.trilinear(x, y, z);
  }

  private trilinear(x: number, y: number, z: number): number {
    const fx = x * PER - 0.5, fy = y * PER - this.oy - 0.5, fz = z * PER - 0.5;
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz);
    const tx = fx - i, ty = fy - j, tz = fz - k;
    const c00 = this.cell(i, j, k) * (1 - tx) + this.cell(i + 1, j, k) * tx;
    const c10 = this.cell(i, j + 1, k) * (1 - tx) + this.cell(i + 1, j + 1, k) * tx;
    const c01 = this.cell(i, j, k + 1) * (1 - tx) + this.cell(i + 1, j, k + 1) * tx;
    const c11 = this.cell(i, j + 1, k + 1) * (1 - tx) + this.cell(i + 1, j + 1, k + 1) * tx;
    return (c00 * (1 - tz) + c01 * tz) * (1 - ty) + (c10 * (1 - tz) + c11 * tz) * ty;
  }

  /** The material of the island at a world point (Mat; as baked, without carves or slabs). */
  material(x: number, y: number, z: number): number {
    const i = Math.floor(x * PER), j = Math.floor(y * PER - this.oy), k = Math.floor(z * PER);
    if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) return Mat.AIR;
    const ci = (i >> 5) + this.cx * ((k >> 5) + this.cz * (j >> 5));
    const o = this.off[ci]!;
    return o < 0 ? this.fillMat[ci]! : this.bytes[o + N + (i & 31) + ((k & 31) << 5) + ((j & 31) << 10)]!;
  }

  /** How far into rock a point is (world units, 0 in the open; the field tells up to half a unit). */
  depth(x: number, y: number, z: number): number {
    return Math.max(0, this.density(x, y, z)) / (DENSITY_PER_CELL * PER);
  }

  /**
   * The ground under (x, z) near height y: the top of the first rock going down from `up` above
   * y, as far as `down` below it. Standing in rock at `up` (a Driftling sunk deep in a slope), the
   * top of that rock if it ends within half a unit higher. Null: no ground there.
   */
  floor(x: number, y: number, z: number, up = 0.6, down = 1): number | null {
    this.gather(x, z, 0.5);
    const fx = x * PER - 0.5, fz = z * PER - 0.5;
    const i = Math.floor(fx), k = Math.floor(fz), tx = fx - i, tz = fz - k;
    const w00 = (1 - tx) * (1 - tz), w10 = tx * (1 - tz), w01 = (1 - tx) * tz, w11 = tx * tz;
    const row = (j: number) => this.cell(i, j, k) * w00 + this.cell(i + 1, j, k) * w10 + this.cell(i, j, k + 1) * w01 + this.cell(i + 1, j, k + 1) * w11;
    const rowY = (j: number) => (j + this.oy + 0.5) * CELL;
    const top = Math.ceil((y + up) * PER - this.oy - 0.5), bottom = Math.floor((y - down) * PER - this.oy - 0.5);
    let above = row(top);
    if (above > 0) {
      // In rock already: where it ends above, if near.
      for (let j = top + 1; j <= top + 2; j++) {
        const v = row(j);
        if (v <= 0) return rowY(j - 1) + (above / (above - v)) * CELL;
        above = v;
      }
      return null;
    }
    for (let j = top - 1; j >= bottom; j--) {
      const v = row(j);
      if (v > 0) return rowY(j) + (v / (v - above)) * CELL;
      above = v;
    }
    return null;
  }

  /** The underside of the rock over (x, z) above height y, within `reach` (null: open sky). */
  ceiling(x: number, y: number, z: number, reach = 1.4): number | null {
    this.gather(x, z, 0.5);
    const fx = x * PER - 0.5, fz = z * PER - 0.5;
    const i = Math.floor(fx), k = Math.floor(fz), tx = fx - i, tz = fz - k;
    const w00 = (1 - tx) * (1 - tz), w10 = tx * (1 - tz), w01 = (1 - tx) * tz, w11 = tx * tz;
    const row = (j: number) => this.cell(i, j, k) * w00 + this.cell(i + 1, j, k) * w10 + this.cell(i, j, k + 1) * w01 + this.cell(i + 1, j, k + 1) * w11;
    const from = Math.floor(y * PER - this.oy - 0.5), to = Math.ceil((y + reach) * PER - this.oy - 0.5);
    let below = row(from);
    if (below > 0) return null;
    for (let j = from + 1; j <= to; j++) {
      const v = row(j);
      if (v > 0) return (j + this.oy + 0.5) * CELL - (v / (v - below)) * CELL;
      below = v;
    }
    return null;
  }

  /** Which way is out of the rock at a point, flat (x, z; unnormalised; 0, 0 deep inside). */
  outward(x: number, y: number, z: number): [number, number] {
    this.gather(x, z, 0.7);
    const e = 0.12;
    return [this.trilinear(x - e, y, z) - this.trilinear(x + e, y, z), this.trilinear(x, y, z - e) - this.trilinear(x, y, z + e)];
  }
}
