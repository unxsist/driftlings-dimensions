import { Color } from "three/webgpu";
import { angleTo, clamp, ease, turn, type Field } from "./field";
import type { Herd } from "./herd";

/** Something alive that the critters' frame moves along. */
export interface Life {
  update(t: number, dt: number): void;
  /**
   * Before the first frame: move off any place that wants room, and bring some (every other one)
   * into the opening view if they aren't in it (`seen` says what the camera sees).
   */
  settle?(seen: Seen): void;
  /** Bring this one's moment on now (the trailer's cinematic mode): true if there was one to bring. */
  cue?(at?: [number, number]): boolean;
}

/** Whether the opening view shows a spot. */
export type Seen = (x: number, y: number, z: number) => boolean;

/** Should the i-th of a kind move before the first frame (it's somewhere it shouldn't be, or out of view)? */
const misplaced = (f: Field, seen: Seen, i: number, x: number, y: number, z: number) => crowded(f, x, z) || (i % 2 === 0 && !seen(x, y, z));

/** Inside a place that wants room (a campfire's circle)? */
const crowded = (f: Field, x: number, z: number) => f.keep.some((k) => (k.x - x) ** 2 + (k.z - z) ** 2 < k.r * k.r);

const threat = { d: Infinity, x: 0, z: 0 };
const TAU = Math.PI * 2;

/** Colours for a herd's instances, picked in turn. */
export function tints(hexes: string[]): Color[] {
  return hexes.map((h) => new Color(h));
}

// ─── Rabbits ─────────────────────────────────────────────────────────────────

/** A visiting rabbit's rhythm: out of its burrow for a while, then down it for longer. */
const STAY: [number, number] = [22, 38];
const AWAY: [number, number] = [75, 150];

/**
 * Rabbits: sit about their patch of meadow twitching their noses, hop to somewhere new now and
 * then, sit up to watch a Driftling go by, and bolt (a run of quick long hops) when one comes
 * close, settling down further off.
 *
 * With `visit` (it says what the camera sees now), they live in burrows instead and come out now
 * and then, one at a time and well off the paths, somewhere in view: a rabbit pops up out of the
 * ground, sits up and looks round, potters about its burrow for half a minute, hops home and
 * ducks back down. The first comes out within the first quarter minute, then each about every two
 * minutes (the island's own seeded rhythm).
 */
export class Rabbits implements Life {
  private bunnies: {
    x: number; z: number; y: number; yaw: number; hx: number; hz: number;
    hop: number; dur: number; fx: number; fz: number; nx: number; nz: number; tx: number; tz: number; hops: number; fast: boolean;
    wait: number; alert: number; look: number; lookGoal: number; glance: number; flick: number; groom: number; s: number; seed: number;
    /** Visiting: out of the burrow, how far up out of it (0 … 1), going back down, time left out, time till next out, peeking round. */
    out: boolean; rise: number; sink: boolean; stay: number; away: number; peek: number;
    /** Where the trailer asked it to come out (x, z), if it did. */
    cueAt?: [number, number];
  }[] = [];

  constructor(private herd: Herd, private f: Field, homes: { x: number; z: number }[], colours: Color[], private visit?: () => Seen) {
    homes.forEach((h, i) => {
      const s = 0.95 + f.rnd() * 0.25;
      this.bunnies.push({ x: h.x, z: h.z, y: f.h(h.x, h.z), yaw: f.rnd() * TAU, hx: h.x, hz: h.z, hop: -1, dur: 0.3, fx: 0, fz: 0, nx: 0, nz: 0, tx: 0, tz: 0, hops: 0, fast: false,
        wait: 1 + f.rnd() * 4, alert: 0, look: 0, lookGoal: 0, glance: 0, flick: 0, groom: 0, s, seed: f.rnd() * 100,
        out: !visit, rise: 1, sink: false, stay: 0, away: i === 0 ? 7 + f.rnd() * 8 : 50 + i * 40 + f.rnd() * 30, peek: 0 });
      herd.tint(i, colours[i % colours.length]!);
      if (visit) herd.hide(i);
      else this.write(i, 0);
    });
  }

  settle(seen: Seen) {
    // (Visitors are in their burrows: they come out when it's their time.)
    if (this.visit) return;
    this.bunnies.forEach((b, i) => {
      if (!misplaced(this.f, seen, i, b.x, b.y, b.z)) return;
      const p = this.f.inView(seen, 2.0) ?? (crowded(this.f, b.x, b.z) ? this.f.anywhere(2.0) : null);
      if (!p) return;
      b.x = b.hx = p.x;
      b.z = b.hz = p.z;
      b.y = this.f.h(p.x, p.z);
      b.hop = -1;
      this.write(i, 0);
    });
  }

  cue(at?: [number, number]): boolean {
    const b = this.bunnies.find((x) => !x.out);
    if (!b) return false;
    b.away = 0;
    b.cueAt = at;
    return true;
  }

  private plan(b: Rabbits["bunnies"][number], tx: number, tz: number, fast: boolean) {
    b.tx = tx;
    b.tz = tz;
    b.fast = fast;
    b.hops = Math.max(1, Math.ceil(Math.hypot(tx - b.x, tz - b.z) / (fast ? 0.55 : 0.36)));
    this.nextHop(b);
  }

  private nextHop(b: Rabbits["bunnies"][number]) {
    const dx = b.tx - b.x, dz = b.tz - b.z, d = Math.hypot(dx, dz);
    const len = Math.min(d, (b.fast ? 0.55 : 0.36) * (0.85 + this.f.rnd() * 0.3));
    b.fx = b.x;
    b.fz = b.z;
    const nx = b.x + (dx / (d || 1)) * len, nz = b.z + (dz / (d || 1)) * len;
    // Never hop onto a path or off the level: stop where it is instead.
    if (!this.f.open(nx, nz, 1.1)) {
      b.hops = 0;
      b.hop = -1;
      b.wait = 0.6 + this.f.rnd();
      return;
    }
    b.nx = nx;
    b.nz = nz;
    b.hop = 0;
    b.dur = b.fast ? 0.26 : 0.34;
    b.yaw = Math.atan2(dx, dz);
  }

  /** A visitor's turn to come out: up out of the ground somewhere in view, off the paths. False if there's nowhere. */
  private emerge(b: Rabbits["bunnies"][number]): boolean {
    const p = b.cueAt ? { x: b.cueAt[0], z: b.cueAt[1] } : this.f.inView(this.visit!(), 2.5, 200);
    b.cueAt = undefined;
    if (!p) return false;
    b.x = b.hx = p.x;
    b.z = b.hz = p.z;
    b.y = this.f.h(p.x, p.z);
    b.yaw = this.f.rnd() * TAU;
    b.out = true;
    b.rise = 0;
    b.sink = false;
    b.hop = -1;
    b.hops = 0;
    b.stay = STAY[0] + this.f.rnd() * (STAY[1] - STAY[0]);
    b.wait = 3 + this.f.rnd() * 2;
    b.peek = 2.6;
    return true;
  }

  update(t: number, dt: number) {
    const f = this.f;
    this.bunnies.forEach((b, i) => {
      if (!b.out) {
        if ((b.away -= dt) > 0) return;
        // (No room in view just now: look again in a second.)
        if (!this.emerge(b)) {
          b.away = 1;
          return;
        }
      }
      f.threat(b.x, b.y, b.z, threat);
      // Bolt from a Driftling that comes close (and away from places that want room).
      if (threat.d < 1.9 && !(b.hop >= 0 && b.fast) && !b.sink) {
        const ax = b.x - threat.x, az = b.z - threat.z, ad = Math.hypot(ax, az) || 1;
        for (const turnBy of [0, 0.6, -0.6, 1.2, -1.2, 2]) {
          const c = Math.cos(turnBy), s = Math.sin(turnBy);
          const ux = (ax * c - az * s) / ad, uz = (ax * s + az * c) / ad;
          const tx = b.x + ux * 3.2, tz = b.z + uz * 3.2;
          if (f.open(tx, tz, 1.4)) {
            this.plan(b, tx, tz, true);
            b.hx = tx;
            b.hz = tz;
            // A visitor runs for another burrow, and down it.
            if (this.visit) b.stay = Math.min(b.stay, 0.5);
            break;
          }
        }
      }
      b.alert = ease(b.alert, (threat.d < 3.8 || b.peek > 0) && b.hop < 0 ? 1 : 0, 3, dt);
      b.peek = Math.max(0, b.peek - dt);
      if (b.hop >= 0) {
        b.hop += dt / b.dur;
        const u = Math.min(1, b.hop);
        b.x = b.fx + (b.nx - b.fx) * u;
        b.z = b.fz + (b.nz - b.fz) * u;
        b.y = f.h(b.x, b.z);
        if (b.hop >= 1 + (b.fast ? 0.15 : 0.45)) {
          b.hops--;
          if (b.hops > 0) this.nextHop(b);
          else {
            b.hop = -1;
            b.wait = (b.fast ? 3 : 2) + f.rnd() * 5;
          }
        }
      } else if (this.visit && b.stay <= 0) {
        // Time to go: hop home to the burrow, then down it.
        if (!b.sink && Math.hypot(b.x - b.hx, b.z - b.hz) > 0.4 && b.stay > -6) this.plan(b, b.hx, b.hz, false);
        else b.sink = true;
      } else {
        b.wait -= dt;
        if (b.wait <= 0) {
          // Wander about home (drifting home again after a fright).
          const back = Math.hypot(b.x - b.hx, b.z - b.hz) > 3;
          const p = f.spot(back ? b.hx : b.x, back ? b.hz : b.z, back ? 1 : 2.2, 1.6, 10);
          if (p) this.plan(b, p.x, p.z, false);
          else b.wait = 1 + f.rnd() * 2;
        }
        // Glances about, a whisker of a nose twitch, the odd groom.
        b.glance -= dt;
        if (b.glance <= 0) {
          b.glance = 1.2 + f.rnd() * 3;
          b.lookGoal = (f.rnd() - 0.5) * 1.2;
          if (f.rnd() < 0.25) b.groom = 1.4;
          if (f.rnd() < 0.5) b.flick = 1;
        }
        b.groom = Math.max(0, b.groom - dt);
        b.flick = Math.max(0, b.flick - dt * 3);
      }
      if (this.visit) {
        b.stay -= dt;
        b.rise = b.sink ? b.rise - dt / 0.4 : Math.min(1, b.rise + dt / 0.5);
        if (b.sink && b.rise <= 0) {
          b.out = false;
          b.away = AWAY[0] + f.rnd() * (AWAY[1] - AWAY[0]);
          this.herd.hide(i);
          return;
        }
      }
      // Looks at a Driftling nearby; peeks left and right just out of the burrow; else glances about.
      const goal = b.alert > 0.3 && threat.d < 3.8 ? clamp(angleTo(b.yaw, Math.atan2(threat.x - b.x, threat.z - b.z)), -1, 1) : b.peek > 0 ? Math.sin(t * 2.4 + b.seed) * 0.9 : b.lookGoal;
      b.look = ease(b.look, goal, 5, dt);
      this.write(i, t);
    });
  }

  private write(i: number, t: number) {
    const b = this.bunnies[i]!;
    const h = this.herd;
    if (b.hop >= 0 && b.hop < 1) {
      const u = b.hop, arc = Math.sin(Math.PI * u);
      const hgt = (b.fast ? 0.2 : 0.13) * arc;
      h.place(i, b.x, b.y + hgt, b.z, b.s, b.yaw, -0.32 * Math.sin(TAU * u) * 0.9, 0);
      h.pose(i, 0.15 * Math.sin(TAU * u), 0, 0, 0.95 * arc, 0, 0.3 * arc, 0.25 * arc, 0.14 * arc - (u > 0.85 ? (u - 0.85) * 0.9 : 0));
      return;
    }
    const land = b.hop >= 1 ? Math.max(0, 1 - (b.hop - 1) * 6) : 0;
    const sitUp = b.alert;
    const groom = b.groom > 0 ? Math.sin(Math.min(1, b.groom / 1.4) * Math.PI) : 0;
    const twitch = Math.sin(t * 21 + b.seed) * 0.035 * (1 - groom);
    // Coming up out of its burrow (or going down it): lower in the ground, a stretch as it pops up.
    const r = b.rise, down = (1 - r) * 0.32 * b.s, pop = Math.sin(Math.PI * r) * 0.12;
    h.place(i, b.x, b.y - down, b.z, b.s * (0.6 + 0.4 * r), b.yaw, -0.42 * sitUp, 0);
    h.pose(i, 0.38 * sitUp + 0.55 * groom + twitch, b.look * (1 - groom), 0, -0.15 * sitUp, Math.sin(t * 2 + b.seed) * 0.15, 0.1 * b.flick,
      0.08 * Math.sin(t * 0.8 + b.seed) + 0.35 * b.flick * Math.sin(t * 30) - 0.1 * sitUp, 0.06 * sitUp - 0.08 * land + 0.012 * Math.sin(t * 2.6 + b.seed) + pop);
  }
}

// ─── Walkers ─────────────────────────────────────────────────────────────────

/** How a kind of walker goes about: its pace and gait, how it idles, and what it does when startled. */
export interface WalkStyle {
  speed: number;
  turn: number;
  /** Strides per unit walked, leg swing, body bob. */
  stride: number;
  swing: number;
  bob: number;
  idle: "peck" | "snuffle" | "still";
  /** Run off (flapping, for birds), curl up into a ball, scuttle away. */
  startle: "run" | "curl" | "scurry";
  /** Startled within this distance. */
  near: number;
  /** How far it roams from home. */
  roam: number;
  /** Folded wings (aux) when walking: birds. */
  folded?: number;
  scale: [number, number];
  /** A slow glow pulse (the crystal beetles' shells), else 1. */
  pulse?: boolean;
  /** Walks sideways, claws up when startled (crabs). */
  sideways?: boolean;
}

export const CHICKEN: WalkStyle = { speed: 0.32, turn: 3, stride: 9, swing: 0.55, bob: 0.012, idle: "peck", startle: "run", near: 1.6, roam: 2.2, folded: 1.45, scale: [0.9, 1.1] };
export const HEDGEHOG: WalkStyle = { speed: 0.22, turn: 2.5, stride: 18, swing: 0.6, bob: 0.004, idle: "snuffle", startle: "curl", near: 1.8, roam: 2.6, scale: [0.95, 1.2] };
export const BEETLE: WalkStyle = { speed: 0.11, turn: 2.5, stride: 40, swing: 0.45, bob: 0.002, idle: "still", startle: "scurry", near: 1.4, roam: 1.8, scale: [0.9, 1.3], pulse: true };
export const CRAB: WalkStyle = { speed: 0.3, turn: 4, stride: 34, swing: 0.5, bob: 0.003, idle: "still", startle: "scurry", near: 1.7, roam: 2.4, scale: [0.85, 1.2], sideways: true };

/**
 * Things that potter about on foot (chickens, hedgehogs, crystal beetles, crabs): wander their
 * patch with a proper gait, stop to peck or snuffle, and when a Driftling comes close run off
 * flapping, curl up into a spiky ball, or scuttle away, as befits them.
 */
export class Walkers implements Life {
  private ones: {
    x: number; z: number; y: number; yaw: number; hx: number; hz: number; tx: number; tz: number;
    walking: boolean; wait: number; phase: number; peck: number; pecks: number; react: number; fleeing: number; s: number; seed: number; look: number;
  }[] = [];

  constructor(private herd: Herd, private f: Field, homes: { x: number; z: number }[], colours: Color[], private st: WalkStyle) {
    homes.forEach((p, i) => {
      this.ones.push({ x: p.x, z: p.z, y: f.h(p.x, p.z), yaw: f.rnd() * TAU, hx: p.x, hz: p.z, tx: p.x, tz: p.z, walking: false, wait: f.rnd() * 3, phase: f.rnd() * 10,
        peck: 0, pecks: 0, react: 0, fleeing: 0, s: st.scale[0] + f.rnd() * (st.scale[1] - st.scale[0]), seed: f.rnd() * 100, look: 0 });
      herd.tint(i, colours[i % colours.length]!);
      this.write(i, 0);
    });
  }

  settle(seen: Seen) {
    this.ones.forEach((w, i) => {
      if (!misplaced(this.f, seen, i, w.x, w.y, w.z)) return;
      const p = this.f.inView(seen, 1.6) ?? (crowded(this.f, w.x, w.z) ? this.f.anywhere(1.6) : null);
      if (!p) return;
      w.x = w.hx = w.tx = p.x;
      w.z = w.hz = w.tz = p.z;
      w.y = this.f.h(p.x, p.z);
      w.walking = false;
      this.write(i, 0);
    });
  }

  update(t: number, dt: number) {
    const f = this.f, st = this.st;
    this.ones.forEach((w, i) => {
      f.threat(w.x, w.y, w.z, threat);
      const scared = threat.d < st.near;
      if (st.startle === "run" || st.startle === "scurry") {
        if (scared && w.fleeing <= 0) {
          const ax = w.x - threat.x, az = w.z - threat.z, ad = Math.hypot(ax, az) || 1;
          for (const k of [0, 0.7, -0.7, 1.4, -1.4]) {
            const tx = w.x + ((ax * Math.cos(k) - az * Math.sin(k)) / ad) * 2.4, tz = w.z + ((ax * Math.sin(k) + az * Math.cos(k)) / ad) * 2.4;
            if (f.open(tx, tz, 1.3)) {
              w.tx = tx;
              w.tz = tz;
              w.walking = true;
              w.fleeing = 2.2;
              break;
            }
          }
        }
      } else {
        // Curl up while a Driftling is near, and a moment after.
        w.react = scared ? Math.min(1, w.react + dt * 3) : w.react > 0 ? Math.max(0, w.react - dt * 0.5) : 0;
      }
      w.fleeing = Math.max(0, w.fleeing - dt);
      const held = st.startle === "curl" && w.react > 0;
      if (w.walking && !held) {
        const dx = w.tx - w.x, dz = w.tz - w.z, d = Math.hypot(dx, dz);
        w.yaw = turn(w.yaw, Math.atan2(dx, dz), st.turn * (w.fleeing > 0 ? 2.5 : 1) * dt);
        const facing = Math.cos(angleTo(w.yaw, Math.atan2(dx, dz)));
        const v = st.speed * (w.fleeing > 0 ? (st.startle === "run" ? 3.2 : 3.8) : 1) * Math.max(0, facing);
        const nx = w.x + Math.sin(w.yaw) * v * dt, nz = w.z + Math.cos(w.yaw) * v * dt;
        if (f.open(nx, nz, 1.0) || w.fleeing > 0 && f.land(nx, nz) && f.pathDist(nx, nz) > 0.8) {
          w.x = nx;
          w.z = nz;
          w.phase += v * dt * st.stride;
        } else w.walking = false;
        if (d < 0.08) {
          w.walking = false;
          w.wait = 1.5 + f.rnd() * 4;
          w.pecks = st.idle === "peck" ? 2 + Math.floor(f.rnd() * 4) : 0;
        }
        w.y = f.h(w.x, w.z);
      } else if (!held) {
        w.wait -= dt;
        if (w.wait <= 0) {
          const back = Math.hypot(w.x - w.hx, w.z - w.hz) > st.roam * 1.5;
          const p = f.spot(back ? w.hx : w.x, back ? w.hz : w.z, back ? 0.8 : st.roam, 1.3, 10);
          if (p) {
            w.tx = p.x;
            w.tz = p.z;
            w.walking = true;
          } else w.wait = 1 + f.rnd() * 2;
        }
        // Pecks: a quick dip of the head, a few at a time.
        if (w.pecks > 0) {
          w.peck += dt * 5;
          if (w.peck >= 1) {
            w.peck = 0;
            w.pecks--;
            if (w.pecks === 0) w.pecks = f.rnd() < 0.4 ? 2 + Math.floor(f.rnd() * 3) : 0;
          }
        } else if (st.idle === "peck" && f.rnd() < dt * 0.4) w.pecks = 2;
        if (f.rnd() < dt * 0.5) w.look = (f.rnd() - 0.5) * 1.2;
      }
      this.write(i, t);
    });
  }

  private write(i: number, t: number) {
    const w = this.ones[i]!, st = this.st, h = this.herd;
    const gait = w.walking ? Math.sin(w.phase) : 0;
    const bob = w.walking ? Math.abs(Math.sin(w.phase)) * st.bob : 0;
    const r = w.react;
    if (st.pulse) h.glow(i, 0.75 + 0.25 * Math.sin(t * 1.6 + w.seed));
    switch (st.startle) {
      case "run": {
        // A hen: head bobbing with each step, pecking, and wings flapping when she runs.
        const running = w.fleeing > 0;
        const peck = w.pecks > 0 ? Math.sin(Math.min(1, w.peck) * Math.PI) : 0;
        h.place(i, w.x, w.y + bob, w.z, w.s, w.yaw, peck * 0.25 + (running ? -0.1 : 0), 0);
        h.pose(i, 0.9 * peck + (w.walking ? Math.sin(w.phase * 2) * 0.12 : 0) - (running ? 0.3 : 0), w.walking ? 0 : w.look * (1 - peck), running ? 0.4 + Math.sin(t * 30) * 0.7 : 0,
          gait * st.swing, Math.sin(t * 1.3 + w.seed) * 0.08, 0, running ? 0.5 : st.folded ?? 0, 0);
        break;
      }
      case "curl":
        // A hedgehog snuffling about, or rolled up tight.
        h.place(i, w.x, w.y + bob, w.z, w.s, w.yaw, 0.55 * r, 0);
        h.pose(i, 0.25 * (1 - r) + Math.sin(t * 13 + w.seed) * 0.06 * (1 - r) + 1.0 * r, Math.sin(t * 3.1 + w.seed) * 0.3 * (1 - r), 0, gait * st.swing - 0.7 * r, 0, 0, 0,
          -0.14 * r + 0.015 * Math.sin(t * 3 + w.seed));
        break;
      default:
        if (st.sideways) {
          // A crab scuttling sideways, claws up and waving when startled, clacking now and then.
          const up = w.fleeing > 0 ? 0.75 + Math.sin(t * 14) * 0.25 : 0.12 + Math.max(0, Math.sin(t * 0.9 + w.seed)) ** 8 * 0.5;
          h.place(i, w.x, w.y + bob, w.z, w.s, w.yaw + Math.PI / 2, 0, 0);
          h.pose(i, 0, 0, 0, gait * st.swing, 0, 0, up, 0);
          break;
        }
        // A beetle trundling, legs in a ripple.
        h.place(i, w.x, w.y + bob, w.z, w.s, w.yaw, 0, 0);
        h.pose(i, Math.sin(t * 2 + w.seed) * 0.1, w.look * 0.4, 0, gait * st.swing, 0, 0, 0, 0);
    }
  }
}

// ─── The sleeping fox ────────────────────────────────────────────────────────

/**
 * A fox curled up asleep in a quiet corner, breathing slow; its ears twitch now and then, and
 * when a Driftling wanders by it lifts its head to watch, then settles back down.
 */
export class Sleepers implements Life {
  private ones: { x: number; y: number; z: number; yaw: number; awake: number; look: number; flick: number; seed: number }[] = [];

  constructor(private herd: Herd, private f: Field, spots: { x: number; z: number; yaw: number }[]) {
    spots.forEach((p, i) => {
      this.ones.push({ x: p.x, y: f.h(p.x, p.z), z: p.z, yaw: p.yaw, awake: 0, look: 0, flick: 0, seed: f.rnd() * 100 });
      herd.place(i, p.x, f.h(p.x, p.z), p.z, 1, p.yaw);
      herd.pose(i, 0, 0, 0, 0);
    });
  }

  settle(seen: Seen) {
    this.ones.forEach((o, i) => {
      if (!misplaced(this.f, seen, i, o.x, o.y, o.z)) return;
      const p = this.f.inView(seen, 2.6) ?? (crowded(this.f, o.x, o.z) ? this.f.anywhere(2.6) : null);
      if (!p) return;
      o.x = p.x;
      o.z = p.z;
      o.y = this.f.h(p.x, p.z);
      this.herd.place(i, o.x, o.y, o.z, 1, o.yaw);
    });
  }

  update(t: number, dt: number) {
    this.ones.forEach((o, i) => {
      this.f.threat(o.x, o.y, o.z, threat);
      o.awake = ease(o.awake, threat.d < 2.8 ? 1 : 0, threat.d < 2.8 ? 2.5 : 0.5, dt);
      o.look = ease(o.look, threat.d < 4 ? clamp(angleTo(o.yaw, Math.atan2(threat.x - o.x, threat.z - o.z)), -0.8, 0.8) : 0, 2, dt);
      if (o.flick <= 0 && this.f.rnd() < dt * 0.15) o.flick = 1;
      o.flick = Math.max(0, o.flick - dt * 2.5);
      const a = o.awake;
      this.herd.pose(i, -0.55 * a, o.look * a, 0, 0, Math.sin(t * 0.5 + o.seed) * 0.05 + a * Math.sin(t * 2.4) * 0.08, 0,
        -0.12 * a + Math.sin(o.flick * Math.PI * 3) * 0.3 * o.flick, 0.03 * Math.sin(t * 1.4 + o.seed) * (1 - a * 0.5));
    });
  }
}

// ─── The watching cat ────────────────────────────────────────────────────────

/**
 * A cat sitting on a roof ridge, a wall or a rock: tail swishing lazily, and its head following
 * whichever Driftling is nearest, as cats do.
 */
export class Watchers implements Life {
  private ones: { x: number; y: number; z: number; yaw: number; look: number; nod: number; goal: number; glance: number; flick: number; seed: number }[] = [];

  constructor(private herd: Herd, private f: Field, spots: { x: number; y: number; z: number; yaw: number }[], colours: Color[]) {
    spots.forEach((p, i) => {
      this.ones.push({ ...p, look: 0, nod: 0, goal: 0, glance: 0, flick: 0, seed: f.rnd() * 100 });
      herd.tint(i, colours[i % colours.length]!);
      herd.place(i, p.x, p.y, p.z, 1, p.yaw);
      herd.pose(i, 0, 0, 0, 0);
    });
  }

  update(t: number, dt: number) {
    for (let i = 0; i < this.ones.length; i++) {
      const o = this.ones[i]!;
      let near = Infinity, nx = 0, ny = 0, nz = 0;
      for (const p of this.f.driftlings) {
        const d = (p.x - o.x) ** 2 + (p.z - o.z) ** 2;
        if (d < near) {
          near = d;
          nx = p.x;
          ny = p.y;
          nz = p.z;
        }
      }
      near = Math.sqrt(near);
      o.glance -= dt;
      if (o.glance <= 0) {
        o.glance = 2 + this.f.rnd() * 4;
        o.goal = (this.f.rnd() - 0.5) * 1.6;
        if (this.f.rnd() < 0.4) o.flick = 1;
      }
      const watching = near < 9;
      const yawGoal = watching ? clamp(angleTo(o.yaw, Math.atan2(nx - o.x, nz - o.z)), -1.1, 1.1) : o.goal;
      const nodGoal = watching ? clamp(Math.atan2(o.y + 0.25 - ny, near), -0.3, 0.7) : 0.05;
      o.look = ease(o.look, yawGoal, 3, dt);
      o.nod = ease(o.nod, nodGoal, 3, dt);
      o.flick = Math.max(0, o.flick - dt * 3);
      this.herd.pose(i, o.nod, o.look, 0, 0, Math.sin(t * 1.1 + o.seed) * 0.45 + Math.sin(t * 2.7 + o.seed) * 0.12, 0, Math.sin(o.flick * 9) * 0.25 * o.flick,
        0.012 * Math.sin(t * 1.5 + o.seed));
    }
  }
}
