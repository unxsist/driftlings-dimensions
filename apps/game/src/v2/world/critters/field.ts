import { Vector3, type BufferAttribute, type Mesh, type Object3D } from "three/webgpu";
import type { WorldDef } from "../worldDefs";

/** Somewhere round which things should keep away (a rock, a trunk, a campfire): x, z, radius. */
export interface Clearing {
  x: number;
  z: number;
  r: number;
}

/** A brook, sampled evenly along its course (water surface heights), for paddlers and leapers. */
export class Brook {
  /** Points every `step` along the water (x, y, z), and the unit direction downstream there. */
  readonly pts: Vector3[] = [];
  readonly dirs: Vector3[] = [];
  readonly length: number;
  readonly step = 0.25;

  constructor(raw: [number, number, number][]) {
    const src = raw.map((p) => new Vector3(p[0], p[1], p[2]));
    let total = 0;
    for (let i = 1; i < src.length; i++) total += src[i]!.distanceTo(src[i - 1]!);
    this.length = total;
    let seg = 0, segStart = 0;
    for (let s = 0; s <= total; s += this.step) {
      while (seg < src.length - 2 && segStart + src[seg + 1]!.distanceTo(src[seg]!) < s) {
        segStart += src[seg + 1]!.distanceTo(src[seg]!);
        seg++;
      }
      const a = src[seg]!, b = src[seg + 1] ?? a;
      const L = Math.max(1e-6, b.distanceTo(a));
      const k = Math.min(1, (s - segStart) / L);
      this.pts.push(a.clone().lerp(b, k));
      this.dirs.push(b.clone().sub(a).setY(0).normalize());
    }
  }

  /** The water at distance s along (x, y, z into out), with the downstream direction (dir). */
  at(s: number, out: Vector3, dir?: Vector3): Vector3 {
    const f = Math.max(0, Math.min(this.pts.length - 1.001, s / this.step));
    const i = Math.floor(f), k = f - i;
    out.copy(this.pts[i]!).lerp(this.pts[i + 1] ?? this.pts[i]!, k);
    if (dir) dir.copy(this.dirs[i]!).lerp(this.dirs[i + 1] ?? this.dirs[i]!, k).normalize();
    return out;
  }

  /** How far (x, z) is from the water's centre line. */
  dist(x: number, z: number): number {
    let d = Infinity;
    for (const p of this.pts) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2);
    return Math.sqrt(d);
  }
}

/**
 * What the critters know of the island: the ground's height, where land is, how far the paths
 * and the brooks are, what to keep clear of, and where the Driftlings are this frame. Their
 * wanderings never leave open ground (on land, off the paths, out of the water, on the level).
 */
export class Field {
  readonly brooks: Brook[];
  /** Ground taken by rocks, trunks, props and clutter (cells of CELL): walkers keep off it. */
  private taken = new Set<number>();
  /** Places that want room (a campfire with friends round it): marked by `userData.keepClear`. */
  keep: Clearing[] = [];
  /** Where the Driftlings are this frame. */
  driftlings: Vector3[] = [];
  readonly island: { cx: number; cz: number; rx: number; rz: number };
  /** Roughly how high the island's land lies (for things in the sky). */
  readonly top: number;
  private seed: number;
  private pathGrid: WorldDef["pathMap"];
  private pathDistSlow: (x: number, z: number) => number;

  constructor(readonly def: WorldDef, pathDist: (x: number, z: number) => number) {
    this.island = def.island;
    this.brooks = (def.brooks ?? []).filter((b) => b.length > 1).map((b) => new Brook(b));
    this.pathGrid = def.pathMap;
    this.pathDistSlow = pathDist;
    this.seed = Math.round(def.island.cx * 97 + def.island.cz * 61) + 11;
    let top = -Infinity;
    const { cx, cz, rx, rz } = def.island;
    for (let i = 0; i < 64; i++) {
      const x = cx + (this.rnd() * 2 - 1) * rx, z = cz + (this.rnd() * 2 - 1) * rz;
      if (this.land(x, z)) top = Math.max(top, def.heightAt(x, z));
    }
    this.top = isFinite(top) ? top : def.heightAt(cx, cz);
  }

  /** The island's own random numbers (the same island always starts the same). */
  rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  h(x: number, z: number): number {
    return this.def.heightAt(x, z);
  }

  land(x: number, z: number): boolean {
    return this.def.onLand ? this.def.onLand(x, z) : Math.hypot((x - this.island.cx) / this.island.rx, (z - this.island.cz) / this.island.rz) < 0.85;
  }

  /** Distance to the nearest path (from the level's path map when it has one). */
  pathDist(x: number, z: number): number {
    const g = this.pathGrid;
    if (!g) return this.pathDistSlow(x, z);
    const i = Math.min(g.nx - 1, Math.max(0, Math.floor(x / g.cell))), j = Math.min(g.nz - 1, Math.max(0, Math.floor(z / g.cell)));
    return g.dist[j * g.nx + i]!;
  }

  brookDist(x: number, z: number): number {
    let d = Infinity;
    for (const b of this.brooks) d = Math.min(d, b.dist(x, z));
    return d;
  }

  /** Level ground here (no cliff edge or steep bank within `r`). */
  flat(x: number, z: number, r = 0.6, step = 0.35): boolean {
    const h = this.h(x, z);
    return Math.abs(this.h(x + r, z) - h) < step && Math.abs(this.h(x - r, z) - h) < step && Math.abs(this.h(x, z + r) - h) < step && Math.abs(this.h(x, z - r) - h) < step;
  }

  /** Open ground for a walker: on land, `clear` off the paths, out of the brooks, flat, and clear. */
  open(x: number, z: number, clear = 1.6): boolean {
    if (this.taken.has(cellOf(x, z)) || !this.land(x, z) || this.pathDist(x, z) < clear || this.brookDist(x, z) < 1.4 || !this.flat(x, z)) return false;
    for (const o of this.keep) if ((o.x - x) ** 2 + (o.z - z) ** 2 < o.r * o.r) return false;
    return true;
  }

  /** Mark round ground as taken (a rock, a trunk, a prop's footprint). */
  block(c: Clearing) {
    const r = Math.ceil(c.r / CELL);
    const i0 = Math.floor(c.x / CELL), j0 = Math.floor(c.z / CELL);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const x = (i0 + i + 0.5) * CELL, z = (j0 + j + 0.5) * CELL;
      if ((x - c.x) ** 2 + (z - c.z) ** 2 <= (c.r + CELL * 0.5) ** 2) this.taken.add(cellOf(x, z));
    }
  }

  /**
   * Mark the ground under merged scenery as taken (the homesteads' clutter and greenery, which
   * come already merged), with a cell's margin; returns its high points (barrel and crate tops,
   * a well's roof, a shrub's crown): perches for birds.
   */
  blockUnder(root: Object3D): { x: number; y: number; z: number }[] {
    root.updateMatrixWorld(true);
    const top = new Map<number, number>();
    const v = new Vector3();
    root.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const P = m.geometry.getAttribute("position") as BufferAttribute;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld);
        const k = cellOf(v.x, v.z);
        const h = v.y - this.h(v.x, v.z);
        if (h > 0.12 && h > (top.get(k) ?? -1)) top.set(k, h);
      }
    });
    const out: { x: number; y: number; z: number }[] = [];
    for (const [k, h] of top) {
      const i = Math.floor(k / 8192) - 4096, j = (k % 8192) - 4096;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) this.taken.add((i + a + 4096) * 8192 + (j + b + 4096));
      // A high point: a top above knee height that none of its neighbours tops.
      if (h < 0.45 || h > 2.2) continue;
      let peak = true;
      for (let a = -1; a <= 1 && peak; a++) for (let b = -1; b <= 1; b++) if ((a || b) && (top.get((i + a + 4096) * 8192 + (j + b + 4096)) ?? 0) > h) peak = false;
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      if (peak) out.push({ x, y: this.h(x, z) + h, z });
    }
    return out;
  }

  /** A random open spot within r of (x, z) (null if none turns up). */
  spot(x: number, z: number, r: number, clear = 1.6, tries = 24): { x: number; z: number } | null {
    for (let k = 0; k < tries; k++) {
      const a = this.rnd() * Math.PI * 2, d = Math.sqrt(this.rnd()) * r;
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (this.open(px, pz, clear)) return { x: px, z: pz };
    }
    return null;
  }

  /** A random open spot anywhere on the island. */
  anywhere(clear = 1.6, tries = 200): { x: number; z: number } | null {
    const { cx, cz, rx, rz } = this.island;
    for (let k = 0; k < tries; k++) {
      const x = cx + (this.rnd() * 2 - 1) * rx, z = cz + (this.rnd() * 2 - 1) * rz;
      if (this.open(x, z, clear)) return { x, z };
    }
    return null;
  }

  /** A random open spot the opening view shows (null if none turns up). */
  inView(seen: (x: number, y: number, z: number) => boolean, clear = 1.6, tries = 300): { x: number; z: number } | null {
    const { cx, cz, rx, rz } = this.island;
    for (let k = 0; k < tries; k++) {
      const x = cx + (this.rnd() * 2 - 1) * rx, z = cz + (this.rnd() * 2 - 1) * rz;
      if (this.open(x, z, clear) && seen(x, this.h(x, z), z)) return { x, z };
    }
    return null;
  }

  /**
   * The nearest Driftling to (x, y, z) on the ground plane (ignoring any a storey above or
   * below), or a place that wants room: its distance, and where it is.
   */
  threat(x: number, y: number, z: number, out: { d: number; x: number; z: number }) {
    out.d = Infinity;
    for (const p of this.driftlings) {
      if (Math.abs(p.y - y) > 2.2) continue;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < out.d) {
        out.d = d;
        out.x = p.x;
        out.z = p.z;
      }
    }
    out.d = Math.sqrt(out.d);
    for (const o of this.keep) {
      const d = Math.hypot(o.x - x, o.z - z) - o.r + 1.2;
      if (d < out.d) {
        out.d = Math.max(0, d);
        out.x = o.x;
        out.z = o.z;
      }
    }
    return out;
  }
}

/** The taken-ground grid's cell size, and a cell's key. */
const CELL = 0.5;
const cellOf = (x: number, z: number) => (Math.floor(x / CELL) + 4096) * 8192 + (Math.floor(z / CELL) + 4096);

/** Turn `from` toward `to` (radians) by at most `rate`. */
export function turn(from: number, to: number, rate: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + Math.max(-rate, Math.min(rate, d));
}

/** The shortest signed angle from a to b. */
export function angleTo(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
/** Ease toward a goal at a rate (per second), frame-rate independent. */
export const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
export const smooth = (x: number) => x * x * (3 - 2 * x);
