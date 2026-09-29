import { DensityField, Mat, addPlank, carveSphere, cutPlank, icos, isHard, isin, isqrt } from "@lr/field";
import { GROUND_BLOCKED, GROUND_NONE, groundBetween, materialAt, solid, wallNormal } from "./sample";
import { Bodies, BodyKind, BodyState } from "./bodies";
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
const FIRST_SPAWN = 45;

export const FLAG_CLIMBER = 1;
export const FLAG_FLOATER = 2;
/** Riding a bubble down from the sky portal: slow fall, pops on landing, never splats. */
export const FLAG_BUBBLE = 4;
/** In the echo phase (walks the echo terrain; only meets echo blockers). */
export const FLAG_ECHO = 8;
/** `count` value marking a BLOCK-state lemming as a signpost. */
export const SIGNPOST = -1;

/** Reasons a skill can't be assigned (see Sim2.whyNot). */
export type AssignBlock = "gone" | "none-left" | "already" | "busy" | "stone" | "solid";

const Q14 = 16384;
const fwdX = (h: number, d: number) => Math.trunc((isin(h) * d) / Q14);
const fwdZ = (h: number, d: number) => Math.trunc((icos(h) * d) / Q14);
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
  }
  clone(): Lemmings {
    const c = new Lemmings(this.n);
    for (const k of FIELDS) (c[k] as { set(a: ArrayLike<number>): void }).set(this[k]);
    return c;
  }
}
const FIELDS = ["x", "y", "z", "heading", "state", "timer", "vy", "driftX", "driftZ", "fallStart", "flags", "fuse", "count", "speed", "cause"] as const;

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
  echo: DensityField | null;
}

/**
 * Deterministic continuous Lemmings on a smooth density field. Lemmings walk in straight
 * lines over curved ground, slide along grazing walls, turn around at head-on ones, and
 * reshape the terrain with integer brushes that the renderer replays identically.
 */
export class Sim2 {
  readonly level: Level2;
  field: DensityField;
  /** The echo phase's terrain (levels with `echo`), or null. */
  echo: DensityField | null;
  lem: Lemmings;
  bodies: Bodies;
  tick = 0;
  skills: Partial<Record<Skill, number>>;
  stats: Stats = { spawned: 0, saved: 0, dead: 0, skillsUsed: 0, exitTicks: [] };
  nuked = false;
  finished = false;
  events: SimEvent[] = [];
  private inputs: Input[] = [];

  constructor(level: Level2, field: DensityField, echo: DensityField | null = null) {
    this.level = level;
    this.field = field;
    if (level.echo && !echo) throw new Error(`Level ${level.id} needs its echo terrain`);
    this.echo = level.echo ? echo : null;
    this.lem = new Lemmings(level.lemmings);
    this.skills = { ...level.skills };
    this.bodies = new Bodies(level.bodies ?? []);
    this.attachBodies();
  }

  /** The terrain lemming i walks: the echo when it has phased, else the main field. */
  fieldOf(i: number): DensityField {
    return this.echo && (this.lem.flags[i]! & FLAG_ECHO) !== 0 ? this.echo : this.field;
  }

  private inEcho(i: number): boolean {
    return (this.lem.flags[i]! & FLAG_ECHO) !== 0;
  }

  /** Bodies join the terrain through the field's overlay. */
  private attachBodies() {
    this.field.overlay = this.bodies.n ? this.bodies.density : null;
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
      case "phaser": {
        if (!this.echo) return "busy";
        if (!(s === LState.WALK || s === LState.FALL || s === LState.SHRUG)) return "busy";
        // Refuse to slip into solid rock on the other side.
        const other = this.inEcho(i) ? this.field : this.echo;
        const x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
        return solid(other, x, y + 420, z) || solid(other, x, y + 760, z) ? "solid" : null;
      }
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
    return { tick: this.tick, field: this.field.clone(), echo: this.echo?.clone() ?? null, lem: this.lem.clone(), bodies: this.bodies.clone(), skills: { ...this.skills }, stats: { ...this.stats, exitTicks: [...this.stats.exitTicks] }, nuked: this.nuked, finished: this.finished };
  }

  restore(s: Snapshot) {
    this.tick = s.tick;
    this.field = s.field.clone();
    this.echo = s.echo?.clone() ?? null;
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
      mix(L.timer[i]!); mix(L.vy[i]!); mix(L.fuse[i]!); mix(L.count[i]!);
    }
    mix(this.tick); mix(this.stats.saved); mix(this.stats.dead);
    this.bodies.mix(mix);
    if (withField) mix(this.field.hash());
    if (withField && this.echo) mix(this.echo.hash());
    return h >>> 0;
  }

  // ─── internals ─────────────────────────────────────────────────────────────

  private stepBodies() {
    const L = this.lem, B = this.bodies;
    const hits = B.step(this.field, (visit) => {
      for (let i = 0; i < this.stats.spawned; i++) {
        const s = L.state[i]!;
        if (s === LState.DEAD || s === LState.SAVED || s === LState.EXITING || s === LState.FALL || s === LState.CLIMB || this.inEcho(i)) continue;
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
      if (s === LState.DEAD || s === LState.SAVED || s === LState.EXITING || this.inEcho(i)) continue;
      if (B.crushes(L.x[i]!, L.y[i]!, L.z[i]!) >= 0) this.kill(i, Cause.CRUSHED);
    }
  }

  private emit(e: SimEvent) {
    this.events.push(e);
  }

  private brush(id: number, b: Brush) {
    // A lemming reshapes the terrain of the phase it's in; bodies only live in the main one.
    const echo = id >= 0 && this.inEcho(id);
    const f = echo ? this.echo! : this.field;
    if (b.op === "sphere") carveSphere(f, b.x, b.y, b.z, b.r, b.rough, b.smash === 1);
    else if (b.op === "cut") cutPlank(f, b.x, b.y, b.z, b.fx, b.fz, b.hl, b.hw, b.hh, b.smash === 1);
    else addPlank(f, b.x, b.y, b.z, b.fx, b.fz, b.hl, b.hw, b.hh, b.mat ?? Mat.WOOD);
    this.emit({ t: "brush", id, brush: b, ...(echo ? { phase: 1 as const } : {}) });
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
      case "phaser":
        L.flags[i] = L.flags[i]! ^ FLAG_ECHO;
        this.emit({ t: "phase", id: i, echo: this.inEcho(i) });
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
    L.speed[i] = WALK_SPEED - 1 + ((i * 7) % 3);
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
    L.fallStart[i] = L.y[i]!;
  }

  private update(i: number) {
    const L = this.lem;
    if (L.fuse[i]! >= 0 && L.state[i] !== LState.EXITING) {
      if (L.fuse[i] === 0) return this.explode(i);
      L.fuse[i] = L.fuse[i]! - 1;
    }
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
    for (let j = 0; j < this.stats.spawned; j++) {
      if (j === i || L.state[j] !== LState.BLOCK || this.inEcho(j) !== this.inEcho(i)) continue;
      const dy = L.y[j]! - L.y[i]!;
      if (dy > 700 || dy < -700) continue;
      const bx = L.x[j]! - nx, bz = L.z[j]! - nz;
      if (bx * bx + bz * bz >= BLOCK_R * BLOCK_R) continue;
      const tx = L.x[j]! - L.x[i]!, tz = L.z[j]! - L.z[i]!;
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

  private walk(i: number) {
    const L = this.lem, f = this.fieldOf(i);
    if (L.timer[i]! > 0) L.timer[i] = L.timer[i]! - 1;
    const x = L.x[i]!, y = L.y[i]!, z = L.z[i]!, h = L.heading[i]!, sp = L.speed[i]!;
    const nx = x + fwdX(h, sp), nz = z + fwdZ(h, sp);
    if (this.blocked(i, nx, nz)) return;
    const lx = x + fwdX(h, LOOK), lz = z + fwdZ(h, LOOK);
    // Leaning on a log rolls it away; the lemming waits a beat and follows.
    if (this.bodies.n && !this.inEcho(i) && this.bodies.push(lx, y, lz, h, sp)) return;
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
    if (nl > 0 && Math.abs(dot) * 100 < 35 * Q14 * nl) {
      let tx = -nz, tz = nx;
      if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
      const s = fz * tx - fx * tz >= 0 ? 1 : -1;
      L.heading[i] = (h + s * 96) & 4095;
      return;
    }
    // Turn cooldown: a lemming boxed in on both sides waits instead of flip-flopping every tick.
    if (L.timer[i]! > 0) return;
    L.heading[i] = (h + 2048) & 4095;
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
    const g = groundBetween(f, nx, L.y[i]! + 64, ny - 1, nz);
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
    this.brush(i, { op: "plank", x: b16(cx), y: b16(y + PLANK_RISE - 200), z: b16(cz), fx: isin(h), fz: icos(h), hl: b16(380), hw: b16(300), hh: b16(200) });
    this.emit({ t: "plank", id: i, pos: [cx, y + PLANK_RISE, cz], heading: h, rise: PLANK_RISE, ...(this.inEcho(i) ? { phase: 1 as const } : {}) });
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
    if (!this.inEcho(i)) this.bodies.blast(x, y, z, BOMB_R);
    this.kill(i, Cause.EXPLODED);
  }

  /** Exits and water. */
  private checkWorld(i: number) {
    const L = this.lem;
    const x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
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
