import { Euler, Quaternion, Vector3, type Color } from "three/webgpu";
import type { Field } from "./field";
import type { Herd } from "./herd";
import type { Life } from "./ground";

const TAU = Math.PI * 2;
const q = new Quaternion(), e = new Euler(0, 0, 0, "XYZ");

/** How far out the island reaches (for things that keep beyond it). */
const reach = (f: Field) => Math.max(f.island.rx, f.island.rz);

// ─── The sky whale ───────────────────────────────────────────────────────────

/**
 * A great felt sky whale gliding round the island far out in the clouds, rising and sinking
 * slowly, its flukes beating and its starry back glowing. It starts on the far side of the
 * island from the camera, so the opening view has it in the distance.
 */
export class SkyWhale implements Life {
  private ang: number;
  private R: number;

  constructor(private herd: Herd, private at: number, private f: Field, private camera: Vector3, colour: Color) {
    this.ang = 0;
    this.settle();
    this.R = reach(f) * 1.5 + 16;
    herd.tint(at, colour, 0.9);
  }

  /** Start across the island from where the camera is (before the first frame). */
  settle() {
    const { cx, cz } = this.f.island;
    this.ang = Math.atan2(this.camera.z - cz, this.camera.x - cx) + Math.PI + 0.35;
  }

  update(t: number, dt: number) {
    const f = this.f;
    this.ang += dt * 0.013;
    const x = f.island.cx + Math.cos(this.ang) * this.R, z = f.island.cz + Math.sin(this.ang) * this.R;
    const y = f.top - 7 + Math.sin(t * 0.05) * 3;
    const climb = Math.cos(t * 0.05) * 0.15;
    // Heading along the circle (counter-clockwise), the body pitched with its climb.
    const yaw = Math.atan2(-Math.sin(this.ang), Math.cos(this.ang));
    this.herd.place(this.at, x, y, z, 2.2, yaw, -climb, Math.sin(t * 0.3) * 0.06 + 0.12);
    this.herd.pose(this.at, 0, 0, Math.sin(t * 0.9 + 1) * 0.25, 0, 0, Math.sin(t * 0.9) * 0.4, 0, Math.sin(t * 0.45) * 0.015);
  }
}

// ─── Balloons and kites ──────────────────────────────────────────────────────

/** Little hot-air balloons drifting slowly round the island in the distance, bobbing, burners flaring. */
export class Balloons implements Life {
  private ones: { ang: number; R: number; h: number; w: number; flare: number; seed: number; s: number }[] = [];

  constructor(private herd: Herd, private at: number, n: number, private f: Field, private camera: Vector3, colours: Color[]) {
    for (let k = 0; k < n; k++) {
      this.ones.push({ ang: (k - (n - 1) / 2) * 1.1 + (f.rnd() - 0.5) * 0.4, R: reach(f) * (1.15 + f.rnd() * 0.5) + 6, h: 3 + f.rnd() * 7,
        w: (0.006 + f.rnd() * 0.005) * (k % 2 ? -1 : 1), flare: 0, seed: f.rnd() * 100, s: 2.2 + f.rnd() * 0.8 });
      herd.tint(at + k, colours[k % colours.length]!, 1);
    }
    this.settle();
  }

  private base = 0;

  /** Spread across the sky beyond the island, as the camera sees it (before the first frame). */
  settle() {
    const { cx, cz } = this.f.island;
    const base = Math.atan2(this.camera.z - cz, this.camera.x - cx) + Math.PI;
    for (const o of this.ones) o.ang += base - this.base;
    this.base = base;
  }

  update(t: number, dt: number) {
    const f = this.f;
    this.ones.forEach((o, i) => {
      o.ang += o.w * dt;
      if (o.flare <= 0 && f.rnd() < dt * 0.12) o.flare = 1.2;
      o.flare = Math.max(0, o.flare - dt);
      const x = f.island.cx + Math.cos(o.ang) * o.R, z = f.island.cz + Math.sin(o.ang) * o.R;
      const y = f.top + o.h + Math.sin(t * 0.3 + o.seed) * 0.35 + (o.flare > 0 ? 0.1 : 0);
      this.herd.place(this.at + i, x, y, z, o.s, t * 0.04 + o.seed, Math.sin(t * 0.5 + o.seed) * 0.04, Math.sin(t * 0.37 + o.seed) * 0.05);
      this.herd.glow(this.at + i, 0.6 + (o.flare > 0 ? 2.5 * Math.sin(o.flare * Math.PI / 1.2) : 0) + Math.sin(t * 11 + o.seed) * 0.1);
    });
  }
}

/** Kites dancing on the wind off the island's edge, swooping and rolling, ribbon tails swinging. */
export class Kites implements Life {
  private ones: { ang: number; R: number; h: number; seed: number; s: number }[] = [];

  constructor(private herd: Herd, private at: number, n: number, private f: Field, private camera: Vector3, colours: Color[]) {
    for (let k = 0; k < n; k++) {
      this.ones.push({ ang: k * Math.PI * 0.9 + (f.rnd() - 0.5) * 0.5, R: reach(f) * 1.02 + 2 + f.rnd() * 3, h: 3.5 + f.rnd() * 3, seed: f.rnd() * 100, s: 1.7 + f.rnd() * 0.4 });
      herd.tint(at + k, colours[k % colours.length]!);
    }
    this.settle();
  }

  private base = 0;

  /** Off to the camera's side of the island (before the first frame). */
  settle() {
    const { cx, cz } = this.f.island;
    const base = Math.atan2(this.camera.z - cz, this.camera.x - cx) + Math.PI * 0.5;
    for (const o of this.ones) o.ang += base - this.base;
    this.base = base;
  }

  update(t: number, dt: number) {
    const f = this.f;
    this.ones.forEach((o, i) => {
      o.ang += dt * 0.01;
      const sway = Math.sin(t * 0.55 + o.seed) * 0.12;
      const a = o.ang + sway;
      const x = f.island.cx + Math.cos(a) * o.R, z = f.island.cz + Math.sin(a) * o.R;
      const y = f.top + o.h + Math.sin(t * 1.1 + o.seed) * 0.7 + Math.sin(t * 0.37 + o.seed) * 0.4;
      // Facing in toward the island (as if held on a string from it), rolling with the swoops.
      const yaw = Math.atan2(f.island.cx - x, f.island.cz - z);
      this.herd.place(this.at + i, x, y, z, o.s, yaw, -0.25 + Math.sin(t * 1.1 + o.seed) * 0.12, Math.cos(t * 0.55 + o.seed) * 0.45);
      this.herd.pose(this.at + i, 0, 0, 0, 0, 0, 0, Math.sin(t * 2.3 + o.seed) * 0.45 + Math.sin(t * 3.7 + o.seed) * 0.15, 0);
    });
  }
}

// ─── Clouds ──────────────────────────────────────────────────────────────────

/** Soft felt clouds drifting slowly round the island, out beyond it and below its rim. */
export class Cloudlets implements Life {
  private ones: { ang: number; R: number; y: number; s: number; w: number; seed: number }[] = [];

  constructor(private herd: Herd, private at: number, n: number, private f: Field, colour: Color) {
    for (let k = 0; k < n; k++) {
      this.ones.push({ ang: (k / n) * TAU + f.rnd() * 0.5, R: reach(f) * (1.25 + f.rnd() * 1.1) + 5, y: f.top - 2.5 - f.rnd() * 12, s: 3 + f.rnd() * 5, w: 0.0035 + f.rnd() * 0.003, seed: f.rnd() * 100 });
      herd.tint(at + k, colour);
    }
  }

  update(t: number, dt: number) {
    const f = this.f;
    this.ones.forEach((o, i) => {
      o.ang += o.w * dt;
      this.herd.place(this.at + i, f.island.cx + Math.cos(o.ang) * o.R, o.y + Math.sin(t * 0.1 + o.seed) * 0.4, f.island.cz + Math.sin(o.ang) * o.R, o.s, o.seed, 0, 0);
      this.herd.pose(this.at + i, 0, 0, 0, 0, 0, 0, 0, Math.sin(t * 0.2 + o.seed) * 0.03);
    });
  }
}

// ─── Flocks ──────────────────────────────────────────────────────────────────

/** Now and then a flock of swifts crosses the sky high over the island in a loose V. */
export class Flock implements Life {
  private t0: number;
  private from = new Vector3();
  private dir = new Vector3();
  private side = new Vector3();
  private dur = 1;
  private wait: number;

  constructor(private herd: Herd, private at: number, private n: number, private f: Field, colours: Color[]) {
    this.t0 = -1;
    this.wait = 6 + f.rnd() * 10;
    for (let k = 0; k < n; k++) {
      herd.tint(at + k, colours[k % colours.length]!);
      herd.hide(at + k);
    }
  }

  update(t: number, dt: number) {
    const f = this.f;
    if (this.t0 < 0) {
      this.wait -= dt;
      if (this.wait > 0) return;
      // A new crossing: over the island, from one side of the sky to the other.
      const a = f.rnd() * TAU, R = reach(f) * 2 + 25;
      this.dir.set(Math.cos(a), 0, Math.sin(a));
      this.side.set(-this.dir.z, 0, this.dir.x);
      const off = (f.rnd() - 0.5) * reach(f);
      this.from.set(f.island.cx, f.top + 7 + f.rnd() * 5, f.island.cz).addScaledVector(this.dir, -R).addScaledVector(this.side, off);
      this.dur = (2 * R) / 4.5;
      this.t0 = t;
    }
    const u = (t - this.t0) / this.dur;
    if (u > 1) {
      this.t0 = -1;
      this.wait = 25 + f.rnd() * 40;
      for (let k = 0; k < this.n; k++) this.herd.hide(this.at + k);
      return;
    }
    const yaw = Math.atan2(this.dir.x, this.dir.z);
    for (let k = 0; k < this.n; k++) {
      const c = k - (this.n - 1) / 2;
      const back = Math.abs(c) * 0.9, sideways = c * 0.85;
      const d = u * this.dur * 4.5 - back;
      const x = this.from.x + this.dir.x * d + this.side.x * sideways + Math.sin(t * 0.8 + k) * 0.2;
      const z = this.from.z + this.dir.z * d + this.side.z * sideways;
      const y = this.from.y + Math.sin(t * 0.9 + k * 0.7) * 0.4 - Math.abs(c) * 0.15;
      const glide = Math.sin(t * 0.6 + k * 0.4) > 0.3;
      this.herd.place(this.at + k, x, y, z, 2.4, yaw, 0, Math.sin(t * 0.7 + k) * 0.12);
      this.herd.pose(this.at + k, 0, 0, glide ? 0.08 : Math.sin(t * 13 + k * 1.3) * 0.85, 0);
    }
  }
}

// ─── Petals and leaves on the wind ───────────────────────────────────────────

/** Petals and leaves (or glowing flakes) carried over the island on the breeze, tumbling as they fall. */
export class Petals implements Life {
  private ones: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ph: number; fall: number; s: number }[] = [];
  private wind: Vector3;

  constructor(private herd: Herd, private at: number, n: number, private f: Field, colours: Color[], glow: number) {
    const a = 0.6 + f.rnd() * 0.6;
    this.wind = new Vector3(Math.cos(a), 0, Math.sin(a));
    for (let k = 0; k < n; k++) {
      const o = { x: 0, y: 0, z: 0, sx: 0.7 + f.rnd() * 1.4, sy: 0.5 + f.rnd() * 1.2, sz: 0.6 + f.rnd() * 1.3, ph: f.rnd() * 100, fall: 0.18 + f.rnd() * 0.22, s: 0.8 + f.rnd() * 0.6 };
      this.spawn(o, true);
      this.ones.push(o);
      herd.tint(at + k, colours[k % colours.length]!, glow);
    }
  }

  private spawn(o: Petals["ones"][number], anywhere: boolean) {
    const f = this.f, { cx, cz, rx, rz } = f.island;
    const R = Math.max(rx, rz) * 1.15;
    if (anywhere) {
      o.x = cx + (f.rnd() * 2 - 1) * R;
      o.z = cz + (f.rnd() * 2 - 1) * R;
      o.y = f.top - 1 + f.rnd() * 7;
    } else {
      // Upwind, out over the edge, high up.
      const s = (f.rnd() * 2 - 1) * R;
      o.x = cx - this.wind.x * R - this.wind.z * s;
      o.z = cz - this.wind.z * R + this.wind.x * s;
      o.y = f.top + 2 + f.rnd() * 5;
    }
  }

  update(t: number, dt: number) {
    const f = this.f, { cx, cz, rx, rz } = f.island;
    const R = Math.max(rx, rz) * 1.25;
    this.ones.forEach((o, i) => {
      const gust = 0.7 + 0.3 * Math.sin(t * 0.3 + o.ph * 0.1);
      o.x += (this.wind.x * 0.8 * gust + Math.sin(t * 1.3 + o.ph) * 0.25) * dt;
      o.z += (this.wind.z * 0.8 * gust + Math.cos(t * 1.1 + o.ph) * 0.25) * dt;
      o.y += (-o.fall + Math.sin(t * 2.1 + o.ph) * 0.15) * dt;
      if (o.y < f.top - 8 || Math.abs(o.x - cx) > R || Math.abs(o.z - cz) > R) this.spawn(o, false);
      e.set(t * o.sx + o.ph, t * o.sy, t * o.sz + o.ph * 0.5);
      q.setFromEuler(e);
      this.herd.placeQ(this.at + i, o.x, o.y, o.z, o.s, q);
    });
  }
}

// ─── Glow-worms ──────────────────────────────────────────────────────────────

/** Glow-worm threads hanging from cliff lips and mushroom caps, beaded with glowing drops that pulse and sway. */
export class Glowworms implements Life {
  private ones: { x: number; y: number; z: number; yaw: number; s: number; seed: number }[] = [];

  constructor(private herd: Herd, private at: number, spots: { x: number; y: number; z: number }[], private f: Field, colours: Color[]) {
    spots.forEach((p, k) => {
      const o = { ...p, yaw: f.rnd() * TAU, s: 0.7 + f.rnd() * 0.8, seed: f.rnd() * 100 };
      this.ones.push(o);
      herd.tint(at + k, colours[k % colours.length]!);
      herd.place(at + k, o.x, o.y, o.z, o.s, o.yaw);
    });
  }

  update(t: number) {
    this.ones.forEach((o, i) => {
      this.herd.pose(this.at + i, 0, 0, 0, 0, 0, Math.sin(t * 0.8 + o.seed) * 0.09, 0, 0);
      this.herd.glow(this.at + i, 0.55 + 0.45 * Math.sin(t * 1.3 + o.seed));
    });
  }
}

