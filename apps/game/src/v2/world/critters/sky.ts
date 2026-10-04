import { Euler, Quaternion, Vector3, type Camera, type Color } from "three/webgpu";
import type { Field } from "./field";
import type { Herd } from "./herd";
import type { Life } from "./ground";
import { Rhythm } from "./moments";

const TAU = Math.PI * 2;
const q = new Quaternion(), e = new Euler(0, 0, 0, "XYZ"), tmp = new Vector3();

/** How far out the island reaches (for things that keep beyond it). */
const reach = (f: Field) => Math.max(f.island.rx, f.island.rz);

// ─── The sky whale ───────────────────────────────────────────────────────────

/** The cloud sea's top (world/shell.ts puts it there), and how long a pass lasts and how wide it is. */
const CLOUDS = -30;
const PASS = 100;
const SPAN = 1.5;
/** Where a pass may go, in turn: round from the camera's side (radians) and out (× its usual radius). */
const WAYS: [number, number][] = [[Math.PI, 1], [Math.PI, 1.3], [Math.PI - 0.8, 1], [Math.PI + 0.8, 1], [1.5, 0.9], [-1.5, 0.9], [0.8, 0.8], [-0.8, 0.8], [0, 0.75]];

/**
 * A great felt sky whale that now and then rises out of the cloud sea where the camera will see it
 * (behind the play, over the far rim, if it can), glides past in a long slow arc, flukes beating and
 * starry back glowing, and sinks back into the clouds. The first pass comes in the first half
 * minute, then one every three or four minutes. Out of sight in between: a moment, not a fixture.
 */
export class SkyWhale implements Life {
  private R0: number;
  private R: number;
  private lift = -8;
  private rhythm: Rhythm;
  private pass = -1;
  private a0 = 0;
  private dir = 1;
  private y = CLOUDS;

  constructor(private herd: Herd, private at: number, private f: Field, private camera: Camera, colour: Color) {
    this.R0 = this.R = reach(f) * 1.5 + 16;
    this.rhythm = new Rhythm(f, [18, 32], [150, 230]);
    herd.tint(at, colour, 0.9);
    herd.hide(at);
  }

  cue(): boolean {
    if (this.pass >= 0) return false;
    this.rhythm.later(0);
    return true;
  }

  /** Whether the camera would see the whale at (x, y, z): in the frame (clear of the HUD's shelf below), the island not in the way. */
  private sees(x: number, y: number, z: number): boolean {
    const p = tmp.set(x, y, z).project(this.camera);
    if (!(Math.abs(p.x) < 0.9 && p.y > -0.5 && p.y < 0.85 && p.z < 1)) return false;
    const c = this.camera.position;
    for (let k = 1; k < 24; k++) {
      const u = k / 24, px = c.x + (x - c.x) * u, py = c.y + (y - c.y) * u, pz = c.z + (z - c.z) * u;
      if (this.f.land(px, pz) && py < this.f.h(px, pz) + 1) return false;
    }
    return true;
  }

  update(t: number, dt: number) {
    const f = this.f;
    if (this.pass < 0) {
      if (!this.rhythm.due(dt)) return;
      // Where the camera will see it from where it is now: across the island behind the play if
      // it can (over the far rim), else out to one side, else low past the near rim under the
      // island; as low over the clouds as it can be seen. Nowhere just now: look again shortly.
      this.camera.updateMatrixWorld();
      const camAz = Math.atan2(this.camera.position.z - f.island.cz, this.camera.position.x - f.island.cx);
      const lifts: number[] = [];
      for (let l = -28; l <= 8; l += 4) if (f.top + l > CLOUDS + 8) lifts.push(l);
      let mid = NaN;
      found: for (const [off, k] of WAYS) {
        for (const lift of lifts) {
          const R = this.R0 * k, y = f.top + lift, a = camAz + off;
          if ([-0.18, 0, 0.18].every((du) => this.sees(f.island.cx + Math.cos(a + du * SPAN) * R, y, f.island.cz + Math.sin(a + du * SPAN) * R))) {
            this.lift = lift;
            this.R = R;
            mid = a;
            break found;
          }
        }
      }
      if (Number.isNaN(mid)) {
        this.rhythm.later(20);
        return;
      }
      this.dir = f.rnd() < 0.5 ? 1 : -1;
      this.a0 = mid - (this.dir * SPAN) / 2;
      this.pass = 0;
      this.y = CLOUDS - 8;
    }
    this.pass += dt;
    const u = this.pass / PASS;
    if (u >= 1) {
      this.pass = -1;
      this.rhythm.again();
      this.herd.hide(this.at);
      return;
    }
    const ang = this.a0 + this.dir * SPAN * u;
    const x = f.island.cx + Math.cos(ang) * this.R, z = f.island.cz + Math.sin(ang) * this.R;
    // Up out of the clouds, a long glide, and down again (smoothly, over a third of the pass each way).
    const s = (a: number, b: number) => {
      const k = Math.min(1, Math.max(0, (u - a) / (b - a)));
      return k * k * (3 - 2 * k);
    };
    const up = s(0, 0.33) * (1 - s(0.67, 1));
    const cruise = f.top + this.lift + Math.sin(t * 0.05) * 2;
    const y = CLOUDS - 8 + (cruise - (CLOUDS - 8)) * up;
    // The body follows its climb (gently: a whale doesn't stand on its tail).
    const speed = (this.R * SPAN) / PASS;
    const climb = Math.max(-0.5, Math.min(0.5, Math.atan2((y - this.y) / Math.max(dt, 1e-3), speed)));
    this.y = y;
    // Heading along the arc, the way it's going.
    const yaw = Math.atan2(-Math.sin(ang) * this.dir, Math.cos(ang) * this.dir);
    this.herd.place(this.at, x, y, z, 2.2, yaw, -climb, Math.sin(t * 0.3) * 0.06 + 0.12 * this.dir);
    this.herd.pose(this.at, 0, 0, Math.sin(t * 0.9 + 1) * 0.25, 0, 0, Math.sin(t * 0.9) * 0.4, 0, Math.sin(t * 0.45) * 0.015);
  }
}

// ─── Clouds ──────────────────────────────────────────────────────────────────

// ─── Flocks ──────────────────────────────────────────────────────────────────

/**
 * Now and then a flock of swifts crosses the sky high over the island in a loose V: the first
 * within the first minute, then every two to four minutes.
 */
export class Flock implements Life {
  private t0: number;
  private from = new Vector3();
  private dir = new Vector3();
  private side = new Vector3();
  private dur = 1;
  private rhythm: Rhythm;

  constructor(private herd: Herd, private at: number, private n: number, private f: Field, colours: Color[]) {
    this.t0 = -1;
    this.rhythm = new Rhythm(f, [35, 70], [130, 240]);
    for (let k = 0; k < n; k++) {
      herd.tint(at + k, colours[k % colours.length]!);
      herd.hide(at + k);
    }
  }

  cue(): boolean {
    if (this.t0 >= 0) return false;
    this.rhythm.later(0);
    return true;
  }

  update(t: number, dt: number) {
    const f = this.f;
    if (this.t0 < 0) {
      if (!this.rhythm.due(dt)) return;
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
      this.rhythm.again();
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

