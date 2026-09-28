import { Mat, PHASE_A, PHASE_B, PHASE_BOTH } from "./grid";
import type { Level, Pos } from "./types";

/** Small authoring DSL for building levels in code (campaign, tests, daily seeds). */
export class LevelBuilder {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly mat: Uint8Array;
  readonly phase: Uint8Array;

  constructor(sx: number, sy: number, sz: number) {
    this.sx = sx;
    this.sy = sy;
    this.sz = sz;
    this.mat = new Uint8Array(sx * sy * sz);
    this.phase = new Uint8Array(sx * sy * sz).fill(PHASE_BOTH);
  }

  private idx(x: number, y: number, z: number) {
    return x + this.sx * (z + this.sz * y);
  }

  set(x: number, y: number, z: number, m: number, ph = PHASE_BOTH): this {
    if (x < 0 || y < 0 || z < 0 || x >= this.sx || y >= this.sy || z >= this.sz) return this;
    const i = this.idx(x, y, z);
    this.mat[i] = m;
    this.phase[i] = m === Mat.AIR ? PHASE_BOTH : ph;
    return this;
  }

  /** Fill an inclusive box. */
  box(a: Pos, b: Pos, m: number = Mat.EARTH, ph = PHASE_BOTH): this {
    const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
    const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
    const [z0, z1] = [Math.min(a[2], b[2]), Math.max(a[2], b[2])];
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.set(x, y, z, m, ph);
    return this;
  }

  clear(a: Pos, b: Pos): this {
    return this.box(a, b, Mat.AIR);
  }

  phaseA(a: Pos, b: Pos, m: number = Mat.EARTH): this {
    return this.box(a, b, m, PHASE_A);
  }

  phaseB(a: Pos, b: Pos, m: number = Mat.EARTH): this {
    return this.box(a, b, m, PHASE_B);
  }

  /** A rounded-ish island: filled ellipse footprint that tapers downward like a floating rock. */
  island(cx: number, cz: number, rx: number, rz: number, top: number, depth: number, m: number = Mat.EARTH): this {
    for (let d = 0; d < depth; d++) {
      const shrink = 1 - (d / depth) ** 1.6;
      const ex = rx * shrink, ez = rz * shrink;
      for (let z = Math.floor(cz - ez); z <= Math.ceil(cz + ez); z++)
        for (let x = Math.floor(cx - ex); x <= Math.ceil(cx + ex); x++) {
          const nx = (x - cx) / Math.max(0.5, ex), nz = (z - cz) / Math.max(0.5, ez);
          if (nx * nx + nz * nz <= 1) this.set(x, top - d, z, d > 2 ? Mat.STONE : m);
        }
    }
    return this;
  }

  build(meta: Omit<Level, "size" | "mat" | "phase">): Level {
    let usesPhase = false;
    for (let i = 0; i < this.phase.length; i++) if (this.phase[i] !== PHASE_BOTH) { usesPhase = true; break; }
    return {
      ...meta,
      size: [this.sx, this.sy, this.sz],
      mat: this.mat.slice(),
      ...(usesPhase ? { phase: this.phase.slice() } : {}),
    };
  }
}
