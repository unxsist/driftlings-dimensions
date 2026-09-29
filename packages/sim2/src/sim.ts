import { DensityField, Mat, addPlank, carveSphere, cutPlank, icos, isHard, isin, isqrt } from "@lr/field";
import { DENSITY_MAX, GROUND_BLOCKED, GROUND_NONE, density, groundBetween, materialAt, solid, wallNormal } from "./sample";
import { Bodies, BodyKind, BodyState } from "./bodies";
import { FRAMES, FrameMap, dirToLocal, dirToWorld, frameView, upOf } from "./gravity";
import { Cause, LState, type Brush, type Input, type Level2, type QVec, type SimEvent, type Skill } from "./types";

// ─── Tuning (Q10 units; 60 ticks per second) ────────────────────────────────
export const TPS = 60;
/** ~1.15 lemming heights per second, the speed picked at Gate 1. */
export const WALK_SPEED = 20;
const LOOK = 256;
export const STEP_UP = 300;
const SCAN_DOWN = 560;
export const HEAD_LOW = 560;
const HEAD_HIGH = 780;
const GRAVITY = 3;
const FALL_MAX = 110;
const FLOAT_MAX = 16;
/** Lemmings drift down from the sky portal in a bubble at this pace (Q/tick). */
const BUBBLE_MAX = 18;
export const SPLAT_HEIGHT = 5 * 1024;
const BUILD_TICKS = 16;
export const PLANKS = 14;
export const PLANK_RUN = 300;
export const PLANK_RISE = 120;
const DIG_TICKS = 10;
export const DIG_R = 400;
export const DIG_STEP = 100;
const BASH_TICKS = 8;
export const BASH_R = 500;
export const BASH_STEP = 100;
export const BOMB_FUSE = 5 * TPS;
export const BOMB_R = 1536;
const CLIMB_SPEED = 12;
export const BLOCK_R = 360;
const EXIT_TICKS = 30;
const SHRUG_TICKS = 40;
/** After landing, a fall that starts again within this many ticks still counts from the top. */
const LAND_GRACE = 20;
/** Lemmings this close to an exit (Q) head straight for it (unless the level says otherwise). */
const HOME_PULL = 6 * 1024;
const FIRST_SPAWN = 45;

export const FLAG_CLIMBER = 1;
export const FLAG_FLOATER = 2;
/** Riding a bubble down from the sky portal: slow fall, pops on landing, never splats. */
export const FLAG_BUBBLE = 4;
/** Carrying a lantern: spirit structures within its light are solid for everyone. */
export const FLAG_LANTERN = 8;
/** How far a lantern's light makes spirit structures solid (Q, horizontal), and up/down. */
export const LANTERN_R = 4300;
const LANTERN_H = 3200;
/** `count` value marking a BLOCK-state lemming as a signpost. */
export const SIGNPOST = -1;

/** Reasons a skill can't be assigned (see Sim2.whyNot). */
export type AssignBlock = "gone" | "none-left" | "already" | "busy" | "stone" | "solid" | "sideways";

const Q14 = 16384;
const fwdX = (h: number, d: number) => Math.trunc((isin(h) * d) / Q14);
const fwdZ = (h: number, d: number) => Math.trunc((icos(h) * d) / Q14);

/** Heading (0..4095, 0 = +Z, 1024 = +X) of a direction, in integers: an octant search on sin/cos. */
function headingTo(dx: number, dz: number): number {
  if (dx === 0 && dz === 0) return 0;
  // Coarse-to-fine search for the heading whose direction best matches (dx, dz).
  let best = 0, bestDot = -Infinity;
  for (let a = 0; a < 4096; a += 128) {
    const d = isin(a) * dx + icos(a) * dz;
    if (d > bestDot) { bestDot = d; best = a; }
  }
  for (let step = 64; step >= 1; step >>= 1) {
    for (const a of [(best - step) & 4095, (best + step) & 4095]) {
      const d = isin(a) * dx + icos(a) * dz;
      if (d > bestDot) { bestDot = d; best = a; }
    }
  }
  return best;
}
/** Q10 → brush units (cell16: one 0.25-unit cell = 16). */
const b16 = (q: number) => q >> 4;

export class Lemmings {
  readonly n: number;
  x: Int32Array; y: Int32Array; z: Int32Array;
  heading: Int16Array;
  state: Uint8Array;
  timer: Int32Array;
  vy: Int32Array;
  driftX: Int32Array; driftZ: Int32Array;
  fallStart: Int32Array;
  flags: Uint8Array;
  fuse: Int16Array;
  count: Int16Array;
  speed: Uint8Array;
  cause: Uint8Array;
  /** The way it's actually facing: its heading plus a meander. */
  face: Int16Array;
  /** Personality (see Pers). */
  pers: Uint8Array;
  /** Ticks left standing still (dawdling, sniffing). */
  pause: Int16Array;
  /** Bitmask: curiosities (bits 0–15) and forks (bits 16–30) already visited. */
  seen: Int32Array;
  /** Ticks since landing still counted as part of that fall (a tumble down a rough cliff). */
  landT: Uint8Array;
  /** Which way is down for this lemming (a gravity frame, see gravity.ts; 0 = normal). */
  grav: Uint8Array;
  constructor(n: number) {
    this.n = n;
    this.x = new Int32Array(n); this.y = new Int32Array(n); this.z = new Int32Array(n);
    this.heading = new Int16Array(n);
    this.state = new Uint8Array(n);
    this.timer = new Int32Array(n);
    this.vy = new Int32Array(n);
    this.driftX = new Int32Array(n); this.driftZ = new Int32Array(n);
    this.fallStart = new Int32Array(n);
    this.flags = new Uint8Array(n);
    this.fuse = new Int16Array(n).fill(-1);
    this.count = new Int16Array(n);
    this.speed = new Uint8Array(n);
    this.cause = new Uint8Array(n);
    this.face = new Int16Array(n);
    this.pers = new Uint8Array(n);
    this.pause = new Int16Array(n);
    this.seen = new Int32Array(n);
    this.landT = new Uint8Array(n);
    this.grav = new Uint8Array(n);
  }
  clone(): Lemmings {
    const c = new Lemmings(this.n);
    for (const k of FIELDS) (c[k] as { set(a: ArrayLike<number>): void }).set(this[k]);
    return c;
  }
}
const FIELDS = ["x", "y", "z", "heading", "state", "timer", "vy", "driftX", "driftZ", "fallStart", "flags", "fuse", "count", "speed", "cause", "face", "pers", "pause", "seen", "landT", "grav"] as const;

/** Personalities: how fast, how curious, how often they stop to look around. */
export const enum Pers {
  STEADY = 0,
  BRAVE = 1,
  DAWDLER = 2,
  SNIFFER = 3,
}

/** Integer hash of three ints: every engine gives the same answer (Math.imul is exact). */
export function h32(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b + 0x632be5ab) | 0, 0xc2b2ae35) ^ Math.imul((c + 0x27d4eb2f) | 0, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Hedgehogs and other passers-by (world events), deterministic from the run's seed. */
class Critters {
  x: Int32Array; z: Int32Array; on: Uint8Array; next: Int32Array; t: Int32Array; cycle: Int32Array;
  constructor(n: number) {
    this.x = new Int32Array(n); this.z = new Int32Array(n); this.on = new Uint8Array(n);
    this.next = new Int32Array(n); this.t = new Int32Array(n); this.cycle = new Int32Array(n);
  }
  clone(): Critters {
    const c = new Critters(this.x.length);
    c.x.set(this.x); c.z.set(this.z); c.on.set(this.on); c.next.set(this.next); c.t.set(this.t); c.cycle.set(this.cycle);
    return c;
  }
}

export interface Stats {
  spawned: number;
  saved: number;
  dead: number;
  skillsUsed: number;
  exitTicks: number[];
}

export interface Snapshot {
  tick: number;
  field: DensityField;
  lem: Lemmings;
  skills: Partial<Record<Skill, number>>;
  stats: Stats;
  nuked: boolean;
  finished: boolean;
  bodies: Bodies;
  spirit: DensityField | null;
  critters: Critters;
  gust: { left: number; next: number };
}

/**
 * Deterministic continuous Lemmings on a smooth density field. Lemmings walk in straight
 * lines over curved ground, slide along grazing walls, turn around at head-on ones, and
 * reshape the terrain with integer brushes that the renderer replays identically.
 */
export class Sim2 {
  readonly level: Level2;
  field: DensityField;
  /** Spirit structures (levels with `spirit`): solid only in a lantern's light. Never edited. */
  readonly spirit: DensityField | null;
  /** Lantern positions this tick (x, y, z triples), read by the terrain overlay. */
  private lanterns: number[] = [];
  lem: Lemmings;
  bodies: Bodies;
  /** The run's seed: every attempt meanders differently; the same seed replays exactly. */
  readonly seed: number;
  critters: Critters;
  /** Gust: ticks left and when the next one comes. */
  gust = { left: 0, next: 0 };
  tick = 0;
  skills: Partial<Record<Skill, number>>;
  stats: Stats = { spawned: 0, saved: 0, dead: 0, skillsUsed: 0, exitTicks: [] };
  nuked = false;
  finished = false;
  events: SimEvent[] = [];
  private inputs: Input[] = [];

  constructor(level: Level2, field: DensityField, spirit: DensityField | null = null, seed = 1) {
    this.seed = seed >>> 0;
    this.critters = new Critters(level.critters?.length ?? 0);
    (level.critters ?? []).forEach((c, k) => (this.critters.next[k] = 600 + (h32(this.seed, 900 + k, 0) % Math.max(1, c.every[1] - c.every[0]))));
    if (level.gusts) this.gust.next = level.gusts.every[0] + (h32(this.seed, 800, 0) % Math.max(1, level.gusts.every[1] - level.gusts.every[0]));
    this.level = level;
    this.field = field;
    if (level.spirit && !spirit) throw new Error(`Level ${level.id} needs its spirit terrain`);
    this.spirit = level.spirit ? spirit : null;
    this.lem = new Lemmings(level.lemmings);
    this.skills = { ...level.skills };
    this.bodies = new Bodies(level.bodies ?? []);
    this.attachBodies();
  }

  /** The terrain lemming i walks (one world: bodies and lit spirit join it via the overlay). */
  fieldOf(_i: number): DensityField {
    return this.frame ? this.views[this.frame]! : this.field;
  }

  /** The gravity frame lemming i is being updated in (0 = the world as it is). */
  private frame = 0;
  private views = FRAMES.map((_, g) => frameView(g, () => this.field));
  private get frames() {
    return new FrameMap([this.field.nx, this.field.ny, this.field.nz]);
  }

  /** Where the lanterns are this tick (x, y, z triples, Q), for the renderer's glow too. */
  get lanternSpots(): readonly number[] {
    return this.lanterns;
  }

  /** Spirit density at a point: its structure where a lantern lights it, else nothing. */
  private spiritDensity = (x: number, y: number, z: number): number => {
    const sp = this.spirit!, Ls = this.lanterns;
    for (let k = 0; k < Ls.length; k += 3) {
      const dx = x - Ls[k]!, dy = y - Ls[k + 1]!, dz = z - Ls[k + 2]!;
      if (dx * dx + dz * dz < LANTERN_R * LANTERN_R && dy < LANTERN_H && dy > -LANTERN_H) return density(sp, x, y, z);
    }
    return -DENSITY_MAX;
  };

  private refreshLanterns() {
    const L = this.lem, out: number[] = [];
    for (let i = 0; i < this.stats.spawned; i++) {
      const s = L.state[i]!;
      if ((L.flags[i]! & FLAG_LANTERN) === 0 || s === LState.DEAD || s === LState.SAVED || s === LState.EXITING) continue;
      out.push(L.x[i]!, L.y[i]! + 600, L.z[i]!);
    }
    this.lanterns = out;
  }

  /** Bodies and lit spirit structures join the terrain through the field's overlay. */
  private attachBodies() {
    const bodies = this.bodies.n ? this.bodies.density : null;
    const spirit = this.spirit ? this.spiritDensity : null;
    this.field.overlay = bodies && spirit ? (x, y, z) => Math.max(bodies(x, y, z), spirit(x, y, z)) : bodies ?? spirit;
  }

  get alive(): number {
    return this.stats.spawned - this.stats.saved - this.stats.dead;
  }

  /** Lemmings still in play, not counting blockers/signposts that will never leave. */
  active(): number {
    let n = 0;
    const L = this.lem;
    for (let i = 0; i < this.stats.spawned; i++) {
      const s = L.state[i]!;
      if (s !== LState.DEAD && s !== LState.SAVED && (s !== LState.BLOCK || L.fuse[i]! >= 0)) n++;
    }
    return n;
  }

  push(inp: Input) {
    this.inputs.push(inp);
  }

  canAssign(i: number, skill: Skill): boolean {
    return this.whyNot(i, skill) === null;
  }

  /** Why `skill` can't be given to lemming i right now, or null when it can. */
  whyNot(i: number, skill: Skill): AssignBlock | null {
    if (i < 0 || i >= this.stats.spawned) return "gone";
    const L = this.lem;
    const s = L.state[i]!;
    if (s === LState.DEAD || s === LState.SAVED || s === LState.EXITING) return "gone";
    // What the lemming is doing explains more than an empty shelf, so it goes first.
    const r = this.stateBlock(i, skill, s);
    return r ?? ((this.skills[skill] ?? 0) <= 0 ? "none-left" : null);
  }

  private stateBlock(i: number, skill: Skill, s: number): AssignBlock | null {
    const L = this.lem;
    // Tools that shape the ground only work with your feet on the ground the right way up.
    if (L.grav[i] && (skill === "builder" || skill === "basher" || skill === "digger")) return "sideways";
    switch (skill) {
      case "climber": return (L.flags[i]! & FLAG_CLIMBER) === 0 ? null : "already";
      case "floater": return (L.flags[i]! & FLAG_FLOATER) === 0 ? null : "already";
      case "bomber": return L.fuse[i]! < 0 ? null : "already";
      case "blocker":
      case "turner": return s === LState.WALK ? null : s === LState.BLOCK ? "already" : "busy";
      case "builder": return s === LState.WALK || s === LState.BASH || s === LState.DIG || s === LState.SHRUG ? null : s === LState.BUILD ? "already" : "busy";
      case "basher": return s === LState.WALK || s === LState.BUILD || s === LState.DIG || s === LState.SHRUG ? null : s === LState.BASH ? "already" : "busy";
      case "digger":
        if (!(s === LState.WALK || s === LState.BUILD || s === LState.BASH || s === LState.SHRUG)) return s === LState.DIG ? "already" : "busy";
        // Refuse rather than waste the skill on an instant shrug.
        return isHard(materialAt(this.fieldOf(i), L.x[i]!, L.y[i]! - 120, L.z[i]!)) ? "stone" : null;
      case "lantern":
        return (L.flags[i]! & FLAG_LANTERN) !== 0 ? "already" : null;
    }
  }

  step(): SimEvent[] {
    this.events = [];
    if (this.finished) return this.events;
    if (this.inputs.length) {
      const now = this.inputs.filter((i) => i.tick <= this.tick);
      this.inputs = this.inputs.filter((i) => i.tick > this.tick);
      for (const inp of now) this.apply(inp);
    }
    this.spawn();
    this.worldEvents();
    if (this.spirit) this.refreshLanterns();
    const L = this.lem;
    if (this.bodies.n) this.stepBodies();
    for (let i = 0; i < this.stats.spawned; i++) {
      const s = L.state[i]!;
      if (s === LState.DEAD || s === LState.SAVED) continue;
      this.update(i);
      const s2 = L.state[i]!;
      if (s2 !== LState.DEAD && s2 !== LState.SAVED && s2 !== LState.EXITING) this.checkWorld(i);
    }
    this.tick++;
    const allOut = this.stats.spawned === this.level.lemmings || this.nuked;
    if ((allOut && this.active() === 0) || this.tick >= this.level.timeLimit) this.finished = true;
    return this.events;
  }

  snapshot(): Snapshot {
    return { tick: this.tick, field: this.field.clone(), spirit: this.spirit, critters: this.critters.clone(), gust: { ...this.gust }, lem: this.lem.clone(), bodies: this.bodies.clone(), skills: { ...this.skills }, stats: { ...this.stats, exitTicks: [...this.stats.exitTicks] }, nuked: this.nuked, finished: this.finished };
  }

  restore(s: Snapshot) {
    this.tick = s.tick;
    this.field = s.field.clone();
    this.critters = s.critters.clone();
    this.gust = { ...s.gust };
    this.lem = s.lem.clone();
    this.bodies = s.bodies.clone();
    this.attachBodies();
    this.skills = { ...s.skills };
    this.stats = { ...s.stats, exitTicks: [...s.stats.exitTicks] };
    this.nuked = s.nuked;
    this.finished = s.finished;
    this.inputs = [];
  }

  /** FNV-1a over lemming state (and optionally the full terrain). */
  hash(withField = true): number {
    let h = 0x811c9dc5;
    const mix = (v: number) => {
      h = Math.imul(h ^ (v & 0xffff), 0x01000193);
      h = Math.imul(h ^ ((v >>> 16) & 0xffff), 0x01000193);
    };
    const L = this.lem;
    for (let i = 0; i < this.stats.spawned; i++) {
      mix(L.x[i]!); mix(L.y[i]!); mix(L.z[i]!);
      mix(L.heading[i]! | (L.state[i]! << 12));
      mix(L.timer[i]!); mix(L.vy[i]!); mix(L.fuse[i]!); mix(L.count[i]!); mix(L.grav[i]!);
    }
    mix(this.tick); mix(this.stats.saved); mix(this.stats.dead);
    this.bodies.mix(mix);
    if (withField) mix(this.field.hash());
    return h >>> 0;
  }

  // ─── internals ─────────────────────────────────────────────────────────────

  /** Hedgehogs wandering across, gusts of wind: little things that happen on their own. */
  private worldEvents() {
    const lv = this.level, C = this.critters;
    (lv.critters ?? []).forEach((c, k) => {
      if (!C.on[k]) {
        if (this.tick < C.next[k]!) return;
        C.on[k] = 1;
        C.t[k] = 0;
        C.x[k] = c.a[0];
        C.z[k] = c.a[2];
        this.emit({ t: "critter", k, on: true });
        return;
      }
      C.t[k] = C.t[k]! + 1;
      const dx = c.b[0] - c.a[0], dz = c.b[2] - c.a[2];
      const len = isqrt(dx * dx + dz * dz) || 1;
      const travelled = C.t[k]! * c.speed;
      if (travelled >= len) {
        C.on[k] = 0;
        C.cycle[k] = C.cycle[k]! + 1;
        C.next[k] = this.tick + c.every[0] + (h32(this.seed, 900 + k, C.cycle[k]!) % Math.max(1, c.every[1] - c.every[0]));
        this.emit({ t: "critter", k, on: false });
        return;
      }
      C.x[k] = c.a[0] + Math.trunc((dx * travelled) / len);
      C.z[k] = c.a[2] + Math.trunc((dz * travelled) / len);
    });
    const g = lv.gusts;
    if (g) {
      if (this.gust.left > 0) {
        this.gust.left--;
        if (this.gust.left === 0) this.emit({ t: "gust", on: false, dir: g.dir });
        const L = this.lem;
        for (let i = 0; i < this.stats.spawned; i++) {
          if (L.state[i] !== LState.FALL) continue;
          // Floaters and bubbles catch the wind; plain fallers barely.
          const light = (L.flags[i]! & (FLAG_FLOATER | FLAG_BUBBLE)) !== 0;
          const push = light ? g.strength : g.strength >> 3;
          L.driftX[i] = Math.max(-40, Math.min(40, L.driftX[i]! + Math.trunc((isin(g.dir) * push) / 16384)));
          L.driftZ[i] = Math.max(-40, Math.min(40, L.driftZ[i]! + Math.trunc((icos(g.dir) * push) / 16384)));
        }
      } else if (this.tick >= this.gust.next) {
        this.gust.left = g.length;
        this.gust.next = this.tick + g.length + g.every[0] + (h32(this.seed, 801, this.tick) % Math.max(1, g.every[1] - g.every[0]));
        this.emit({ t: "gust", on: true, dir: g.dir });
      }
    }
  }

  private stepBodies() {
    const L = this.lem, B = this.bodies;
    const hits = B.step(this.field, (visit) => {
      for (let i = 0; i < this.stats.spawned; i++) {
        const s = L.state[i]!;
        if (s === LState.DEAD || s === LState.SAVED || s === LState.EXITING || s === LState.FALL || s === LState.CLIMB) continue;
        visit(L.x[i]!, L.y[i]!, L.z[i]!, (dy) => (L.y[i] = L.y[i]! + dy));
      }
    });
    // The exit swallows any boulder or log that rolls into it.
    for (let b = 0; b < B.n; b++) {
      if (B.state[b]! >= BodyState.GONE || (B.kind[b] !== BodyKind.BOULDER && B.kind[b] !== BodyKind.LOG)) continue;
      for (const e of this.level.exits) {
        const dx = B.x(b) - e.pos[0], dy = B.y(b) - e.pos[1], dz = B.z(b) - e.pos[2], rr = e.radius + B.r[b]!;
        if (dx * dx + dz * dz < rr * rr && dy > -1200 && dy < 2000) {
          B.state[b] = BodyState.GONE;
          hits.push({ body: b, pos: [e.pos[0], e.pos[1], e.pos[2]], strength: 0, kind: "swallow" });
        }
      }
    }
    for (const hit of hits) {
      if (hit.kind === "smash") {
        // A hurtling boulder bursts through crumble (and any soil in the way).
        // A flat-floored breach from the boulder's underside up past its top, a little wider.
        const i = hit.body, r = B.r[i]!, vx = B.vx[i]!, vz = B.vz[i]!, len = isqrt(vx * vx + vz * vz) || 1;
        this.brush(-1, { op: "cut", x: b16(hit.pos[0]), y: b16(B.y(i) + 150), z: b16(hit.pos[2]), fx: Math.trunc((vx * Q14) / len), fz: Math.trunc((vz * Q14) / len), hl: b16(r + 450), hw: b16(r + 650), hh: b16(r + 150), smash: 1 });
      }
      if (hit.kind === "settle") {
        const i = hit.body;
        if (B.kind[i] === BodyKind.LOG) {
          // A wedged log: a wooden fill flush with its top, a little wider to close the gaps.
          const ax = isin(B.axis[i]!), az = icos(B.axis[i]!);
          this.brush(-1, { op: "plank", x: b16(B.x(i)), y: b16(B.y(i)), z: b16(B.z(i)), fx: ax, fz: az, hl: b16(B.len[i]!), hw: b16(B.r[i]! + 200), hh: b16(B.r[i]!), mat: Mat.WOOD });
        } else {
          // A block that lands becomes terrain (and can be dug like any other).
          this.brush(-1, { op: "plank", x: b16(B.x(i)), y: b16(B.y(i)), z: b16(B.z(i)), fx: Q14, fz: 0, hl: b16(B.hx[i]!), hw: b16(B.hz[i]!), hh: b16(B.hy[i]!), mat: B.mat[i]! });
        }
      }
      this.emit({ t: "body", hit });
    }
    for (let i = 0; i < this.stats.spawned; i++) {
      const s = L.state[i]!;
      if (s === LState.DEAD || s === LState.SAVED || s === LState.EXITING) continue;
      if (B.crushes(L.x[i]!, L.y[i]!, L.z[i]!) >= 0) this.kill(i, Cause.CRUSHED);
    }
  }

  private emit(e: SimEvent) {
    this.events.push(e);
  }

  private brush(id: number, b: Brush) {
    const f = this.field;
    if (b.op === "sphere") carveSphere(f, b.x, b.y, b.z, b.r, b.rough, b.smash === 1);
    else if (b.op === "cut") cutPlank(f, b.x, b.y, b.z, b.fx, b.fz, b.hl, b.hw, b.hh, b.smash === 1);
    else addPlank(f, b.x, b.y, b.z, b.fx, b.fz, b.hl, b.hw, b.hh, b.mat ?? Mat.WOOD);
    this.emit({ t: "brush", id, brush: b });
  }

  private apply(inp: Input) {
    const L = this.lem;
    if (inp.kind === "nuke") {
      if (this.nuked) return;
      this.nuked = true;
      for (let i = 0; i < this.stats.spawned; i++) {
        const s = L.state[i]!;
        if (s !== LState.DEAD && s !== LState.SAVED && s !== LState.EXITING && L.fuse[i]! < 0) L.fuse[i] = 60 + ((i * 7) % 30);
      }
      return;
    }
    const { lemming: i, skill } = inp;
    if (!this.canAssign(i, skill)) return;
    this.skills[skill] = (this.skills[skill] ?? 0) - 1;
    this.stats.skillsUsed++;
    this.emit({ t: "assign", id: i, skill });
    switch (skill) {
      case "climber": L.flags[i] = L.flags[i]! | FLAG_CLIMBER; break;
      case "floater": L.flags[i] = L.flags[i]! | FLAG_FLOATER; break;
      case "bomber": L.fuse[i] = BOMB_FUSE; break;
      case "blocker": this.set(i, LState.BLOCK, 1); L.count[i] = 0; break;
      case "turner":
        L.heading[i] = (L.heading[i]! + ((inp.param ?? 1) !== 0 ? 1024 : 3072)) & 4095;
        L.count[i] = SIGNPOST;
        this.set(i, LState.BLOCK, 1);
        this.emit({ t: "turn", id: i });
        break;
      case "builder": L.count[i] = PLANKS; this.set(i, LState.BUILD, 1); break;
      case "basher": this.set(i, LState.BASH, 1); break;
      case "digger": this.set(i, LState.DIG, 1); break;
      case "lantern":
        L.flags[i] = L.flags[i]! | FLAG_LANTERN;
        this.emit({ t: "lantern", id: i });
        break;
    }
  }

  private set(i: number, s: LState, timer: number) {
    this.lem.state[i] = s;
    this.lem.timer[i] = timer;
  }

  private spawn() {
    const lv = this.level;
    if (this.nuked || this.stats.spawned >= lv.lemmings) return;
    const since = this.tick - FIRST_SPAWN;
    if (since < 0 || since % lv.releaseInterval !== 0) return;
    const i = this.stats.spawned++;
    const e = lv.entrances[i % lv.entrances.length]!;
    const L = this.lem;
    L.x[i] = e.pos[0]; L.y[i] = e.pos[1]; L.z[i] = e.pos[2];
    L.heading[i] = e.heading;
    // Personality: mostly steady; some brave (quick), dawdlers (slow, stop to look about),
    // sniffers (drawn to flowers and mushrooms).
    const roll = h32(this.seed, i, 7) % 100;
    const pers = roll < 50 ? Pers.STEADY : roll < 70 ? Pers.BRAVE : roll < 85 ? Pers.DAWDLER : Pers.SNIFFER;
    L.pers[i] = pers;
    L.speed[i] = WALK_SPEED - 1 + (h32(this.seed, i, 8) % 3) + (pers === Pers.BRAVE ? 3 : pers === Pers.DAWDLER ? -3 : 0);
    L.face[i] = e.heading;
    L.state[i] = LState.FALL;
    L.fallStart[i] = e.pos[1];
    L.flags[i] = FLAG_BUBBLE;
    this.emit({ t: "spawn", id: i });
  }

  private kill(i: number, cause: Cause) {
    this.lem.state[i] = LState.DEAD;
    this.lem.cause[i] = cause;
    this.stats.dead++;
    this.emit({ t: "death", id: i, cause });
  }

  private startFall(i: number) {
    const L = this.lem;
    L.state[i] = LState.FALL;
    L.vy[i] = 0;
    // Tumbling off again right after a landing (a ledge on a cliff face) is the same fall.
    if (L.landT[i]! === 0 || L.fallStart[i]! < L.y[i]!) L.fallStart[i] = L.y[i]!;
  }

  private update(i: number) {
    const L = this.lem;
    if (L.landT[i]! > 0) L.landT[i] = L.landT[i]! - 1;
    if (L.fuse[i]! >= 0 && L.state[i] !== LState.EXITING) {
      if (L.fuse[i] === 0) return this.explode(i);
      L.fuse[i] = L.fuse[i]! - 1;
    }
    // Walk, fall and climb in the lemming's own gravity frame.
    const g = L.grav[i]!;
    if (!g) return this.act(i);
    const M = this.frames;
    [L.x[i], L.y[i], L.z[i]] = M.toLocal(g, L.x[i]!, L.y[i]!, L.z[i]!);
    this.frame = g;
    this.act(i);
    this.frame = 0;
    [L.x[i], L.y[i], L.z[i]] = M.toWorld(g, L.x[i]!, L.y[i]!, L.z[i]!);
  }

  private act(i: number) {
    const L = this.lem;
    const s = L.state[i]! as LState;
    // Anything standing on nothing (the ground was dug away) starts to fall.
    if (s === LState.WALK || s === LState.BLOCK || s === LState.SHRUG || s === LState.BUILD || s === LState.BASH) {
      if (groundBetween(this.fieldOf(i), L.x[i]!, L.y[i]! + 64, L.y[i]! - 180, L.z[i]!) === GROUND_NONE) return this.startFall(i);
    }
    switch (s) {
      case LState.WALK: return this.walk(i);
      case LState.FALL: return this.fall(i);
      case LState.CLIMB: return this.climb(i);
      case LState.BUILD: if (--L.timer[i]! <= 0) this.build(i); return;
      case LState.DIG: if (--L.timer[i]! <= 0) this.dig(i); return;
      case LState.BASH: if (--L.timer[i]! <= 0) this.bash(i); return;
      case LState.SHRUG: if (--L.timer[i]! <= 0) this.set(i, LState.WALK, 0); return;
      case LState.EXITING: if (--L.timer[i]! <= 0) L.state[i] = LState.SAVED; return;
      default: return;
    }
  }

  /** Blockers/signposts in front of lemming i: returns true if it turned. */
  private blocked(i: number, nx: number, nz: number): boolean {
    const L = this.lem;
    const h = L.heading[i]!;
    // A hedgehog on the path: turn back politely.
    const C = this.critters;
    for (let k = 0; k < (this.frame ? 0 : C.on.length); k++) {
      if (!C.on[k]) continue;
      const bx = C.x[k]! - nx, bz = C.z[k]! - nz;
      if (bx * bx + bz * bz >= 520 * 520) continue;
      if ((C.x[k]! - L.x[i]!) * isin(h) + (C.z[k]! - L.z[i]!) * icos(h) <= 0) continue;
      L.heading[i] = (h + 2048) & 4095;
      this.emit({ t: "turn", id: i });
      return true;
    }
    for (let j = 0; j < this.stats.spawned; j++) {
      if (j === i || L.state[j] !== LState.BLOCK || L.grav[j] !== L.grav[i]) continue;
      // Blockers in the same gravity: compare in this lemming's frame.
      const [jx, jy, jz] = this.frame ? this.frames.toLocal(this.frame, L.x[j]!, L.y[j]!, L.z[j]!) : [L.x[j]!, L.y[j]!, L.z[j]!];
      const dy = jy - L.y[i]!;
      if (dy > 700 || dy < -700) continue;
      const bx = jx - nx, bz = jz - nz;
      if (bx * bx + bz * bz >= BLOCK_R * BLOCK_R) continue;
      const tx = jx - L.x[i]!, tz = jz - L.z[i]!;
      if (tx * isin(h) + tz * icos(h) <= 0) continue; // moving away from it
      if (L.count[j] === SIGNPOST) {
        if (L.heading[j] === h) continue;
        L.heading[i] = L.heading[j]!;
      } else L.heading[i] = (h + 2048) & 4095;
      this.emit({ t: "turn", id: i });
      return true;
    }
    return false;
  }

  /** Seeded meander around the heading: a smooth drift that changes every couple of seconds. */
  private wobble(i: number): number {
    const L = this.lem;
    const base = this.level.wander ?? 150;
    const A = L.pers[i] === Pers.BRAVE ? (base * 2) / 3 : L.pers[i] === Pers.DAWDLER ? (base * 4) / 3 : base;
    if (A <= 0) return 0;
    const P = 120, t = this.tick + (h32(this.seed, i, 3) % P);
    const seg = Math.floor(t / P), fr = t - seg * P;
    const span = 2 * Math.trunc(A) + 1;
    const v0 = (h32(this.seed, i, 1000 + seg) % span) - Math.trunc(A);
    const v1 = (h32(this.seed, i, 1001 + seg) % span) - Math.trunc(A);
    const sQ = Math.trunc((fr * fr * (3 * P - 2 * fr) * 1024) / (P * P * P));
    return v0 + Math.trunc(((v1 - v0) * sQ) / 1024);
  }

  /** Curiosities pull curious lemmings over for a sniff; forks send each lemming one way. */
  private wander(i: number): number {
    const L = this.lem, lv = this.level;
    const x = L.x[i]!, z = L.z[i]!, h = L.heading[i]!;
    // Level positions seen from this lemming's gravity frame (guides on walls and ceilings
    // say which down they're for, and their headings are in that frame).
    const g = this.frame, M = g ? this.frames : null;
    const loc = (p: QVec) => (M ? M.toLocal(g, p[0], p[1], p[2]) : p);
    let steer = 0;
    (lv.forks ?? []).forEach((fk, k) => {
      if ((fk.down ?? 0) !== g) return;
      const fp = loc(fk.pos);
      const dx = x - fp[0], dz = z - fp[2];
      const bit = k < 15 ? 1 << (16 + k) : 0;
      if (dx * dx + dz * dz > fk.r * fk.r) {
        L.seen[i] = L.seen[i]! & ~bit;
        return;
      }
      const off = (d: number) => Math.abs(((d - L.heading[i]! + 6144) & 4095) - 2048);
      // A real fork decides afresh as each lemming walks in; after that (and for one-way
      // guides) anyone already on one of the ways carries on. Otherwise pick one that doesn't
      // double back (brave ones take the first; the rest by the seed).
      const arriving = fk.dirs.length > 1 && bit !== 0 && (L.seen[i]! & bit) === 0;
      L.seen[i] = L.seen[i]! | bit;
      if (!arriving && fk.dirs.some((d) => off(d) < 300)) return;
      const ok = fk.back ? fk.dirs : fk.dirs.filter((d) => off(d) < 1100);
      if (!ok.length) return;
      const pick = L.pers[i] === Pers.BRAVE ? 0 : h32(this.seed, i, 500 + k + Math.floor(this.tick / 600)) % ok.length;
      L.heading[i] = ok[pick]! & 4095;
    });
    // Home in sight: an exit within a few steps draws them in.
    const reach = lv.homeReach ?? HOME_PULL;
    for (const e of lv.exits) {
      const ep = loc(e.pos);
      const dx = ep[0] - x, dz = ep[2] - z, d2 = dx * dx + dz * dz;
      if (d2 > reach * reach) continue;
      const dy = ep[1] - L.y[i]!;
      if (dy > 1500 || dy < -1500) continue;
      const diff = ((headingTo(dx, dz) - h + 6144) & 4095) - 2048;
      if (diff > -1400 && diff < 1400) {
        // Straighten the heading itself, so they don't wander off again right at the door.
        L.heading[i] = (h + (diff > 160 ? 160 : diff < -160 ? -160 : diff)) & 4095;
        return 0;
      }
    }
    const curious = L.pers[i] === Pers.SNIFFER ? 100 : L.pers[i] === Pers.DAWDLER ? 50 : L.pers[i] === Pers.STEADY ? 25 : 0;
    if (g) return steer;
    (lv.curiosities ?? []).forEach((c, k) => {
      const bit = 1 << k;
      if (k > 15 || L.seen[i]! & bit) return;
      const dx = c.pos[0] - x, dz = c.pos[2] - z, d2 = dx * dx + dz * dz;
      const reach = c.r * 3;
      if (d2 > reach * reach || h32(this.seed, i, 600 + k) % 100 >= curious) return;
      if (d2 < c.r * c.r) {
        L.seen[i] = L.seen[i]! | bit;
        L.pause[i] = 70 + (h32(this.seed, i, 700 + k) % 60);
        this.emit({ t: "sniff", id: i, at: k });
        return;
      }
      // Turn toward it, but only if it's roughly ahead.
      const want = headingTo(dx, dz);
      const diff = ((want - h + 6144) & 4095) - 2048;
      if (diff > -1100 && diff < 1100) steer = diff > 500 ? 500 : diff < -500 ? -500 : diff;
    });
    return steer;
  }

  private walk(i: number) {
    const L = this.lem, f = this.fieldOf(i);
    if (L.timer[i]! > 0) L.timer[i] = L.timer[i]! - 1;
    // Standing still for a moment: looking about, or sniffing something.
    if (L.pause[i]! > 0) {
      L.pause[i] = L.pause[i]! - 1;
      return;
    }
    if (L.pers[i] === Pers.DAWDLER && h32(this.seed, i, 20000 + this.tick) % 420 === 0) {
      L.pause[i] = 50 + (h32(this.seed, i, 30000 + this.tick) % 70);
      return;
    }
    const steer = this.wander(i);
    const face = (L.heading[i]! + this.wobble(i) + steer) & 4095;
    L.face[i] = face;
    const x = L.x[i]!, y = L.y[i]!, z = L.z[i]!, h = face, sp = L.speed[i]!;
    const nx = x + fwdX(h, sp), nz = z + fwdZ(h, sp);
    if (this.blocked(i, nx, nz)) return;
    const lx = x + fwdX(h, LOOK), lz = z + fwdZ(h, LOOK);
    // Leaning on a log rolls it away; the lemming waits a beat and follows.
    if (this.bodies.n && !this.frame && this.bodies.push(lx, y, lz, h, sp)) return;
    const ahead = groundBetween(f, lx, y + STEP_UP, y - SCAN_DOWN, lz);
    if (ahead === GROUND_BLOCKED || solid(f, lx, y + HEAD_LOW, lz) || solid(f, lx, y + HEAD_HIGH, lz)) return this.wall(i, lx, lz);
    const g = groundBetween(f, nx, y + STEP_UP, y - SCAN_DOWN, nz);
    if (g === GROUND_BLOCKED) return this.wall(i, lx, lz);
    L.x[i] = nx;
    L.z[i] = nz;
    if (g === GROUND_NONE) {
      L.driftX[i] = fwdX(h, sp);
      L.driftZ[i] = fwdZ(h, sp);
      return this.startFall(i);
    }
    const dy = g - y;
    L.y[i] = dy > -3 && dy < 3 ? g : y + Math.trunc(dy / 2);
  }

  private wall(i: number, lx: number, lz: number) {
    const L = this.lem;
    if (L.flags[i]! & FLAG_CLIMBER) {
      this.set(i, LState.CLIMB, 0);
      return;
    }
    const h = L.heading[i]!;
    const [gx, gz] = wallNormal(this.fieldOf(i), lx, L.y[i]! + 300, lz);
    const nx = Math.trunc(gx / 65536), nz = Math.trunc(gz / 65536);
    const nl = isqrt(nx * nx + nz * nz);
    const fx = isin(h), fz = icos(h);
    const dot = fx * nx + fz * nz;
    // Grazing a wall: slide along it (steer toward the tangent) instead of turning back.
    if (nl > 0 && Math.abs(dot) * 100 < 60 * Q14 * nl) {
      let tx = -nz, tz = nx;
      if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
      const s = fz * tx - fx * tz >= 0 ? 1 : -1;
      L.heading[i] = (h + s * 96) & 4095;
      return;
    }
    // Turn cooldown: a lemming boxed in on both sides waits instead of flip-flopping every tick.
    if (L.timer[i]! > 0) return;
    // Turn back — bouncing off the way a ball would (head-on: straight back; at an angle:
    // glancing away), with a little seeded wobble, so wanderers zigzag on along a corridor
    // instead of pacing between two walls or into a corner forever.
    let back = (h + 2048) & 4095;
    if (nl > 0) {
      const rx = fx - Math.trunc((2 * dot * nx) / (nl * nl)), rz = fz - Math.trunc((2 * dot * nz) / (nl * nl));
      back = headingTo(rx, rz);
    }
    L.heading[i] = (back + (h32(this.seed, i, 40000 + this.tick) % 161) - 80) & 4095;
    L.timer[i] = 10;
    this.emit({ t: "turn", id: i });
  }

  private fall(i: number) {
    const L = this.lem, f = this.fieldOf(i);
    const floater = (L.flags[i]! & FLAG_FLOATER) !== 0;
    const bubble = (L.flags[i]! & FLAG_BUBBLE) !== 0;
    const vmax = bubble ? BUBBLE_MAX : floater && L.fallStart[i]! - L.y[i]! > 600 ? FLOAT_MAX : FALL_MAX;
    L.vy[i] = Math.min(vmax, L.vy[i]! + GRAVITY);
    let nx = L.x[i]! + L.driftX[i]!, nz = L.z[i]! + L.driftZ[i]!;
    if (solid(f, nx, L.y[i]! + 300, nz)) {
      nx = L.x[i]!; nz = L.z[i]!;
      L.driftX[i] = 0; L.driftZ[i] = 0;
    }
    L.driftX[i] = Math.trunc((L.driftX[i]! * 15) / 16);
    L.driftZ[i] = Math.trunc((L.driftZ[i]! * 15) / 16);
    const ny = L.y[i]! - L.vy[i]!;
    let g = groundBetween(f, nx, L.y[i]! + 64, ny - 1, nz);
    if (g === GROUND_BLOCKED) {
      // Scraping down a cliff face: push off it and keep falling (a fall that grazes the
      // face all the way down still counts from the top). Only wedged solid does it stop.
      const h = L.heading[i]!, px = nx + fwdX(h, 96), pz = nz + fwdZ(h, 96);
      const pg = groundBetween(f, px, L.y[i]! + 64, ny - 1, pz);
      if (pg !== GROUND_BLOCKED) {
        nx = px;
        nz = pz;
        g = pg;
      }
    }
    L.x[i] = nx;
    L.z[i] = nz;
    if (g !== GROUND_NONE) {
      const land = g === GROUND_BLOCKED ? L.y[i]! : g;
      const height = L.fallStart[i]! - land;
      L.y[i] = land;
      L.vy[i] = 0;
      if (bubble) {
        L.flags[i] = L.flags[i]! & ~FLAG_BUBBLE;
        this.emit({ t: "pop", id: i });
      } else if (height > SPLAT_HEIGHT && !floater) return this.kill(i, Cause.SPLAT);
      this.emit({ t: "land", id: i, height });
      L.landT[i] = bubble ? 0 : LAND_GRACE;
      this.set(i, LState.WALK, 0);
      return;
    }
    L.y[i] = ny;
    if (ny < -1024) this.kill(i, Cause.FELL_OUT);
  }

  private climb(i: number) {
    const L = this.lem, f = this.fieldOf(i);
    const h = L.heading[i]!, x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
    if (solid(f, x, y + 1000, z)) {
      L.heading[i] = (h + 2048) & 4095;
      return this.startFall(i);
    }
    const ax = x + fwdX(h, 300), az = z + fwdZ(h, 300);
    if (solid(f, ax, y + 150, az) || solid(f, ax, y + 500, az)) {
      L.y[i] = y + CLIMB_SPEED;
      return;
    }
    L.x[i] = ax;
    L.z[i] = az;
    L.y[i] = y + 150;
    this.set(i, LState.WALK, 0);
  }

  private build(i: number) {
    const L = this.lem, f = this.fieldOf(i);
    const h = L.heading[i]!, x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
    const ax = x + fwdX(h, PLANK_RUN), az = z + fwdZ(h, PLANK_RUN);
    if (L.count[i]! <= 0 || solid(f, ax, y + PLANK_RISE + HEAD_LOW, az) || solid(f, ax, y + PLANK_RISE + 200, az)) {
      L.heading[i] = (h + 2048) & 4095;
      this.set(i, LState.SHRUG, SHRUG_TICKS);
      return;
    }
    const cx = x + fwdX(h, 180), cz = z + fwdZ(h, 180);
    // The terrain slab is thicker and longer than the visible plank so consecutive planks
    // overlap into one solid ramp at the field's 0.25-unit resolution.
    this.brush(i, { op: "plank", x: b16(cx), y: b16(y + PLANK_RISE - 200), z: b16(cz), fx: isin(h), fz: icos(h), hl: b16(380), hw: b16(660), hh: b16(200) });
    this.emit({ t: "plank", id: i, pos: [cx, y + PLANK_RISE, cz], heading: h, rise: PLANK_RISE });
    L.count[i] = L.count[i]! - 1;
    L.x[i] = ax;
    L.z[i] = az;
    L.y[i] = y + PLANK_RISE;
    if (L.count[i]! <= 0) this.set(i, LState.SHRUG, SHRUG_TICKS);
    else L.timer[i] = BUILD_TICKS;
  }

  private dig(i: number) {
    const L = this.lem, f = this.fieldOf(i);
    const x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
    if (isHard(materialAt(f, x, y - 120, z))) {
      this.set(i, LState.SHRUG, SHRUG_TICKS);
      return;
    }
    // Sphere centred above the foot so each scoop only lowers the floor by DIG_STEP.
    this.brush(i, { op: "sphere", x: b16(x), y: b16(y + DIG_R - DIG_STEP), z: b16(z), r: b16(DIG_R), rough: 1 });
    const g = groundBetween(f, x, y + 64, y - 700, z);
    if (g === GROUND_NONE) return this.startFall(i);
    L.y[i] = g === GROUND_BLOCKED ? y - DIG_STEP : g;
    L.timer[i] = DIG_TICKS;
  }

  private bash(i: number) {
    const L = this.lem, f = this.fieldOf(i);
    const h = L.heading[i]!, x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
    const px = x + fwdX(h, 380), pz = z + fwdZ(h, 380);
    const high = solid(f, px, y + 450, pz), low = solid(f, px, y + 200, pz);
    if (!high && !low) {
      // Nothing to bash yet: keep walking toward a wall that's close, otherwise give up.
      const fx2 = x + fwdX(h, 750), fz2 = z + fwdZ(h, 750);
      if (solid(f, fx2, y + 450, fz2) || solid(f, fx2, y + 200, fz2)) {
        const nx = x + fwdX(h, BASH_STEP), nz = z + fwdZ(h, BASH_STEP);
        const g = groundBetween(f, nx, y + STEP_UP, y - 300, nz);
        if (g !== GROUND_NONE && g !== GROUND_BLOCKED) {
          L.x[i] = nx;
          L.z[i] = nz;
          L.y[i] = g;
          L.timer[i] = BASH_TICKS;
          return;
        }
      }
      this.set(i, LState.WALK, 0);
      return;
    }
    if (isHard(materialAt(f, px, high ? y + 450 : y + 200, pz))) {
      L.heading[i] = (h + 2048) & 4095;
      this.set(i, LState.SHRUG, SHRUG_TICKS);
      return;
    }
    this.brush(i, { op: "sphere", x: b16(x + fwdX(h, 260)), y: b16(y + BASH_R - 20), z: b16(z + fwdZ(h, 260)), r: b16(BASH_R), rough: 1 });
    const nx = x + fwdX(h, BASH_STEP), nz = z + fwdZ(h, BASH_STEP);
    const g = groundBetween(f, nx, y + 200, y - 300, nz);
    L.x[i] = nx;
    L.z[i] = nz;
    if (g !== GROUND_NONE && g !== GROUND_BLOCKED) L.y[i] = g;
    L.timer[i] = BASH_TICKS;
  }

  private explode(i: number) {
    const L = this.lem;
    const x = L.x[i]!, y = L.y[i]! + 300, z = L.z[i]!;
    this.brush(i, { op: "sphere", x: b16(x), y: b16(y), z: b16(z), r: b16(BOMB_R), rough: 3 });
    this.emit({ t: "explode", id: i, pos: [x, y, z] });
    this.bodies.blast(x, y, z, BOMB_R);
    this.kill(i, Cause.EXPLODED);
  }

  /** Exits and water. */
  /**
   * A gravity stone takes hold: lemming i's down becomes `g`, and it carries on round the
   * corner. Walking into a wall that becomes the floor, it walks up it; stepping off an edge
   * whose face becomes the floor, it walks down it; otherwise it keeps its direction.
   */
  private turnGravity(i: number, g: number, stone: number) {
    const L = this.lem, g0 = L.grav[i]!;
    const f = dirToWorld(g0, [isin(L.heading[i]!), 0, icos(L.heading[i]!)]);
    const up0 = upOf(g0), up1 = upOf(g);
    const along = f[0] * up1[0] + f[1] * up1[1] + f[2] * up1[2];
    let nf: number[];
    if (along * 100 > 70 * Q14) nf = up0.map((v) => -v * Q14); // walked off an edge: down the face
    else if (along * 100 < -70 * Q14) nf = up0.map((v) => v * Q14); // walked into a wall: up it
    else nf = f.map((v, k) => v - along * up1[k]!);
    const l = dirToLocal(g, nf);
    L.grav[i] = g;
    L.heading[i] = headingTo(l[0], l[2]);
    L.face[i] = L.heading[i]!;
    L.state[i] = LState.FALL;
    L.vy[i] = 0;
    L.driftX[i] = 0;
    L.driftZ[i] = 0;
    L.landT[i] = 0;
    L.fallStart[i] = this.frames.toLocal(g, L.x[i]!, L.y[i]!, L.z[i]!)[1];
    this.emit({ t: "gravity", id: i, down: g, stone });
  }

  private checkWorld(i: number) {
    const L = this.lem;
    const x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
    const stones = this.level.gravityStones;
    if (stones && (L.state[i] === LState.WALK || L.state[i] === LState.FALL)) {
      for (let k = 0; k < stones.length; k++) {
        const st = stones[k]!;
        if (L.grav[i] === st.down) continue;
        const dx = x - st.pos[0], dy = y - st.pos[1], dz = z - st.pos[2];
        if (dx < st.half[0] && -dx < st.half[0] && dy < st.half[1] && -dy < st.half[1] && dz < st.half[2] && -dz < st.half[2]) {
          this.turnGravity(i, st.down, k);
          break;
        }
      }
    }
    for (const e of this.level.exits) {
      const dx = x - e.pos[0], dy = y - e.pos[1], dz = z - e.pos[2];
      if (dx * dx + dz * dz < e.radius * e.radius && dy > -900 && dy < 900) {
        this.set(i, LState.EXITING, EXIT_TICKS);
        L.fuse[i] = -1;
        this.stats.saved++;
        this.stats.exitTicks.push(this.tick);
        this.emit({ t: "saved", id: i, tick: this.tick });
        return;
      }
    }
    for (const w of this.level.water) {
      if (y >= w.top) continue;
      const vx = w.bx - w.ax, vz = w.bz - w.az;
      const len2 = vx * vx + vz * vz;
      let t = len2 ? Math.trunc(((x - w.ax) * vx + (z - w.az) * vz) * 1024 / len2) : 0;
      t = t < 0 ? 0 : t > 1024 ? 1024 : t;
      const cx = w.ax + Math.trunc((vx * t) / 1024), cz = w.az + Math.trunc((vz * t) / 1024);
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < w.r * w.r) return this.kill(i, Cause.DROWNED);
    }
  }
}

export function lemPos(sim: Sim2, i: number): QVec {
  return [sim.lem.x[i]!, sim.lem.y[i]!, sim.lem.z[i]!];
}
