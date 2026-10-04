import { Vector3, type Color } from "three/webgpu";
import { ease, smooth, turn, type Brook, type Field } from "./field";
import type { Herd } from "./herd";
import type { Life } from "./ground";

const threat = { d: Infinity, x: 0, z: 0 };
const TAU = Math.PI * 2;
const tmp = new Vector3(), dir = new Vector3(), side = new Vector3();
/** Where along a brook water life keeps to (clear of the spring and the waterfall's lip). */
const HEAD = 0.8, LIP = 2.4;

/** A splash on the water (droplets and a ring), from the critters' puffs. */
export type Splash = (x: number, y: number, z: number, n?: number) => void;

// ─── Ducks ───────────────────────────────────────────────────────────────────

/**
 * A mother duck paddling up and down a brook with her ducklings in a row behind her, following
 * the very line she swam. She turns at the ends in a wide loop, bobs, now and then tips up tail-
 * first to dabble, and paddles off faster when a Driftling comes to the bank.
 */
export class DuckFamily implements Life {
  private s: number;
  private v = 0;
  private dirn = 1;
  private lat = 0;
  private latGoal = 0.3;
  private x = 0;
  private z = 0;
  private y = 0;
  private yaw = 0;
  private dabble = -1;
  private next: number;
  private trail: Float32Array;
  private head = 0;
  private filled = 0;
  private lastX = NaN;
  private lastZ = NaN;
  private kids: { yaw: number; dab: number; seed: number }[] = [];

  constructor(private mum: Herd, private mumAt: number, private ducklings: Herd | null, private kidAt: number, kids: number, private f: Field, private brook: Brook) {
    this.s = HEAD + f.rnd() * Math.max(0.1, brook.length - HEAD - LIP);
    this.next = 6 + f.rnd() * 10;
    this.trail = new Float32Array(512 * 3);
    for (let k = 0; k < kids; k++) this.kids.push({ yaw: 0, dab: -1, seed: f.rnd() * 100 });
    this.update(0, 0);
  }

  update(t: number, dt: number) {
    const b = this.brook, f = this.f;
    f.threat(this.x, this.y, this.z, threat);
    const startled = threat.d < 1.5;
    // Paddle along; at either end ease to a stop and come about.
    const lo = HEAD, hi = Math.max(lo + 0.5, b.length - LIP);
    if (this.s > hi && this.dirn > 0) this.dirn = -1;
    if (this.s < lo && this.dirn < 0) this.dirn = 1;
    if (startled && this.dabble < 0) {
      // Away from the Driftling along the brook.
      b.at(this.s, tmp, dir);
      const away = (this.x - threat.x) * dir.x + (this.z - threat.z) * dir.z;
      this.dirn = away >= 0 ? 1 : -1;
      if ((this.dirn > 0 && this.s > hi - 0.3) || (this.dirn < 0 && this.s < lo + 0.3)) this.dirn = -this.dirn;
    }
    this.next -= dt;
    if (this.next <= 0 && this.dabble < 0 && !startled) {
      this.dabble = 0;
      this.next = 9 + f.rnd() * 14;
    }
    if (this.dabble >= 0) {
      this.dabble += dt / 2.6;
      if (this.dabble >= 1) this.dabble = -1;
    }
    const want = this.dabble >= 0 ? 0 : this.dirn * (startled ? 0.5 : 0.17);
    this.v = ease(this.v, want, startled ? 3 : 0.9, dt);
    this.s += this.v * dt;
    if (f.rnd() < dt * 0.15) this.latGoal = (f.rnd() - 0.5) * 0.8;
    this.lat = ease(this.lat, this.latGoal * (Math.abs(this.v) > 0.05 ? 1 : 0.6), 0.6, dt);
    b.at(this.s, tmp, dir);
    side.set(-dir.z, 0, dir.x);
    const nx = tmp.x + side.x * this.lat, nz = tmp.z + side.z * this.lat;
    if (dt > 0 && (nx !== this.x || nz !== this.z)) {
      const mv = Math.hypot(nx - this.x, nz - this.z);
      if (mv > 1e-5) this.yaw = turn(this.yaw, Math.atan2(nx - this.x, nz - this.z), 2.5 * dt);
    } else if (dt === 0) this.yaw = Math.atan2(dir.x * this.dirn, dir.z * this.dirn);
    this.x = nx;
    this.z = nz;
    this.y = tmp.y;
    // Her wake, for the ducklings to follow.
    if (!(Math.hypot(this.x - this.lastX, this.z - this.lastZ) < 0.03)) {
      this.head = (this.head + 1) % 512;
      this.trail.set([this.x, this.y, this.z], this.head * 3);
      this.filled = Math.min(512, this.filled + 1);
      this.lastX = this.x;
      this.lastZ = this.z;
    }
    const dab = this.dabble >= 0 ? Math.sin(Math.min(1, this.dabble * 1.4) * Math.PI) : 0;
    const bob = Math.sin(t * 2.1) * 0.006;
    this.mum.place(this.mumAt, this.x, this.y + 0.03 + bob - dab * 0.05, this.z, 1, this.yaw, 1.75 * smooth(dab), Math.sin(t * 1.3) * 0.04);
    this.mum.pose(this.mumAt, Math.sin(t * 0.9) * 0.1 * (1 - dab), Math.sin(t * 0.5) * 0.3 * (1 - dab), startled ? Math.sin(t * 22) * 0.5 : 0, 0,
      Math.sin(t * (dab > 0 ? 14 : 3)) * (0.15 + dab * 0.3), 0.2 * dab, 1.5, 0);
    // Ducklings: each a little further back along her wake, wobbling as they go.
    if (!this.ducklings) return;
    this.kids.forEach((k, i) => {
      const back = 0.42 + i * 0.27;
      const steps = Math.min(this.filled - 1, Math.round(back / 0.03));
      const j = (this.head - Math.max(0, steps) + 512) % 512, j2 = (j - 1 + 512) % 512;
      let x = this.trail[j * 3]!, y = this.trail[j * 3 + 1]!, z = this.trail[j * 3 + 2]!;
      if (this.filled < 2) {
        x = this.x - Math.sin(this.yaw) * back;
        z = this.z - Math.cos(this.yaw) * back;
        y = this.y;
      }
      const px = this.trail[j2 * 3]!, pz = this.trail[j2 * 3 + 2]!;
      if (this.filled > 2 && Math.hypot(x - px, z - pz) > 1e-4) k.yaw = turn(k.yaw, Math.atan2(x - px, z - pz), 4 * Math.max(dt, 0.016));
      const wob = Math.sin(t * 3 + k.seed) * 0.03;
      if (k.dab < 0 && dab > 0.5 && f.rnd() < dt * 0.6) k.dab = 0;
      if (k.dab >= 0) k.dab = k.dab + dt / 1.6 >= 1 ? -1 : k.dab + dt / 1.6;
      const kd = k.dab >= 0 ? Math.sin(k.dab * Math.PI) : 0;
      this.ducklings!.place(this.kidAt + i, x + Math.cos(k.yaw) * wob, y + 0.03 + Math.sin(t * 2.7 + k.seed) * 0.005, z - Math.sin(k.yaw) * wob, 1, k.yaw, 1.6 * smooth(kd), 0);
      this.ducklings!.pose(this.kidAt + i, Math.sin(t * 1.7 + k.seed) * 0.15, Math.sin(t * 0.9 + k.seed) * 0.4, startled ? Math.sin(t * 25 + i) * 0.6 : Math.max(0, Math.sin(t * 0.7 + k.seed)) * 0.2, 0,
        Math.sin(t * 6 + k.seed) * 0.2, 0, 0, 0);
    });
  }
}

// ─── Fish ────────────────────────────────────────────────────────────────────

/** Koi gliding under a brook's surface, now and then leaping clear in a bright arc with a splash. */
export class Leapers implements Life {
  private fish: { s: number; dirn: number; lat: number; leap: number; wait: number; fx: number; fz: number; tx: number; tz: number; y0: number; y1: number; yaw: number; seed: number }[] = [];

  constructor(private herd: Herd, private at: number, n: number, private f: Field, private brook: Brook, private splash: Splash) {
    for (let k = 0; k < n; k++) {
      this.fish.push({ s: HEAD + f.rnd() * Math.max(0.1, brook.length - HEAD - LIP), dirn: f.rnd() < 0.5 ? 1 : -1, lat: (f.rnd() - 0.5) * 0.6, leap: -1, wait: 8 + f.rnd() * 14,
        fx: 0, fz: 0, tx: 0, tz: 0, y0: 0, y1: 0, yaw: 0, seed: f.rnd() * 100 });
    }
  }

  update(t: number, dt: number) {
    const b = this.brook, lo = HEAD, hi = Math.max(lo + 0.5, b.length - LIP);
    this.fish.forEach((o, i) => {
      if (o.leap < 0) {
        o.s += o.dirn * 0.12 * dt;
        if (o.s > hi) o.dirn = -1;
        if (o.s < lo) o.dirn = 1;
        b.at(o.s, tmp, dir);
        side.set(-dir.z, 0, dir.x);
        const lat = o.lat + Math.sin(t * 0.7 + o.seed) * 0.15;
        o.yaw = Math.atan2(dir.x * o.dirn, dir.z * o.dirn);
        this.herd.place(this.at + i, tmp.x + side.x * lat, tmp.y - 0.13, tmp.z + side.z * lat, 1, o.yaw, 0, 0);
        this.herd.pose(this.at + i, 0, 0, 0, 0, Math.sin(t * 5 + o.seed) * 0.35, 0, 0, 0);
        o.wait -= dt;
        if (o.wait <= 0) {
          // Leap: from here, forward along the brook, clear of the water.
          const s1 = Math.max(lo, Math.min(hi, o.s + o.dirn * 0.95));
          o.fx = tmp.x + side.x * lat;
          o.fz = tmp.z + side.z * lat;
          o.y0 = tmp.y;
          b.at(s1, tmp);
          o.tx = tmp.x + side.x * lat;
          o.tz = tmp.z + side.z * lat;
          o.y1 = tmp.y;
          o.s = s1;
          o.leap = 0;
          o.wait = 18 + this.f.rnd() * 22;
          this.splash(o.fx, o.y0, o.fz, 7);
        }
        return;
      }
      o.leap += dt / 0.8;
      const u = Math.min(1, o.leap);
      const x = o.fx + (o.tx - o.fx) * u, z = o.fz + (o.tz - o.fz) * u;
      const y = o.y0 + (o.y1 - o.y0) * u - 0.13 + Math.sin(Math.PI * u) * 0.62;
      // Nose follows the arc: up out of the water, down back into it.
      const pitch = -Math.cos(Math.PI * u) * 1.1;
      this.herd.place(this.at + i, x, y, z, 1, Math.atan2(o.tx - o.fx, o.tz - o.fz), pitch, Math.sin(u * TAU) * 0.2);
      this.herd.pose(this.at + i, 0, 0, 0, 0, Math.sin(t * 22 + o.seed) * 0.6, 0, 0, 0);
      if (o.leap >= 1) {
        o.leap = -1;
        this.splash(o.tx, o.y1, o.tz, 9);
      }
    });
  }
}

// ─── Lily pads and their frogs ───────────────────────────────────────────────

/**
 * Lily pads floating at a brook's edges (some with a pink bloom), and frogs sitting on them:
 * croaking (throats puffing), hopping pad to pad, and plopping into the water when a Driftling
 * comes to the bank, to pop up again on a pad a little later.
 */
export class LilyPond implements Life {
  readonly pads: { x: number; y: number; z: number; yaw: number; dip: number; seed: number; bloom: boolean }[] = [];
  private frogs: { pad: number; x: number; y: number; z: number; yaw: number; jump: number; fx: number; fy: number; fz: number; tx: number; ty: number; tz: number; to: number; under: number; croak: number; wait: number; s: number; seed: number }[] = [];

  constructor(private padHerd: Herd, private padAt: number, padCount: number, private frogHerd: Herd | null, private frogAt: number, frogCount: number, private f: Field, brook: Brook, colours: Color[], private splash: Splash) {
    const lo = HEAD + 0.4, hi = Math.max(lo + 0.5, brook.length - LIP - 0.4);
    for (let k = 0; k < padCount; k++) {
      const s = lo + ((k + 0.5) / padCount) * (hi - lo) + (f.rnd() - 0.5) * 0.6;
      brook.at(s, tmp, dir);
      const sgn = k % 2 === 0 ? 1 : -1;
      const lat = sgn * (0.42 + f.rnd() * 0.25);
      this.pads.push({ x: tmp.x - dir.z * lat, y: tmp.y + 0.008, z: tmp.z + dir.x * lat, yaw: f.rnd() * TAU, dip: 0, seed: f.rnd() * 100, bloom: f.rnd() < 0.45 });
    }
    for (let k = 0; k < frogCount && k < padCount; k++) {
      const pad = Math.floor((k + 0.5) * (padCount / frogCount));
      const p = this.pads[pad]!;
      this.frogs.push({ pad, x: p.x, y: p.y, z: p.z, yaw: f.rnd() * TAU, jump: -1, fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0, to: pad, under: 0, croak: 0, wait: 6 + f.rnd() * 10, s: 0.95 + f.rnd() * 0.2, seed: f.rnd() * 100 });
      frogHerd?.tint(frogAt + k, colours[k % colours.length]!);
    }
    this.update(0, 0);
  }

  private freePad(near: { x: number; z: number }, maxD: number, except: number): number {
    let best = -1, bd = Infinity;
    this.pads.forEach((p, i) => {
      if (i === except || this.frogs.some((fr) => fr.pad === i || fr.to === i)) return;
      const d = Math.hypot(p.x - near.x, p.z - near.z);
      if (d < maxD && d + this.f.rnd() * 0.8 < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  /** A frog jumps from where it sits to (tx, ty, tz): onto pad `to`, or (-1) into the water. */
  private jump(fr: LilyPond["frogs"][number], tx: number, ty: number, tz: number, to: number) {
    fr.fx = fr.x;
    fr.fy = fr.y;
    fr.fz = fr.z;
    fr.tx = tx;
    fr.ty = ty;
    fr.tz = tz;
    fr.to = to;
    fr.jump = 0;
    fr.yaw = Math.atan2(tx - fr.x, tz - fr.z);
  }

  update(t: number, dt: number) {
    const f = this.f;
    this.pads.forEach((p, i) => {
      p.dip = Math.max(0, p.dip - dt * 0.8);
      this.padHerd.place(this.padAt + i, p.x, p.y + Math.sin(t * 1.3 + p.seed) * 0.004 - p.dip * 0.025, p.z, 1, p.yaw + Math.sin(t * 0.2 + p.seed) * 0.08, 0, 0);
      // A bloom on some; the others keep theirs tucked under the pad.
      this.padHerd.pose(this.padAt + i, p.bloom ? 0 : Math.PI, 0, 0, 0);
    });
    if (!this.frogHerd) return;
    this.frogs.forEach((fr, i) => {
      const at = this.frogAt + i;
      if (fr.under > 0) {
        // Under the water, waiting to come up on a pad.
        fr.under -= dt;
        this.frogHerd!.hide(at);
        if (fr.under <= 0) {
          const pad = this.freePad(fr, 6, -1);
          if (pad < 0) {
            fr.under = 1;
            return;
          }
          const p = this.pads[pad]!;
          fr.pad = fr.to = pad;
          fr.jump = 0;
          fr.fx = p.x + Math.sin(fr.yaw) * 0.25;
          fr.fz = p.z + Math.cos(fr.yaw) * 0.25;
          fr.fy = p.y - 0.15;
          fr.tx = p.x;
          fr.ty = p.y;
          fr.tz = p.z;
          this.splash(fr.fx, p.y, fr.fz, 5);
        }
        return;
      }
      if (fr.jump >= 0) {
        fr.jump += dt / 0.55;
        const u = Math.min(1, fr.jump);
        fr.x = fr.fx + (fr.tx - fr.fx) * u;
        fr.z = fr.fz + (fr.tz - fr.fz) * u;
        fr.y = fr.fy + (fr.ty - fr.fy) * u + Math.sin(Math.PI * u) * 0.25;
        this.frogHerd!.place(at, fr.x, fr.y, fr.z, fr.s, fr.yaw, -0.6 * Math.cos(Math.PI * u), 0);
        this.frogHerd!.pose(at, 0, 0, 0, 1.2 * Math.sin(Math.PI * u), 0, 0, 0, 0.15 * Math.sin(Math.PI * u));
        if (fr.jump >= 1) {
          fr.jump = -1;
          if (fr.to < 0) {
            // Into the water.
            this.splash(fr.x, fr.ty, fr.z, 8);
            fr.under = 3 + f.rnd() * 4;
            fr.pad = -1;
          } else {
            fr.pad = fr.to;
            this.pads[fr.pad]!.dip = 1;
          }
        }
        return;
      }
      const p = this.pads[fr.pad]!;
      fr.x = p.x;
      fr.z = p.z;
      fr.y = p.y + Math.sin(t * 1.3 + p.seed) * 0.004 - p.dip * 0.025;
      f.threat(fr.x, fr.y, fr.z, threat);
      fr.wait -= dt;
      if (threat.d < 1.6) {
        // Plop: a hop away from the bank into open water.
        const ax = fr.x - threat.x, az = fr.z - threat.z, ad = Math.hypot(ax, az) || 1;
        this.jump(fr, fr.x + (ax / ad) * 0.45, fr.y - 0.2, fr.z + (az / ad) * 0.45, -1);
        return;
      }
      if (fr.wait <= 0) {
        fr.wait = 12 + f.rnd() * 16;
        if (f.rnd() < 0.5) {
          const to = this.freePad(fr, 1.8, fr.pad);
          if (to >= 0) {
            const q = this.pads[to]!;
            this.jump(fr, q.x, q.y, q.z, to);
            return;
          }
        }
        fr.croak = 1.6;
        fr.yaw += (f.rnd() - 0.5) * 1.2;
      }
      fr.croak = Math.max(0, fr.croak - dt);
      const puff = fr.croak > 0 ? Math.max(0, Math.sin(fr.croak * 12)) : 0;
      this.frogHerd!.place(at, fr.x, fr.y, fr.z, fr.s, fr.yaw, 0, 0);
      this.frogHerd!.pose(at, 0, 0, 0, 0, 0, 0, 0, -0.12 * puff + 0.01 * Math.sin(t * 2 + fr.seed));
    });
  }
}

// ─── Dragonflies ─────────────────────────────────────────────────────────────

/** Dragonflies over the water: hovering still on a blur of wings, then darting off somewhere new. */
export class Darters implements Life {
  private flies: { x: number; y: number; z: number; fx: number; fy: number; fz: number; tx: number; ty: number; tz: number; dart: number; wait: number; yaw: number; s: number; seed: number }[] = [];

  constructor(private herd: Herd, private at: number, n: number, private f: Field, private brook: Brook, colours: Color[]) {
    for (let k = 0; k < n; k++) {
      const p = this.pick();
      this.flies.push({ x: p.x, y: p.y, z: p.z, fx: p.x, fy: p.y, fz: p.z, tx: p.x, ty: p.y, tz: p.z, dart: -1, wait: f.rnd() * 3, yaw: f.rnd() * TAU, s: 0.9 + f.rnd() * 0.3, seed: f.rnd() * 100 });
      herd.tint(at + k, colours[k % colours.length]!);
    }
  }

  private pick(): Vector3 {
    const b = this.brook, f = this.f;
    b.at(HEAD + f.rnd() * Math.max(0.1, b.length - HEAD - LIP), tmp, dir);
    const lat = (f.rnd() - 0.5) * 1.6;
    return new Vector3(tmp.x - dir.z * lat, tmp.y + 0.3 + f.rnd() * 0.5, tmp.z + dir.x * lat);
  }

  update(t: number, dt: number) {
    this.flies.forEach((o, i) => {
      if (o.dart >= 0) {
        o.dart += dt / 0.4;
        const u = smooth(Math.min(1, o.dart));
        o.x = o.fx + (o.tx - o.fx) * u;
        o.y = o.fy + (o.ty - o.fy) * u;
        o.z = o.fz + (o.tz - o.fz) * u;
        if (o.dart >= 1) {
          o.dart = -1;
          o.wait = 1 + this.f.rnd() * 3.5;
        }
      } else {
        o.wait -= dt;
        if (o.wait <= 0) {
          // Dart: mostly short hops along the water, sometimes a long sweep.
          let p = this.pick();
          if (p.distanceTo(tmp.set(o.x, o.y, o.z)) > 2.5) p = tmp.lerp(p, 2.5 / p.distanceTo(tmp)).clone();
          o.fx = o.x;
          o.fy = o.y;
          o.fz = o.z;
          o.tx = p.x;
          o.ty = p.y;
          o.tz = p.z;
          o.dart = 0;
          o.yaw = Math.atan2(p.x - o.x, p.z - o.z);
        }
      }
      const hover = o.dart < 0 ? Math.sin(t * 3 + o.seed) * 0.02 : 0;
      this.herd.place(this.at + i, o.x, o.y + hover, o.z, o.s, o.yaw, 0, o.dart >= 0 ? 0.25 * Math.sin(o.dart * Math.PI) : 0);
      this.herd.pose(this.at + i, 0, 0, Math.sin(t * 70 + o.seed) * 0.35, 0);
    });
  }
}
