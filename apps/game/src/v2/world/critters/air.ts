import { Vector3, type Color } from "three/webgpu";
import { clamp, ease, smooth, turn, type Field } from "./field";
import type { Herd } from "./herd";
import type { Life } from "./ground";

const threat = { d: Infinity, x: 0, z: 0 };
const TAU = Math.PI * 2;

// ─── Bees and moths ──────────────────────────────────────────────────────────

/** How a kind of little flier gets about. */
export interface BuzzStyle {
  /** Cruising speed between stops (units a second). */
  speed: number;
  /** Circling radius and height above the stop. */
  orbit: [number, number];
  height: [number, number];
  /** How long it stays at a stop (seconds). */
  stay: [number, number];
  /** Wingbeat (radians a second) and swing. */
  flap: number;
  swing: number;
  /** How jittery its flight is (moths flutter, bees zip). */
  jitter: number;
  /** A glow that breathes (glowing moths). */
  pulse?: boolean;
  /** From a stop, how far it looks for the next one. */
  reach: number;
}

export const BEE: BuzzStyle = { speed: 1.3, orbit: [0.18, 0.4], height: [0.2, 0.55], stay: [2, 6], flap: 95, swing: 0.55, jitter: 0.25, reach: 5, };
export const MOTH: BuzzStyle = { speed: 0.9, orbit: [0.35, 0.8], height: [0.5, 1.6], stay: [6, 16], flap: 17, swing: 0.75, jitter: 1, pulse: true, reach: 7 };

/**
 * Bees and moths: each circles a stop (a hive, a flower, a glowing crystal or lantern) for a
 * while, then zips or flutters off to another nearby. Bees go between their hive and the flowers
 * round it; moths between the lights.
 */
export class Buzzers implements Life {
  private ones: { x: number; y: number; z: number; px: number; pz: number; stop: number; mode: 0 | 1; timer: number; r: number; hgt: number; ph: number; yaw: number; s: number; seed: number }[] = [];

  /** `stops`: where they circle; `homes` (if any): stops they keep coming back to (hives). */
  constructor(private herd: Herd, private at: number, n: number, private f: Field, private stops: Vector3[], private homes: number[], private st: BuzzStyle, colours: Color[]) {
    for (let k = 0; k < n; k++) {
      const stop = homes.length ? homes[k % homes.length]! : Math.floor(f.rnd() * stops.length);
      const s = stops[stop]!;
      this.ones.push({ x: s.x, y: s.y + 0.4, z: s.z, px: s.x, pz: s.z, stop, mode: 0, timer: f.rnd() * st.stay[1], r: st.orbit[0] + f.rnd() * (st.orbit[1] - st.orbit[0]),
        hgt: st.height[0] + f.rnd() * (st.height[1] - st.height[0]), ph: f.rnd() * TAU, yaw: 0, s: 0.9 + f.rnd() * 0.3, seed: f.rnd() * 100 });
      herd.tint(at + k, colours[k % colours.length]!);
    }
  }

  private nextStop(o: Buzzers["ones"][number]): number {
    const f = this.f, here = this.stops[o.stop]!;
    if (this.homes.length && !this.homes.includes(o.stop) && f.rnd() < 0.3) return this.homes[Math.floor(f.rnd() * this.homes.length)]!;
    for (let k = 0; k < 12; k++) {
      const i = Math.floor(f.rnd() * this.stops.length);
      if (i !== o.stop && this.stops[i]!.distanceTo(here) < this.st.reach) return i;
    }
    return o.stop;
  }

  update(t: number, dt: number) {
    const st = this.st;
    this.ones.forEach((o, i) => {
      const s = this.stops[o.stop]!;
      const j = st.jitter;
      let gx: number, gy: number, gz: number;
      if (o.mode === 0) {
        // Circling the stop, wavering.
        o.ph += dt * (st.speed / Math.max(0.15, o.r)) * 0.45;
        const r = o.r * (1 + 0.3 * Math.sin(t * 1.3 * j + o.seed));
        gx = s.x + Math.cos(o.ph) * r + Math.sin(t * 7 * j + o.seed) * 0.05 * j;
        gz = s.z + Math.sin(o.ph * 1.13) * r + Math.cos(t * 6.1 * j + o.seed) * 0.05 * j;
        gy = s.y + o.hgt + Math.sin(o.ph * 1.7 + o.seed) * 0.12 + Math.sin(t * 9 * j) * 0.03 * j;
        o.timer -= dt;
        if (o.timer <= 0) {
          o.stop = this.nextStop(o);
          o.mode = 1;
        }
        o.x = ease(o.x, gx, 6, dt);
        o.y = ease(o.y, gy, 6, dt);
        o.z = ease(o.z, gz, 6, dt);
      } else {
        const dx = s.x - o.x, dy = s.y + o.hgt - o.y, dz = s.z - o.z, d = Math.hypot(dx, dy, dz);
        const v = Math.min(d, st.speed * dt);
        o.x += (dx / (d || 1)) * v + Math.sin(t * 5 + o.seed) * 0.4 * j * dt;
        o.y += (dy / (d || 1)) * v + Math.sin(t * 3.7 + o.seed) * 0.3 * j * dt;
        o.z += (dz / (d || 1)) * v + Math.cos(t * 4.3 + o.seed) * 0.4 * j * dt;
        if (d < o.r + 0.1) {
          o.mode = 0;
          o.ph = Math.atan2(o.z - s.z, o.x - s.x);
          o.timer = st.stay[0] + this.f.rnd() * (st.stay[1] - st.stay[0]);
        }
      }
      // Keep clear of Driftlings' heads.
      for (const p of this.f.driftlings) {
        const d2 = (p.x - o.x) ** 2 + (p.z - o.z) ** 2;
        if (d2 < 0.25 && Math.abs(p.y + 0.5 - o.y) < 0.6) o.y = Math.max(o.y, p.y + 1.0);
      }
      const vx = o.x - o.px, vz = o.z - o.pz;
      if (vx * vx + vz * vz > 1e-7) o.yaw = turn(o.yaw, Math.atan2(vx, vz), 8 * dt);
      o.px = o.x;
      o.pz = o.z;
      this.herd.place(this.at + i, o.x, o.y, o.z, o.s, o.yaw, 0.15, 0);
      this.herd.pose(this.at + i, 0, 0, Math.sin(t * st.flap + o.seed) * st.swing, 0);
      if (st.pulse) this.herd.glow(this.at + i, 0.65 + 0.35 * Math.sin(t * 2.2 + o.seed));
    });
  }
}

// ─── Perching birds ──────────────────────────────────────────────────────────

/** A place a bird can sit: on a post, a roof ridge, a rock, a pillar's top, a treetop. */
export interface Perch {
  x: number;
  y: number;
  z: number;
  /** Low perches (fence posts, rocks) are near passing Driftlings; high ones (roofs, pillars) aren't. */
  low: boolean;
}

/** How a kind of perching bird behaves. */
export interface PerchStyle {
  /** Hops about on the ground under its perch now and then (songbirds). */
  forages: boolean;
  /** Goes soaring round the island for a while (doves). */
  soars: boolean;
  flap: number;
  speed: number;
  /** Folded-wing angle (aux) when sitting. */
  fold: number;
}

export const SONGBIRD: PerchStyle = { forages: true, soars: false, flap: 32, speed: 2.6, fold: 1.45 };
export const DOVE: PerchStyle = { forages: false, soars: true, flap: 20, speed: 2.4, fold: 1.45 };
/** Gulls: the dove's build, white, soaring more. */
export const GULL: PerchStyle = { forages: false, soars: true, flap: 16, speed: 2.8, fold: 1.45 };

type BirdMode = "perch" | "ground" | "fly" | "soar";

/**
 * Songbirds and doves: sitting on posts, ridges, rocks and pillar tops (looking about, flicking
 * their tails, singing), hopping and pecking on the ground below, and flying off in a flutter
 * when a Driftling comes too close, to land somewhere else. Doves also go off for a soar round
 * the island and come back.
 */
export class Perchers implements Life {
  private ones: {
    mode: BirdMode; perch: number; x: number; y: number; z: number; yaw: number; t: number; dur: number;
    fx: number; fy: number; fz: number; tx: number; ty: number; tz: number; to: number; arc: number; timer: number; look: number; lookGoal: number;
    sing: number; flick: number; hop: number; hx: number; hz: number; ox: number; oz: number; s: number; seed: number; ang: number; pitch: number;
  }[] = [];
  private used: number[];

  constructor(private herd: Herd, private at: number, n: number, private f: Field, private perches: Perch[], private st: PerchStyle, colours: Color[]) {
    this.used = perches.map(() => 0);
    for (let k = 0; k < n; k++) {
      const p = this.freePerch(-1, null);
      const o = { mode: "perch" as BirdMode, perch: p, x: 0, y: 0, z: 0, yaw: f.rnd() * TAU, t: 0, dur: 1, fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0, to: p, arc: 0.5,
        timer: 2 + f.rnd() * 8, look: 0, lookGoal: 0, sing: 0, flick: 0, hop: -1, hx: 0, hz: 0, ox: 0, oz: 0, s: 0.95 + f.rnd() * 0.15, seed: f.rnd() * 100, ang: 0, pitch: 0 };
      this.seat(o, p);
      this.ones.push(o);
      herd.tint(at + k, colours[k % colours.length]!);
    }
  }

  private freePerch(except: number, from: { x: number; z: number } | null): number {
    const f = this.f;
    let best = 0, score = -Infinity;
    for (let k = 0; k < 10; k++) {
      const i = Math.floor(f.rnd() * this.perches.length);
      if (i === except && this.perches.length > 1) continue;
      const p = this.perches[i]!;
      const far = from ? Math.min(12, Math.hypot(p.x - from.x, p.z - from.z)) : 0;
      const s = -this.used[i]! * 10 + far * 0.3 + f.rnd() * 2 - (from && far > 11 ? 5 : 0);
      if (s > score) {
        score = s;
        best = i;
      }
    }
    return best;
  }

  private seat(o: Perchers["ones"][number], p: number) {
    const pp = this.perches[p]!;
    this.used[p]!++;
    o.perch = p;
    // Two can share a perch, side by side.
    const slot = this.used[p]! - 1;
    o.ox = slot === 0 ? 0 : Math.cos(o.seed) * 0.13;
    o.oz = slot === 0 ? 0 : Math.sin(o.seed) * 0.13;
    o.x = pp.x + o.ox;
    o.y = pp.y;
    o.z = pp.z + o.oz;
    o.mode = "perch";
    o.timer = 4 + this.f.rnd() * 12;
  }

  private flyTo(o: Perchers["ones"][number], tx: number, ty: number, tz: number, to: number) {
    if (o.mode === "perch") this.used[o.perch] = Math.max(0, this.used[o.perch]! - 1);
    o.fx = o.x;
    o.fy = o.y;
    o.fz = o.z;
    o.tx = tx;
    o.ty = ty;
    o.tz = tz;
    o.to = to;
    const d = Math.hypot(tx - o.x, ty - o.y, tz - o.z);
    o.dur = 0.5 + d / this.st.speed;
    o.arc = 0.3 + d * 0.12;
    o.t = 0;
    o.mode = "fly";
    if (to >= 0) this.used[to]!++;
  }

  update(t: number, dt: number) {
    const f = this.f, st = this.st;
    this.ones.forEach((o, i) => {
      const at = this.at + i;
      if (o.mode === "fly") {
        o.t += dt / o.dur;
        const u = Math.min(1, o.t), e = smooth(u);
        const nx = o.fx + (o.tx - o.fx) * e, nz = o.fz + (o.tz - o.fz) * e;
        const ny = o.fy + (o.ty - o.fy) * e + Math.sin(Math.PI * u) * o.arc;
        const vy = ny - o.y;
        if (Math.hypot(nx - o.x, nz - o.z) > 1e-5) o.yaw = turn(o.yaw, Math.atan2(nx - o.x, nz - o.z), 10 * dt);
        o.pitch = ease(o.pitch, clamp(-vy / Math.max(1e-4, dt) * 0.15, -0.5, 0.5), 6, dt);
        o.x = nx;
        o.y = ny;
        o.z = nz;
        // Flapping hard off the perch, a glide, a flare to land.
        const flapping = u < 0.55 || u > 0.85;
        const flap = flapping ? Math.sin(t * st.flap + o.seed) * 0.95 : 0.12 + Math.sin(t * 3) * 0.05;
        this.herd.place(at, o.x, o.y, o.z, o.s, o.yaw, u > 0.85 ? -0.45 : o.pitch, 0);
        this.herd.pose(at, u > 0.85 ? -0.3 : 0.1, 0, flap, -0.6, 0, u > 0.85 ? 0.4 : -0.1, 0, 0);
        if (u >= 1) {
          if (o.to >= 0) {
            this.used[o.to] = Math.max(0, this.used[o.to]! - 1);
            this.seat(o, o.to);
          } else {
            o.mode = "ground";
            o.timer = 4 + f.rnd() * 6;
            o.hx = o.x;
            o.hz = o.z;
            o.hop = -1;
          }
        }
        return;
      }
      if (o.mode === "soar") {
        // A wide circle over the island on spread wings, the odd lazy wingbeat.
        o.timer -= dt;
        o.ang += dt * 0.28;
        const R = Math.max(f.island.rx, f.island.rz) * 0.7;
        const cx = f.island.cx + Math.cos(o.ang) * R, cz = f.island.cz + Math.sin(o.ang) * R;
        const cy = f.top + 3.5 + Math.sin(o.ang * 2 + o.seed) * 0.8;
        const ny = ease(o.y, cy, 1.5, dt), nx = ease(o.x, cx, 1.5, dt), nz = ease(o.z, cz, 1.5, dt);
        if (Math.hypot(nx - o.x, nz - o.z) > 1e-5) o.yaw = turn(o.yaw, Math.atan2(nx - o.x, nz - o.z), 3 * dt);
        o.x = nx;
        o.y = ny;
        o.z = nz;
        const beat = Math.sin(t * 0.7 + o.seed) > 0.6;
        this.herd.place(at, o.x, o.y, o.z, o.s, o.yaw, 0, -0.35);
        this.herd.pose(at, 0, 0, beat ? Math.sin(t * st.flap) * 0.8 : 0.1, -0.6, 0, -0.1, 0, 0);
        if (o.timer <= 0) {
          const p = this.freePerch(-1, o);
          const pp = this.perches[p]!;
          this.flyTo(o, pp.x, pp.y, pp.z, p);
        }
        return;
      }
      f.threat(o.x, o.y, o.z, threat);
      const low = o.mode === "ground" || this.perches[o.perch]!.low;
      if (low && threat.d < (o.mode === "ground" ? 1.7 : 1.3)) {
        // Off in a flutter, to a perch away from the Driftling.
        const p = this.freePerch(o.mode === "perch" ? o.perch : -1, { x: 2 * o.x - threat.x, z: 2 * o.z - threat.z });
        const pp = this.perches[p]!;
        this.flyTo(o, pp.x, pp.y, pp.z, p);
        return;
      }
      o.timer -= dt;
      if (o.timer <= 0) {
        if (st.soars && f.rnd() < 0.4) {
          if (o.mode === "perch") this.used[o.perch] = Math.max(0, this.used[o.perch]! - 1);
          o.mode = "soar";
          o.ang = Math.atan2(o.z - f.island.cz, o.x - f.island.cx);
          o.timer = 10 + f.rnd() * 14;
        } else if (st.forages && o.mode === "perch" && f.rnd() < 0.5) {
          const pp = this.perches[o.perch]!;
          const g = f.spot(pp.x, pp.z, 1.4, 1.5, 8);
          if (g) this.flyTo(o, g.x, f.h(g.x, g.z), g.z, -1);
          else o.timer = 3;
        } else {
          const p = this.freePerch(o.mode === "perch" ? o.perch : -1, o);
          const pp = this.perches[p]!;
          this.flyTo(o, pp.x + 0.0, pp.y, pp.z, p);
        }
        return;
      }
      // Sitting or pottering: looking about, tail flicks, a song now and then.
      if (f.rnd() < dt * 0.9) o.lookGoal = (f.rnd() - 0.5) * 2.2;
      if (f.rnd() < dt * 0.5) o.flick = 1;
      if (o.mode === "perch" && f.rnd() < dt * 0.08) o.sing = 2.2;
      o.look = ease(o.look, o.lookGoal, 12, dt);
      o.flick = Math.max(0, o.flick - dt * 4);
      o.sing = Math.max(0, o.sing - dt);
      let y = o.y, legs = 0, peck = 0;
      if (o.mode === "ground") {
        // Little two-footed hops and pecks.
        if (o.hop < 0 && f.rnd() < dt * 1.5) {
          const a = f.rnd() * TAU;
          const nx = o.x + Math.cos(a) * 0.14, nz = o.z + Math.sin(a) * 0.14;
          if (f.open(nx, nz, 1.2) && Math.hypot(nx - o.hx, nz - o.hz) < 1.2) {
            o.hop = 0;
            o.fx = o.x;
            o.fz = o.z;
            o.tx = nx;
            o.tz = nz;
            o.yaw = Math.atan2(nx - o.x, nz - o.z);
          }
        }
        if (o.hop >= 0) {
          o.hop += dt / 0.16;
          const u = Math.min(1, o.hop);
          o.x = o.fx + (o.tx - o.fx) * u;
          o.z = o.fz + (o.tz - o.fz) * u;
          o.y = f.h(o.x, o.z);
          y = o.y + Math.sin(Math.PI * u) * 0.05;
          legs = -0.5 * Math.sin(Math.PI * u);
          if (o.hop >= 1) o.hop = -1;
        } else peck = Math.max(0, Math.sin(t * 7 + o.seed)) ** 6;
      }
      const song = o.sing > 0 ? Math.abs(Math.sin(o.sing * 9)) : 0;
      this.herd.place(this.at + i, o.x, y, o.z, o.s, o.yaw, peck * 0.4, 0);
      this.herd.pose(this.at + i, peck * 0.9 - song * 0.35, o.look * (1 - peck), 0, legs, Math.sin(t * 1.7 + o.seed) * 0.1, 0.5 * o.flick, st.fold, 0.04 * song);
    });
  }
}

// ─── Bats ────────────────────────────────────────────────────────────────────

/** Where a bat roosts: hanging under something, or clinging to a wall (facing it). */
export interface Roost {
  p: Vector3;
  /** Hanging upside down (under a mushroom cap) or clinging upright (to a crystal's side). */
  hang: boolean;
  yaw: number;
}

/**
 * Bats: roosting (hung upside down under the mushroom caps, or clinging to the big crystals,
 * wings wrapped) and now and then off on a jittery flit round the island, swooping and turning,
 * before going back. A Driftling passing under a roost sends them off early.
 */
export class Bats implements Life {
  private ones: { roost: number; flying: boolean; x: number; y: number; z: number; yaw: number; tx: number; ty: number; tz: number; retarget: number; timer: number; bank: number; s: number; seed: number }[] = [];

  constructor(private herd: Herd, private at: number, n: number, private f: Field, private roosts: Roost[], colours: Color[]) {
    for (let k = 0; k < n; k++) {
      const r = k % roosts.length;
      const p = roosts[r]!.p;
      this.ones.push({ roost: r, flying: k % 3 === 2, x: p.x, y: p.y, z: p.z, yaw: roosts[r]!.yaw, tx: p.x, ty: p.y, tz: p.z, retarget: 0, timer: 4 + f.rnd() * 14, bank: 0, s: 0.9 + f.rnd() * 0.25, seed: f.rnd() * 100 });
      herd.tint(at + k, colours[k % colours.length]!);
    }
  }

  update(t: number, dt: number) {
    const f = this.f;
    this.ones.forEach((o, i) => {
      const at = this.at + i;
      const r = this.roosts[o.roost]!;
      o.timer -= dt;
      if (!o.flying) {
        f.threat(r.p.x, r.p.y - 1.5, r.p.z, threat);
        if (o.timer <= 0 || threat.d < 1.4) {
          o.flying = true;
          o.timer = 10 + f.rnd() * 16;
          o.retarget = 0;
        }
        // Hanging: wings wrapped, a little sway, ears and head twitching.
        const sway = Math.sin(t * 0.9 + o.seed) * 0.06;
        if (r.hang) this.herd.place(at, r.p.x, r.p.y, r.p.z, o.s, r.yaw, sway, Math.PI);
        else this.herd.place(at, r.p.x, r.p.y, r.p.z, o.s, r.yaw, -1.2 + sway * 0.3, 0);
        this.herd.pose(at, 0, 0, -1.25 + Math.sin(t * 0.6 + o.seed) * 0.05, 0);
        o.x = r.p.x;
        o.y = r.p.y;
        o.z = r.p.z;
        return;
      }
      // Flitting: zig-zag toward targets picked every half second or so, home when tired.
      const going = o.timer <= 0;
      o.retarget -= dt;
      if (going) {
        o.tx = r.p.x;
        o.ty = r.p.y;
        o.tz = r.p.z;
      } else if (o.retarget <= 0) {
        o.retarget = 0.5 + f.rnd() * 0.9;
        const { cx, cz, rx, rz } = f.island;
        const a = f.rnd() * TAU, d = Math.sqrt(f.rnd()) * 0.8;
        o.tx = cx + Math.cos(a) * rx * d;
        o.tz = cz + Math.sin(a) * rz * d;
        o.ty = Math.max(f.h(o.tx, o.tz), f.top - 2) + 1.4 + f.rnd() * 3;
      }
      const dx = o.tx - o.x, dy = o.ty - o.y, dz = o.tz - o.z, d = Math.hypot(dx, dy, dz);
      const want = Math.atan2(dx, dz);
      const before = o.yaw;
      o.yaw = turn(o.yaw, want, 5 * dt);
      o.bank = ease(o.bank, clamp((o.yaw - before) / Math.max(dt, 1e-3) * 0.25, -0.7, 0.7), 6, dt);
      const v = Math.min(d, (going && d < 2 ? 1.2 : 2.6) * dt);
      o.x += Math.sin(o.yaw) * v;
      o.z += Math.cos(o.yaw) * v;
      o.y += clamp(dy, -1, 1) * 1.6 * dt;
      // Not through a Driftling.
      for (const p of f.driftlings) if ((p.x - o.x) ** 2 + (p.z - o.z) ** 2 < 1 && o.y < p.y + 1.2) o.y = p.y + 1.2;
      this.herd.place(at, o.x, o.y, o.z, o.s, o.yaw, 0, -o.bank);
      this.herd.pose(at, 0, 0, Math.sin(t * 24 + o.seed) * 0.95, 0);
      if (going && d < 0.25) {
        o.flying = false;
        o.timer = 8 + f.rnd() * 16;
      }
    });
  }
}

/** Unused: keeps `Vector3` in this module's types for callers building roosts. */
export const roostAt = (x: number, y: number, z: number, hang: boolean, yaw = 0): Roost => ({ p: new Vector3(x, y, z), hang, yaw });
