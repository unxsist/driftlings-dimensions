import { DIR_VEC, type Dir } from "./dirs";

export const enum Mat {
  AIR = 0,
  EARTH = 1,
  STONE = 2,
  BRICK = 3,
  SAND = 4,
  METAL = 5,
  /** Crumbles away shortly after a lemming walks off it. */
  CRUMBLE = 6,
}

/** Materials that no skill can remove. */
export function isIndestructible(m: number): boolean {
  return m === Mat.STONE || m === Mat.METAL;
}

/** Phase bits: a voxel can exist in world A, world B, or both. */
export const PHASE_A = 1;
export const PHASE_B = 2;
export const PHASE_BOTH = 3;

export function phaseBit(phase: number): number {
  return phase === 0 ? PHASE_A : PHASE_B;
}

export class VoxelGrid {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly mat: Uint8Array;
  readonly phase: Uint8Array;
  /** Cells changed since the last `takeDirty()`; the renderer rebuilds only these chunks. */
  private dirty: number[] = [];

  constructor(sx: number, sy: number, sz: number, mat?: Uint8Array, phase?: Uint8Array) {
    this.sx = sx;
    this.sy = sy;
    this.sz = sz;
    const n = sx * sy * sz;
    this.mat = mat ? mat.slice() : new Uint8Array(n);
    this.phase = phase ? phase.slice() : new Uint8Array(n).fill(PHASE_BOTH);
  }

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz;
  }

  index(x: number, y: number, z: number): number {
    return x + this.sx * (z + this.sz * y);
  }

  get(x: number, y: number, z: number): number {
    return this.inBounds(x, y, z) ? this.mat[this.index(x, y, z)]! : Mat.AIR;
  }

  /** Solid for a lemming living in `phase` (0 = A, 1 = B). */
  solid(x: number, y: number, z: number, phase: number): boolean {
    if (!this.inBounds(x, y, z)) return false;
    const i = this.index(x, y, z);
    return this.mat[i]! !== Mat.AIR && (this.phase[i]! & phaseBit(phase)) !== 0;
  }

  solidAt(p: readonly number[], d: Dir, phase: number): boolean {
    const v = DIR_VEC[d]!;
    return this.solid(p[0]! + v[0], p[1]! + v[1], p[2]! + v[2], phase);
  }

  set(x: number, y: number, z: number, m: number, phaseMask = PHASE_BOTH): void {
    if (!this.inBounds(x, y, z)) return;
    const i = this.index(x, y, z);
    this.mat[i] = m;
    this.phase[i] = m === Mat.AIR ? PHASE_BOTH : phaseMask;
    this.dirty.push(i);
  }

  /**
   * Remove the voxel as seen from `phase`. A voxel shared by both phases keeps
   * existing in the other one, so digging in world A never deletes world B.
   */
  carve(x: number, y: number, z: number, phase: number): boolean {
    if (!this.inBounds(x, y, z)) return false;
    const i = this.index(x, y, z);
    const m = this.mat[i]!;
    const bit = phaseBit(phase);
    if (m === Mat.AIR || isIndestructible(m) || (this.phase[i]! & bit) === 0) return false;
    const rest = this.phase[i]! & ~bit;
    if (rest === 0) {
      this.mat[i] = Mat.AIR;
      this.phase[i] = PHASE_BOTH;
    } else {
      this.phase[i] = rest;
    }
    this.dirty.push(i);
    return true;
  }

  takeDirty(): number[] {
    const d = this.dirty;
    this.dirty = [];
    return d;
  }

  clone(): VoxelGrid {
    return new VoxelGrid(this.sx, this.sy, this.sz, this.mat, this.phase);
  }
}
