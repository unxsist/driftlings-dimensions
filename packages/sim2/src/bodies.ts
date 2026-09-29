import { Mat, icos, isin, isqrt, type DensityField } from "@lr/field";
import { DENSITY_MAX, DENSITY_PER_Q, GROUND_BLOCKED, GROUND_NONE, groundBetween, solid } from "./sample";
import type { QVec } from "./types";

/**
 * Deterministic physics bodies: boulders that roll downhill, logs that roll across their
 * length (and can be pushed), blocks that drop when undermined and settle into the
 * terrain, and seesaws that tip under the lemmings' weight.
 *
 * Everything is integer. Positions are kept at Q14 (Q10 × 16) so slow accelerations
 * accumulate; bodies join the terrain through the density field's overlay, so lemmings
 * walk on them, bump into them and can't dig through them with no special cases.
 */

export type BodyDef =
  | { kind: "boulder"; pos: QVec; r: number }
  /** `axis`: heading (0..4095) the log's length lies along; it rolls at right angles to it. */
  | { kind: "log"; pos: QVec; r: number; halfLen: number; axis: number }
  /** Axis-aligned block; `pos` is its centre. Settles into terrain of `mat` when it lands. */
  | { kind: "block"; pos: QVec; half: QVec; mat: number }
  /** `pos`: the pivot (top of the fulcrum). `maxTilt`: how far it tips, 0..1024. */
  | { kind: "seesaw"; pos: QVec; halfLen: number; axis: number; maxTilt: number; tilt?: number };

export const enum BodyKind {
  BOULDER = 0,
  LOG = 1,
  BLOCK = 2,
  SEESAW = 3,
}

export const enum BodyState {
  REST = 0,
  MOVING = 1,
  GONE = 2,
  /** Wedged in place and stamped into the terrain: inert, but still drawn where it lies. */
  SETTLED = 3,
}

/** Something happened to a body that the renderer/audio cares about. */
export interface BodyHit {
  body: number;
  pos: QVec;
  /** Rough impact speed in Q10 per tick. */
  strength: number;
  kind: "bounce" | "wall" | "land" | "settle" | "tip" | "gone" | "smash" | "swallow";
}

const S = 16; // Q10 → Q14
const GRAV = 3 * S;
const VMAX = 110 * S;
/** Acceleration down a slope for a rolling body: ≈ 5/7 g (solid sphere), per unit gradient. */
const ROLL_ACC = 34;
const PUSH_SPEED = 20 * S;
const CRUSH_SPEED = 10 * S;
/** A boulder this fast bursts through crumble instead of bouncing off it. */
const SMASH_SPEED = 14 * S;
const SEESAW_T = 110;
const SEESAW_W = 460;
const Q14 = 16384;

const ROLL_BITE = 1;
function drag(v: number): number {
  const d = Math.trunc(v / 128) + (v > 0 ? ROLL_BITE : v < 0 ? -ROLL_BITE : 0);
  return (v > 0 && d > v) || (v < 0 && d < v) ? 0 : v - d;
}

/** Any of the 8 cells around a Q10 point made of `mat` (surfaces straddle cells). */
function nearMat(f: DensityField, x: number, y: number, z: number, mat: number): boolean {
  for (let k = 0; k < 8; k++) if (f.mat((x + (k & 1 ? 128 : -128)) >> 8, (y + (k & 2 ? 128 : -128)) >> 8, (z + (k & 4 ? 128 : -128)) >> 8) === mat) return true;
  return false;
}

const FIELDS = ["kind", "state", "px", "py", "pz", "vx", "vy", "vz", "r", "len", "axis", "hx", "hy", "hz", "mat", "tilt", "omega", "maxTilt", "hitWall"] as const;

export class Bodies {
  readonly n: number;
  kind: Int32Array; state: Int32Array;
  px: Float64Array; py: Float64Array; pz: Float64Array;
  vx: Int32Array; vy: Int32Array; vz: Int32Array;
  r: Int32Array; len: Int32Array; axis: Int32Array;
  hx: Int32Array; hy: Int32Array; hz: Int32Array; mat: Int32Array;
  tilt: Int32Array; omega: Int32Array; maxTilt: Int32Array;
  /** 1 when the body bumped a wall last tick (a log that can't be pushed further). */
  hitWall: Int32Array;
  /** Body whose own shape the overlay ignores (a body querying the world around itself). */
  skip = -1;

  constructor(defs: BodyDef[]) {
    const n = (this.n = defs.length);
    this.kind = new Int32Array(n); this.state = new Int32Array(n);
    this.px = new Float64Array(n); this.py = new Float64Array(n); this.pz = new Float64Array(n);
    this.vx = new Int32Array(n); this.vy = new Int32Array(n); this.vz = new Int32Array(n);
    this.r = new Int32Array(n); this.len = new Int32Array(n); this.axis = new Int32Array(n);
    this.hx = new Int32Array(n); this.hy = new Int32Array(n); this.hz = new Int32Array(n); this.mat = new Int32Array(n);
    this.tilt = new Int32Array(n); this.omega = new Int32Array(n); this.maxTilt = new Int32Array(n);
    this.hitWall = new Int32Array(n);
    defs.forEach((d, i) => {
      this.px[i] = d.pos[0] * S; this.py[i] = d.pos[1] * S; this.pz[i] = d.pos[2] * S;
      switch (d.kind) {
        case "boulder": this.kind[i] = BodyKind.BOULDER; this.r[i] = d.r; break;
        case "log": this.kind[i] = BodyKind.LOG; this.r[i] = d.r; this.len[i] = d.halfLen; this.axis[i] = d.axis & 4095; break;
        case "block": this.kind[i] = BodyKind.BLOCK; this.hx[i] = d.half[0]; this.hy[i] = d.half[1]; this.hz[i] = d.half[2]; this.mat[i] = d.mat; break;
        case "seesaw": this.kind[i] = BodyKind.SEESAW; this.len[i] = d.halfLen; this.axis[i] = d.axis & 4095; this.maxTilt[i] = d.maxTilt; this.tilt[i] = d.tilt ?? 0; break;
      }
    });
  }

  clone(): Bodies {
    const c = new Bodies([]);
    (c as { n: number }).n = this.n;
    for (const k of FIELDS) (c as unknown as Record<string, ArrayLike<number>>)[k] = (this[k] as Int32Array | Float64Array).slice();
    return c;
  }

  mix(mix: (v: number) => void) {
    for (let i = 0; i < this.n; i++) {
      mix(this.state[i]!); mix(this.px[i]!); mix(this.py[i]!); mix(this.pz[i]!);
      mix(this.vx[i]!); mix(this.vy[i]!); mix(this.vz[i]!); mix(this.tilt[i]!); mix(this.omega[i]!);
    }
  }

  x(i: number) { return Math.floor(this.px[i]! / S); }
  y(i: number) { return Math.floor(this.py[i]! / S); }
  z(i: number) { return Math.floor(this.pz[i]! / S); }

  /** Half-extent that bounds body i (for quick rejects). */
  private bound(i: number): number {
    switch (this.kind[i]) {
      case BodyKind.BOULDER: return this.r[i]!;
      case BodyKind.LOG: return this.len[i]! + this.r[i]!;
      case BodyKind.BLOCK: return Math.max(this.hx[i]!, this.hy[i]!, this.hz[i]!) * 2;
      default: return this.len[i]! + SEESAW_W;
    }
  }

  /** Signed distance (Q10, negative inside) from a point to body i. */
  sd(i: number, x: number, y: number, z: number): number {
    const dx = x - this.x(i), dy = y - this.y(i), dz = z - this.z(i);
    switch (this.kind[i]) {
      case BodyKind.BOULDER: return isqrt(dx * dx + dy * dy + dz * dz) - this.r[i]!;
      case BodyKind.LOG: {
        const a = this.axis[i]!, L = this.len[i]!;
        let t = Math.trunc((dx * isin(a) + dz * icos(a)) / Q14);
        t = t < -L ? -L : t > L ? L : t;
        const cx = dx - Math.trunc((t * isin(a)) / Q14), cz = dz - Math.trunc((t * icos(a)) / Q14);
        return isqrt(cx * cx + dy * dy + cz * cz) - this.r[i]!;
      }
      case BodyKind.BLOCK:
        return Math.max(Math.abs(dx) - this.hx[i]!, Math.abs(dy) - this.hy[i]!, Math.abs(dz) - this.hz[i]!);
      default: {
        // Seesaw: a plank tilted about its pivot, plus the fulcrum post underneath.
        const a = this.axis[i]!, th = this.tilt[i]!;
        const u = Math.trunc((dx * isin(a) + dz * icos(a)) / Q14);
        const w = Math.trunc((dx * icos(a) - dz * isin(a)) / Q14);
        const uu = Math.trunc((u * icos(th) + dy * isin(th)) / Q14);
        const vv = Math.trunc((-u * isin(th) + dy * icos(th)) / Q14);
        const plank = Math.max(Math.abs(uu) - this.len[i]!, Math.abs(vv) - SEESAW_T, Math.abs(w) - SEESAW_W);
        const post = Math.max(Math.abs(u) - 160, Math.abs(dy + 520) - 400, Math.abs(w) - 300);
        return Math.min(plank, post);
      }
    }
  }

  /** The overlay the density field consults: the densest body at a point. */
  density = (x: number, y: number, z: number): number => {
    let best = -DENSITY_MAX;
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] === BodyState.GONE || this.state[i] === BodyState.SETTLED || i === this.skip) continue;
      const b = this.bound(i) + 300;
      const dx = x - this.x(i), dy = y - this.y(i), dz = z - this.z(i);
      if (dx > b || dx < -b || dy > b || dy < -b || dz > b || dz < -b) continue;
      const d = -this.sd(i, x, y, z) * DENSITY_PER_Q;
      if (d > best) best = d;
    }
    return best < -DENSITY_MAX ? -DENSITY_MAX : best > DENSITY_MAX ? DENSITY_MAX : best;
  };

  /** Ground height under (x, z) scanning from `top`, ignoring body i itself. */
  private ground(f: DensityField, i: number, x: number, top: number, z: number, depth: number): number {
    this.skip = i;
    const g = groundBetween(f, x, top, top - depth, z);
    this.skip = -1;
    return g;
  }

  private solidAround(f: DensityField, i: number, x: number, y: number, z: number): boolean {
    this.skip = i;
    const s = solid(f, x, y, z);
    this.skip = -1;
    return s;
  }

  /** Advance every body one tick. `lem` gives lemming feet positions for seesaw weight. */
  step(f: DensityField, lemFeet: (visit: (x: number, y: number, z: number, carry: (dy: number) => void) => void) => void): BodyHit[] {
    const hits: BodyHit[] = [];
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] === BodyState.GONE || this.state[i] === BodyState.SETTLED) continue;
      switch (this.kind[i]) {
        case BodyKind.BOULDER: this.roll(f, i, hits, false); break;
        case BodyKind.LOG: this.roll(f, i, hits, true); break;
        case BodyKind.BLOCK: this.drop(f, i, hits); break;
        case BodyKind.SEESAW: this.seesaw(i, hits, lemFeet); break;
      }
    }
    return hits;
  }

  /** Boulders and logs: roll down slopes, bounce off walls, fall off edges. */
  private roll(f: DensityField, i: number, hits: BodyHit[], isLog: boolean) {
    const r = this.r[i]!;
    const x = this.x(i), y = this.y(i), z = this.z(i);
    // A log rests on the highest ground under its length; roll direction is across it.
    const ax = isLog ? isin(this.axis[i]!) : 0, az = isLog ? icos(this.axis[i]!) : 0;
    const rdx = isLog ? icos(this.axis[i]!) : 0, rdz = isLog ? -isin(this.axis[i]!) : 0;
    const groundAt = (gx: number, gz: number) => {
      let g = this.ground(f, i, gx, y + (r >> 1), gz, r + 900);
      if (isLog) {
        const k = Math.trunc((this.len[i]! * 3) / 4);
        for (const s of [-k, k]) {
          const h = this.ground(f, i, gx + Math.trunc((ax * s) / Q14), y + (r >> 1), gz + Math.trunc((az * s) / Q14), r + 900);
          if (h !== GROUND_NONE && h !== GROUND_BLOCKED && (g === GROUND_NONE || g === GROUND_BLOCKED || h > g)) g = h;
        }
      }
      return g;
    };
    const g = groundAt(x, z);
    const onGround = g !== GROUND_NONE && g !== GROUND_BLOCKED && y - r - g <= 24 && this.vy[i]! <= 0;
    if (!onGround) {
      this.vy[i] = Math.max(-VMAX, this.vy[i]! - GRAV);
      this.state[i] = BodyState.MOVING;
    } else {
      if (this.vy[i]! < -12 * S) {
        hits.push({ body: i, pos: [x, g, z], strength: -this.vy[i]! >> 4, kind: "bounce" });
        this.vy[i] = Math.trunc((-this.vy[i]! * 3) / 10);
      } else this.vy[i] = 0;
      this.py[i] = (g + r) * S;
      // Downhill: the ground gradient under the body.
      const sp = isLog ? Math.max(160, r >> 1) : Math.max(160, r);
      const h = (dx: number, dz: number) => {
        const v = groundAt(x + dx, z + dz);
        return v === GROUND_NONE || v === GROUND_BLOCKED ? g - (v === GROUND_NONE ? sp : -sp) : v;
      };
      let accX = 0, accZ = 0;
      if (isLog) {
        const up = h(Math.trunc((rdx * sp) / Q14), Math.trunc((rdz * sp) / Q14)), dn = h(-Math.trunc((rdx * sp) / Q14), -Math.trunc((rdz * sp) / Q14));
        const a = Math.trunc((-(up - dn) * ROLL_ACC) / (2 * sp));
        accX = Math.trunc((a * rdx) / Q14);
        accZ = Math.trunc((a * rdz) / Q14);
      } else {
        accX = Math.trunc((-(h(sp, 0) - h(-sp, 0)) * ROLL_ACC) / (2 * sp));
        accZ = Math.trunc((-(h(0, sp) - h(0, -sp)) * ROLL_ACC) / (2 * sp));
      }
      // Rolling resistance: a little drag plus a constant bite so slow bodies settle.
      this.vx[i] = drag(this.vx[i]!) + accX;
      this.vz[i] = drag(this.vz[i]!) + accZ;
      if (isLog) {
        // Logs only roll across their length.
        const along = Math.trunc((this.vx[i]! * rdx + this.vz[i]! * rdz) / Q14);
        this.vx[i] = Math.trunc((along * rdx) / Q14);
        this.vz[i] = Math.trunc((along * rdz) / Q14);
      }
      const still = Math.abs(this.vx[i]!) + Math.abs(this.vz[i]!) < 8 && Math.abs(accX) + Math.abs(accZ) < 4;
      if (still) {
        this.vx[i] = 0;
        this.vz[i] = 0;
      }
      this.state[i] = still ? BodyState.REST : BodyState.MOVING;
      // A log lying snug in a dip (ground on both sides up to its top) wedges and becomes
      // part of the path, so lemmings walk across flush instead of into the gaps.
      if (still && isLog) {
        const k = r + 200, top = y + r - 160;
        const side = (sgn: number) => this.ground(f, i, x + Math.trunc((sgn * k * rdx) / Q14), y + r + 400, z + Math.trunc((sgn * k * rdz) / Q14), 900);
        const a = side(1), b = side(-1);
        if (a !== GROUND_NONE && b !== GROUND_NONE && (a === GROUND_BLOCKED || a >= top) && (b === GROUND_BLOCKED || b >= top)) {
          this.state[i] = BodyState.SETTLED;
          hits.push({ body: i, pos: [x, y, z], strength: 0, kind: "settle" });
          return;
        }
      }
    }
    this.hitWall[i] = 0;
    const vx = this.vx[i]!, vz = this.vz[i]!;
    if (vx || vz) {
      const len = isqrt(vx * vx + vz * vz);
      const reach = r + 40;
      const probes: [number, number][] = [[0, 0]];
      if (isLog) {
        const k = this.len[i]! - 60;
        probes.push([Math.trunc((ax * k) / Q14), Math.trunc((az * k) / Q14)], [-Math.trunc((ax * k) / Q14), -Math.trunc((az * k) / Q14)]);
      }
      let wall = false, crumble = false, cx = 0, cy = 0, cz = 0;
      for (const [ox, oz] of probes) {
        const qx = x + ox + Math.trunc((vx * reach) / len), qz = z + oz + Math.trunc((vz * reach) / len);
        for (const qy of [y + (r >> 2), y + (r >> 1) + (r >> 2)]) {
          if (!this.solidAround(f, i, qx, qy, qz)) continue;
          wall = true;
          if (nearMat(f, qx, qy, qz, Mat.CRUMBLE)) {
            crumble = true;
            cx = qx; cy = qy; cz = qz;
          }
        }
      }
      if (wall && crumble && !isLog && len >= SMASH_SPEED) {
        // Burst through: the sim carves the wall; the boulder barrels on, a little slower.
        // Carve a boulder-sized hole just ahead, centred on its path, so it rolls on through.
        const ahead = r - (r >> 3);
        hits.push({ body: i, pos: [x + Math.trunc((vx * ahead) / len), y + (r >> 1), z + Math.trunc((vz * ahead) / len)], strength: len >> 4, kind: "smash" });
        void cx; void cy; void cz;
        this.vx[i] = Math.trunc((vx * 7) / 8);
        this.vz[i] = Math.trunc((vz * 7) / 8);
      } else if (wall) {
        if (len > 6 * S) hits.push({ body: i, pos: [x, y, z], strength: len >> 4, kind: "wall" });
        this.vx[i] = -Math.trunc((vx * 2) / 5);
        this.vz[i] = -Math.trunc((vz * 2) / 5);
        this.hitWall[i] = 1;
      } else {
        this.px[i] = this.px[i]! + vx;
        this.pz[i] = this.pz[i]! + vz;
      }
    }
    if (!onGround) this.py[i] = this.py[i]! + this.vy[i]!;
    if (this.y(i) < -2048) {
      this.state[i] = BodyState.GONE;
      hits.push({ body: i, pos: [x, y, z], strength: 0, kind: "gone" });
    }
  }

  /** Blocks: stay put while anything holds them up, drop when undermined, settle into terrain. */
  private drop(f: DensityField, i: number, hits: BodyHit[]) {
    const x = this.x(i), y = this.y(i), z = this.z(i);
    const hx = this.hx[i]! - 64, hz = this.hz[i]! - 64, bottom = y - this.hy[i]!;
    const feet: [number, number][] = [[0, 0], [hx, hz], [-hx, hz], [hx, -hz], [-hx, -hz]];
    const support = () => {
      let best = GROUND_NONE;
      for (const [ox, oz] of feet) {
        const g = this.ground(f, i, x + ox, bottom + 32, z + oz, Math.max(64, -(this.vy[i]! >> 4) + 64));
        if (g === GROUND_BLOCKED) return bottom;
        if (g !== GROUND_NONE && (best === GROUND_NONE || g > best)) best = g;
      }
      return best;
    };
    const g = support();
    if (g !== GROUND_NONE && this.vy[i] === 0) {
      this.state[i] = BodyState.REST;
      return;
    }
    if (g !== GROUND_NONE) {
      // Landed: become terrain.
      this.py[i] = (g + this.hy[i]!) * S;
      this.state[i] = BodyState.GONE;
      hits.push({ body: i, pos: [x, g, z], strength: -this.vy[i]! >> 4, kind: "settle" });
      return;
    }
    this.state[i] = BodyState.MOVING;
    this.vy[i] = Math.max(-VMAX, this.vy[i]! - GRAV);
    this.py[i] = this.py[i]! + this.vy[i]!;
    if (this.y(i) < -2048) {
      this.state[i] = BodyState.GONE;
      hits.push({ body: i, pos: [x, y, z], strength: 0, kind: "gone" });
    }
  }

  /** Seesaws: the lemmings standing on each side tip it; lemmings on it ride along. */
  private seesaw(i: number, hits: BodyHit[], lemFeet: (visit: (x: number, y: number, z: number, carry: (dy: number) => void) => void) => void) {
    const a = this.axis[i]!, L = this.len[i]!;
    const bx = this.x(i), by = this.y(i), bz = this.z(i);
    const th0 = this.tilt[i]!;
    const riders: { u: number; carry: (dy: number) => void }[] = [];
    let torque = 0;
    lemFeet((x, y, z, carry) => {
      const dx = x - bx, dz = z - bz;
      const u = Math.trunc((dx * isin(a) + dz * icos(a)) / Q14);
      const w = Math.trunc((dx * icos(a) - dz * isin(a)) / Q14);
      if (u < -L || u > L || w < -SEESAW_W || w > SEESAW_W) return;
      const surf = by + Math.trunc((u * isin(th0)) / Q14) + SEESAW_T;
      if (y < surf - 160 || y > surf + 260) return;
      torque -= u;
      riders.push({ u, carry });
    });
    // Weight turns it; friction in the pivot stops it drifting on its own.
    this.omega[i] = this.omega[i]! + Math.trunc(torque / 96) - Math.trunc(this.omega[i]! / 6);
    let th = th0 + Math.trunc(this.omega[i]! / 16);
    const m = this.maxTilt[i]!;
    if (th > m || th < -m) {
      th = th > m ? m : -m;
      if (Math.abs(this.omega[i]!) > 64) hits.push({ body: i, pos: [bx + Math.trunc((th > 0 ? -L : L) * isin(a) / Q14), by, bz + Math.trunc((th > 0 ? -L : L) * icos(a) / Q14)], strength: Math.abs(this.omega[i]!) >> 4, kind: "tip" });
      this.omega[i] = 0;
    }
    this.state[i] = th === th0 ? BodyState.REST : BodyState.MOVING;
    if (th !== th0) {
      for (const rd of riders) rd.carry(Math.trunc((rd.u * (isin(th) - isin(th0))) / Q14));
      this.tilt[i] = th;
    }
  }

  /** Is (x, y, z) inside or touching a moving body fast enough to hurt? */
  crushes(x: number, y: number, z: number): number {
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] !== BodyState.MOVING) continue;
      const k = this.kind[i];
      if (k === BodyKind.SEESAW) continue;
      const sp = Math.abs(this.vx[i]!) + Math.abs(this.vy[i]!) + Math.abs(this.vz[i]!);
      // A log nudged along at walking pace is harmless; only a real roll or fall hurts.
      if (sp < (k === BodyKind.LOG ? 2 * PUSH_SPEED : CRUSH_SPEED)) continue;
      // Blocks only crush what's under them while falling.
      if (k === BodyKind.BLOCK && this.vy[i]! >= 0) continue;
      if (this.sd(i, x, y + 300, z) < 140 || this.sd(i, x, y + 700, z) < 120) return i;
    }
    return -1;
  }

  /**
   * A walking lemming at (x, y, z) heading `h` leans on a log in front of it: roll the log
   * away at walking pace. Returns true when it's pushing (the lemming keeps walking).
   */
  push(x: number, y: number, z: number, h: number, speed: number): boolean {
    for (let i = 0; i < this.n; i++) {
      if (this.kind[i] !== BodyKind.LOG || this.state[i]! >= BodyState.GONE || this.hitWall[i]) continue;
      if (this.sd(i, x, y + 300, z) > 60) continue;
      // Only a log lying at the lemming's own level: once it's dropped into a dip, they walk over it.
      if (this.y(i) - this.r[i]! < y - 200) continue;
      const rdx = icos(this.axis[i]!), rdz = -isin(this.axis[i]!);
      const dot = Math.trunc((isin(h) * rdx + icos(h) * rdz) / Q14);
      if (dot > -9000 && dot < 9000) continue; // pushing along its length does nothing
      const sgn = dot > 0 ? 1 : -1;
      const v = Math.max(PUSH_SPEED, speed * S);
      this.vx[i] = Math.trunc((sgn * v * rdx) / Q14);
      this.vz[i] = Math.trunc((sgn * v * rdz) / Q14);
      this.state[i] = BodyState.MOVING;
      return true;
    }
    return false;
  }

  /** An explosion shoves nearby boulders and logs, and knocks blocks loose. */
  blast(x: number, y: number, z: number, radius: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.state[i]! >= BodyState.GONE || this.kind[i] === BodyKind.SEESAW || this.kind[i] === BodyKind.BLOCK) continue;
      const dx = this.x(i) - x, dy = this.y(i) - y, dz = this.z(i) - z;
      const d = isqrt(dx * dx + dy * dy + dz * dz);
      // Measured to the body's surface across its thickness (a log's length doesn't count).
      const reach = radius + this.r[i]!;
      if (d > reach) continue;
      const push = Math.trunc(((reach - d) * 2) / 3);
      const n = Math.max(1, d);
      this.vx[i] = this.vx[i]! + Math.trunc((dx * push) / n);
      this.vz[i] = this.vz[i]! + Math.trunc((dz * push) / n);
      this.vy[i] = this.vy[i]! + Math.trunc(push / 2);
      this.state[i] = BodyState.MOVING;
    }
  }
}
