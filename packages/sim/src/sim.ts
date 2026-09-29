import { DIR_VEC, Dir, axisOf, opposite, turn } from "./dirs";
import { VoxelGrid, isIndestructible, Mat, phaseBit } from "./grid";
import { DeathCause, LState, type Input, type Level, type Pos, type SimEvent, type Skill } from "./types";

export const TICKS_PER_SECOND = 60;
export const WALK_TICKS = 14;
export const FALL_TICKS = 4;
export const FLOAT_TICKS = 12;
export const CLIMB_TICKS = 16;
export const BUILD_TICKS = 22;
export const BASH_TICKS = 20;
export const DIG_TICKS = 26;
export const EXIT_TICKS = 24;
export const SHRUG_TICKS = 30;
export const BOMB_FUSE = 5 * TICKS_PER_SECOND;
export const SPLAT_HEIGHT = 5;
export const BUILDER_BRICKS = 8;
export const FIRST_SPAWN_TICK = 45;
export const CRUMBLE_DELAY = 36;
export const CONVEYOR_TICKS = 9;
export const CREATURE_AWAKE = 5 * TICKS_PER_SECOND;
export const CREATURE_CROWD = 3;

/** `count` value marking a BLOCK-state lemming as a signpost (Turner skill). */
export const SIGNPOST = 1;

export const FLAG_CLIMBER = 1;
export const FLAG_FLOATER = 2;

/** Struct-of-arrays lemming storage. Everything is integer so every engine agrees bit-for-bit. */
export class Lemmings {
  readonly n: number;
  x: Int16Array;
  y: Int16Array;
  z: Int16Array;
  /** Previous position: the renderer interpolates prev → current over `period` ticks. */
  px: Int16Array;
  py: Int16Array;
  pz: Int16Array;
  facing: Uint8Array;
  gravity: Uint8Array;
  phase: Uint8Array;
  state: Uint8Array;
  timer: Int32Array;
  fall: Int16Array;
  flags: Uint8Array;
  fuse: Int16Array;
  count: Int16Array;
  moveTick: Int32Array;
  period: Uint8Array;
  cause: Uint8Array;

  constructor(n: number) {
    this.n = n;
    this.x = new Int16Array(n);
    this.y = new Int16Array(n);
    this.z = new Int16Array(n);
    this.px = new Int16Array(n);
    this.py = new Int16Array(n);
    this.pz = new Int16Array(n);
    this.facing = new Uint8Array(n);
    this.gravity = new Uint8Array(n);
    this.phase = new Uint8Array(n);
    this.state = new Uint8Array(n);
    this.timer = new Int32Array(n);
    this.fall = new Int16Array(n);
    this.flags = new Uint8Array(n);
    this.fuse = new Int16Array(n).fill(-1);
    this.count = new Int16Array(n);
    this.moveTick = new Int32Array(n);
    this.period = new Uint8Array(n).fill(1);
    this.cause = new Uint8Array(n);
  }

  clone(): Lemmings {
    const c = new Lemmings(this.n);
    for (const k of LEMMING_FIELDS) (c[k] as { set(a: ArrayLike<number>): void }).set(this[k]);
    return c;
  }
}

const LEMMING_FIELDS = [
  "x", "y", "z", "px", "py", "pz", "facing", "gravity", "phase", "state",
  "timer", "fall", "flags", "fuse", "count", "moveTick", "period", "cause",
] as const;

export interface SimStats {
  spawned: number;
  saved: number;
  dead: number;
  secretSaved: number;
  skillsUsed: number;
  gems: number;
  golden: number;
  exitTicks: number[];
  vipSaved: number;
  vipLost: number;
}

export interface Snapshot {
  tick: number;
  grid: VoxelGrid;
  lem: Lemmings;
  skills: Partial<Record<Skill, number>>;
  stats: SimStats;
  collected: Uint8Array;
  crumbles: number[];
  creatures: Int32Array;
  nuked: boolean;
  snap: number;
  worldGravity: Dir | -1;
  finished: boolean;
  seed: number;
}

/**
 * Gameplay-changing modifiers from the skill tree and perks. They are part of the
 * replay, so the server re-simulates with exactly the same rules.
 */
export type SimMod = "bridgeBuilder" | "quickDig" | "quickBash" | "eagerFeet" | "steadyRelease" | "tightBudget";
export const SIM_MODS: readonly SimMod[] = ["bridgeBuilder", "quickDig", "quickBash", "eagerFeet", "steadyRelease", "tightBudget"];

export class Simulation {
  readonly level: Level;
  readonly mods: ReadonlySet<SimMod>;
  private walkTicks = WALK_TICKS;
  private digTicks = DIG_TICKS;
  private bashTicks = BASH_TICKS;
  private bricks = BUILDER_BRICKS;
  private releaseInterval: number;
  tick = 0;
  grid: VoxelGrid;
  lem: Lemmings;
  skills: Partial<Record<Skill, number>>;
  stats: SimStats;
  /** Per-hazard "already picked up" flags for collectibles. */
  collected: Uint8Array;
  nuked = false;
  /** Current camera snap (0-3). Recorded as input so perspective links stay deterministic. */
  snap = 0;
  /** Pending crumbles: [tick, x, y, z] flattened. */
  crumbles: number[] = [];
  /** Per-hazard creature state: tick until which it is awake (0 = asleep). */
  creatures: Int32Array;
  /** Set by "rotate" world events; new spawns use it too. */
  worldGravity: Dir | -1 = -1;
  finished = false;
  seed: number;
  events: SimEvent[] = [];
  private inputs: Input[] = [];
  /** Blocker cells → 255 for a plain blocker, or the direction a signpost points. */
  private blockers = new Map<number, number>();

  constructor(level: Level, mods: readonly SimMod[] = []) {
    this.level = level;
    this.mods = new Set(mods);
    if (this.mods.has("eagerFeet")) this.walkTicks = 11;
    if (this.mods.has("quickDig")) this.digTicks = 17;
    if (this.mods.has("quickBash")) this.bashTicks = 13;
    if (this.mods.has("bridgeBuilder")) this.bricks = 12;
    this.releaseInterval = this.mods.has("steadyRelease") ? Math.round(level.releaseInterval * 1.5) : level.releaseInterval;
    this.grid = new VoxelGrid(level.size[0], level.size[1], level.size[2], level.mat, level.phase);
    this.lem = new Lemmings(level.lemmings);
    this.skills = { ...level.skills };
    if (this.mods.has("tightBudget")) {
      for (const k of Object.keys(this.skills) as Skill[]) this.skills[k] = Math.max(1, (this.skills[k] ?? 0) - 1);
    }
    this.stats = { spawned: 0, saved: 0, dead: 0, secretSaved: 0, skillsUsed: 0, gems: 0, golden: 0, exitTicks: [], vipSaved: 0, vipLost: 0 };
    this.collected = new Uint8Array(level.hazards?.length ?? 0);
    this.creatures = new Int32Array(level.hazards?.length ?? 0);
    this.seed = level.seed ?? 1;
  }

  // ─── public API ──────────────────────────────────────────────────────────

  get alive(): number {
    return this.stats.spawned - this.stats.saved - this.stats.dead;
  }

  /** Lemmings still in play, excluding blockers and signposts (which never leave by themselves). */
  active(): number {
    let n = 0;
    const L = this.lem;
    for (let i = 0; i < this.stats.spawned; i++) {
      const s = L.state[i]!;
      if (s !== LState.DEAD && s !== LState.SAVED && (s !== LState.BLOCK || L.fuse[i]! >= 0)) n++;
    }
    return n;
  }

  /** Queue an input. Inputs for the current tick apply at the start of the next `step()`. */
  push(input: Input): void {
    this.inputs.push(input);
  }

  canAssign(i: number, skill: Skill): boolean {
    if (i < 0 || i >= this.stats.spawned || (this.skills[skill] ?? 0) <= 0) return false;
    const L = this.lem;
    const s = L.state[i]!;
    if (s === LState.DEAD || s === LState.SAVED || s === LState.EXITING) return false;
    const walking = s === LState.WALK;
    switch (skill) {
      case "climber":
        return (L.flags[i]! & FLAG_CLIMBER) === 0;
      case "floater":
        return (L.flags[i]! & FLAG_FLOATER) === 0;
      case "bomber":
        return L.fuse[i]! < 0;
      case "blocker":
      case "turner":
      case "gravitator":
        return walking;
      case "builder":
        return walking || s === LState.BASH || s === LState.DIG || s === LState.SHRUG;
      case "basher":
      case "digger":
        return walking || s === LState.BUILD || s === LState.BASH || s === LState.DIG || s === LState.SHRUG;
      case "shifter":
        return (walking || s === LState.FALL || s === LState.BLOCK) &&
          !this.grid.solid(L.x[i]!, L.y[i]!, L.z[i]!, 1 - L.phase[i]!);
    }
  }

  step(): SimEvent[] {
    this.events = [];
    if (this.finished) return this.events;

    if (this.inputs.length) {
      const now: Input[] = [];
      const later: Input[] = [];
      for (const inp of this.inputs) (inp.tick <= this.tick ? now : later).push(inp);
      this.inputs = later;
      for (const inp of now) this.apply(inp);
    }

    this.worldEvents();
    this.processCrumbles();
    this.spawn();
    this.collectBlockers();
    const L = this.lem;
    for (let i = 0; i < this.stats.spawned; i++) {
      const s = L.state[i]!;
      if (s === LState.DEAD || s === LState.SAVED) continue;
      this.update(i);
      if (L.state[i]! !== LState.DEAD && L.state[i]! !== LState.SAVED) this.hazards(i);
    }

    this.conveyors();
    this.creatureTick();
    this.tick++;
    const allOut = this.stats.spawned === this.level.lemmings || this.nuked;
    if ((allOut && this.active() === 0) || this.tick >= this.level.timeLimit) this.finished = true;
    return this.events;
  }

  snapshot(): Snapshot {
    return {
      tick: this.tick,
      grid: this.grid.clone(),
      lem: this.lem.clone(),
      skills: { ...this.skills },
      stats: { ...this.stats, exitTicks: this.stats.exitTicks.slice() },
      collected: this.collected.slice(),
      crumbles: this.crumbles.slice(),
      creatures: this.creatures.slice(),
      nuked: this.nuked,
      snap: this.snap,
      worldGravity: this.worldGravity,
      finished: this.finished,
      seed: this.seed,
    };
  }

  restore(s: Snapshot): void {
    this.tick = s.tick;
    this.grid = s.grid.clone();
    this.lem = s.lem.clone();
    this.skills = { ...s.skills };
    this.stats = { ...s.stats, exitTicks: s.stats.exitTicks.slice() };
    this.collected = s.collected.slice();
    this.crumbles = s.crumbles.slice();
    this.creatures = s.creatures.slice();
    this.nuked = s.nuked;
    this.snap = s.snap;
    this.worldGravity = s.worldGravity;
    this.finished = s.finished;
    this.seed = s.seed;
    this.inputs = [];
  }

  /** FNV-1a over the full game state; used by golden-replay tests and the server verifier. */
  hash(): number {
    let h = 0x811c9dc5;
    const mix = (v: number) => {
      h ^= v & 0xff;
      h = Math.imul(h, 0x01000193);
      h ^= (v >>> 8) & 0xff;
      h = Math.imul(h, 0x01000193);
    };
    const g = this.grid;
    for (let i = 0; i < g.mat.length; i++) mix(g.mat[i]! | (g.phase[i]! << 8));
    const L = this.lem;
    for (let i = 0; i < this.stats.spawned; i++) {
      mix(L.x[i]!);
      mix(L.y[i]!);
      mix(L.z[i]!);
      mix(L.state[i]! | (L.facing[i]! << 4) | (L.gravity[i]! << 8) | (L.phase[i]! << 12));
      mix(L.timer[i]!);
      mix(L.fuse[i]!);
    }
    for (let k = 0; k < this.creatures.length; k++) mix(this.creatures[k]!);
    mix(this.crumbles.length);
    mix(this.tick);
    mix(this.stats.saved);
    mix(this.stats.dead);
    return h >>> 0;
  }

  // ─── internals ───────────────────────────────────────────────────────────

  private emit(e: SimEvent): void {
    this.events.push(e);
  }

  private apply(inp: Input): void {
    if (inp.kind === "nuke") {
      if (this.nuked) return;
      this.nuked = true;
      const L = this.lem;
      for (let i = 0; i < this.stats.spawned; i++) {
        const s = L.state[i]!;
        if (s !== LState.DEAD && s !== LState.SAVED && s !== LState.EXITING && L.fuse[i]! < 0) {
          L.fuse[i] = BOMB_FUSE / 5 + ((i * 7) % 30);
        }
      }
      return;
    }
    if (inp.kind === "snap") {
      this.snap = ((inp.snap % 4) + 4) % 4;
      return;
    }
    const { lemming: i, skill } = inp;
    if (!this.canAssign(i, skill)) return;
    this.skills[skill] = (this.skills[skill] ?? 0) - 1;
    this.stats.skillsUsed++;
    const L = this.lem;
    this.emit({ t: "assign", id: i, skill });
    switch (skill) {
      case "climber":
        L.flags[i] = L.flags[i]! | FLAG_CLIMBER;
        break;
      case "floater":
        L.flags[i] = L.flags[i]! | FLAG_FLOATER;
        break;
      case "bomber":
        L.fuse[i] = BOMB_FUSE;
        break;
      case "blocker":
        L.count[i] = 0;
        this.setState(i, LState.BLOCK, 1);
        break;
      case "builder":
        L.count[i] = this.bricks;
        this.setState(i, LState.BUILD, BUILD_TICKS);
        break;
      case "basher":
        this.setState(i, LState.BASH, this.bashTicks);
        break;
      case "digger":
        this.setState(i, LState.DIG, this.digTicks);
        break;
      case "turner":
        // Plants a signpost that points walkers 90° right (param 1) or left (param 0).
        L.facing[i] = turn(L.facing[i]! as Dir, L.gravity[i]! as Dir, (inp.param ?? 1) !== 0);
        L.count[i] = SIGNPOST;
        this.setState(i, LState.BLOCK, 1);
        this.emit({ t: "turn", id: i });
        break;
      case "shifter":
        L.phase[i] = 1 - L.phase[i]!;
        this.emit({ t: "shift", id: i, phase: L.phase[i]! });
        break;
      case "gravitator": {
        const oldG = L.gravity[i]! as Dir;
        L.gravity[i] = L.facing[i]!;
        L.facing[i] = opposite(oldG);
        L.fall[i] = 0;
        this.emit({ t: "gravity", id: i, gravity: L.gravity[i]! as Dir });
        break;
      }
    }
  }

  private worldEvents(): void {
    const evs = this.level.events;
    if (!evs) return;
    for (let e = 0; e < evs.length; e++) {
      const ev = evs[e]!;
      if (ev.tick !== this.tick) continue;
      this.emit({ t: "world", index: e });
      if (ev.kind === "rotate") {
        this.worldGravity = ev.gravity;
        const L = this.lem;
        for (let i = 0; i < this.stats.spawned; i++) {
          const s = L.state[i]!;
          if (s === LState.DEAD || s === LState.SAVED) continue;
          const og = L.gravity[i]! as Dir;
          if (og === ev.gravity) continue;
          L.gravity[i] = ev.gravity;
          if (axisOf(L.facing[i]! as Dir) === axisOf(ev.gravity)) L.facing[i] = opposite(og);
          L.fall[i] = 0;
          if (s === LState.BLOCK || s === LState.BUILD || s === LState.BASH || s === LState.DIG || s === LState.CLIMB) this.setState(i, LState.WALK, this.walkTicks);
        }
      } else if (ev.kind === "collapse") {
        const g = this.grid;
        const only = ev.phase === 0 ? 1 : 2;
        for (let i = 0; i < g.mat.length; i++) {
          if (g.mat[i]! !== Mat.AIR && g.phase[i]! === only) {
            const x = i % g.sx, z = Math.floor(i / g.sx) % g.sz, y = Math.floor(i / (g.sx * g.sz));
            g.set(x, y, z, Mat.AIR);
          }
        }
      } else if (ev.kind === "bridge") {
        for (let y = Math.min(ev.from[1], ev.to[1]); y <= Math.max(ev.from[1], ev.to[1]); y++)
          for (let z = Math.min(ev.from[2], ev.to[2]); z <= Math.max(ev.from[2], ev.to[2]); z++)
            for (let x = Math.min(ev.from[0], ev.to[0]); x <= Math.max(ev.from[0], ev.to[0]); x++) this.grid.set(x, y, z, ev.mat);
      }
    }
  }

  private processCrumbles(): void {
    if (!this.crumbles.length) return;
    const keep: number[] = [];
    for (let k = 0; k < this.crumbles.length; k += 4) {
      const t = this.crumbles[k]!, x = this.crumbles[k + 1]!, y = this.crumbles[k + 2]!, z = this.crumbles[k + 3]!;
      if (t > this.tick) {
        keep.push(t, x, y, z);
        continue;
      }
      if (this.grid.get(x, y, z) === Mat.CRUMBLE) {
        this.grid.set(x, y, z, Mat.AIR);
        this.emit({ t: "crumble", pos: [x, y, z] });
      }
    }
    this.crumbles = keep;
  }

  /** Conveyor belts nudge standing lemmings one cell along the belt every CONVEYOR_TICKS. */
  private conveyors(): void {
    const hz = this.level.hazards;
    if (!hz || this.tick % CONVEYOR_TICKS !== 0) return;
    const L = this.lem;
    for (const H of hz) {
      if (H.kind !== "conveyor") continue;
      const sz = H.size ?? [1, 1, 1];
      const dv = DIR_VEC[H.dir ?? Dir.PX]!;
      for (let i = 0; i < this.stats.spawned; i++) {
        const s = L.state[i]!;
        if (s !== LState.WALK && s !== LState.BLOCK && s !== LState.SHRUG && s !== LState.BUILD) continue;
        const x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
        if (x < H.pos[0] || y < H.pos[1] || z < H.pos[2] || x >= H.pos[0] + sz[0] || y >= H.pos[1] + sz[1] || z >= H.pos[2] + sz[2]) continue;
        const nx = x + dv[0], ny = y + dv[1], nz = z + dv[2];
        if (this.grid.solid(nx, ny, nz, L.phase[i]!)) continue;
        this.moveTo(i, nx, ny, nz, CONVEYOR_TICKS);
        if (s === LState.BUILD) this.setState(i, LState.WALK, this.walkTicks);
        this.checkExit(i);
      }
    }
  }

  /** The sleepy creature: wakes from explosions or crowds, then gobbles anyone within reach. */
  private creatureTick(): void {
    const hz = this.level.hazards;
    if (!hz) return;
    const L = this.lem;
    for (let h = 0; h < hz.length; h++) {
      const H = hz[h]!;
      if (H.kind !== "creature") continue;
      const [cx, cy, cz] = H.pos;
      const awake = this.creatures[h]! > this.tick;
      if (!awake && this.creatures[h]! !== 0) {
        this.creatures[h] = 0;
        this.emit({ t: "creature", hazard: h, awake: false });
      }
      let near = 0;
      for (let i = 0; i < this.stats.spawned; i++) {
        const s = L.state[i]!;
        if (s === LState.DEAD || s === LState.SAVED || s === LState.EXITING) continue;
        const dx = L.x[i]! - cx, dy = L.y[i]! - cy, dz = L.z[i]! - cz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (awake && d2 <= 2) {
          this.kill(i, DeathCause.EATEN);
          this.emit({ t: "eaten", id: i, hazard: h });
          continue;
        }
        if (d2 <= 5) near++;
      }
      if (!awake && near >= CREATURE_CROWD) this.wake(h);
    }
  }

  private wake(h: number): void {
    if (this.creatures[h]! <= this.tick) this.emit({ t: "creature", hazard: h, awake: true });
    this.creatures[h] = this.tick + CREATURE_AWAKE;
  }

  /** Current top Y of a rising water/lava hazard. */
  hazardHeight(h: number): number {
    const H = this.level.hazards![h]!;
    const base = (H.size ?? [1, 1, 1])[1];
    if (!H.rise) return base;
    return base + Math.min(H.riseMax ?? 99, Math.floor(this.tick / H.rise));
  }

  private spawn(): void {
    const lv = this.level;
    if (this.nuked || this.stats.spawned >= lv.lemmings) return;
    const since = this.tick - FIRST_SPAWN_TICK;
    if (since < 0 || since % this.releaseInterval !== 0) return;
    const i = this.stats.spawned++;
    const ent = lv.entrances[i % lv.entrances.length]!;
    const L = this.lem;
    L.x[i] = L.px[i] = ent.pos[0];
    L.y[i] = L.py[i] = ent.pos[1];
    L.z[i] = L.pz[i] = ent.pos[2];
    L.facing[i] = ent.facing;
    L.gravity[i] = this.worldGravity >= 0 ? this.worldGravity : ent.gravity ?? Dir.NY;
    if (axisOf(L.facing[i]! as Dir) === axisOf(L.gravity[i]! as Dir)) L.facing[i] = opposite(ent.gravity ?? Dir.NY);
    L.phase[i] = ent.phase ?? 0;
    L.state[i] = LState.FALL;
    L.timer[i] = FALL_TICKS;
    L.moveTick[i] = this.tick;
    this.emit({ t: "spawn", id: i });
  }

  private collectBlockers(): void {
    this.blockers.clear();
    const L = this.lem;
    for (let i = 0; i < this.stats.spawned; i++) {
      if (L.state[i]! === LState.BLOCK) {
        const key = this.grid.index(L.x[i]!, L.y[i]!, L.z[i]!) * 2 + L.phase[i]!;
        this.blockers.set(key, L.count[i]! === SIGNPOST ? L.facing[i]! : 255);
      }
    }
  }

  /** Returns undefined when there is no blocker, 255 for a blocker, or a signpost's direction. */
  private blockerAt(x: number, y: number, z: number, phase: number): number | undefined {
    return this.grid.inBounds(x, y, z) ? this.blockers.get(this.grid.index(x, y, z) * 2 + phase) : undefined;
  }

  private setState(i: number, s: LState, timer: number): void {
    this.lem.state[i] = s;
    this.lem.timer[i] = timer;
  }

  private moveTo(i: number, x: number, y: number, z: number, period: number): void {
    const L = this.lem;
    const gv = DIR_VEC[L.gravity[i]!]!;
    const fx = L.x[i]! + gv[0], fy = L.y[i]! + gv[1], fz = L.z[i]! + gv[2];
    if (this.grid.get(fx, fy, fz) === Mat.CRUMBLE && (fx !== x + gv[0] || fy !== y + gv[1] || fz !== z + gv[2])) {
      this.crumbles.push(this.tick + CRUMBLE_DELAY, fx, fy, fz);
    }
    L.px[i] = L.x[i]!;
    L.py[i] = L.y[i]!;
    L.pz[i] = L.z[i]!;
    L.x[i] = x;
    L.y[i] = y;
    L.z[i] = z;
    L.moveTick[i] = this.tick;
    L.period[i] = period;
  }

  isVip(i: number): boolean {
    return this.level.vips?.includes(i) ?? false;
  }

  private kill(i: number, cause: DeathCause): void {
    if (this.isVip(i)) this.stats.vipLost++;
    this.lem.state[i] = LState.DEAD;
    this.lem.cause[i] = cause;
    this.stats.dead++;
    this.emit({ t: "death", id: i, cause });
  }

  private solidRel(i: number, d: Dir, extra?: Dir): boolean {
    const L = this.lem;
    const a = DIR_VEC[d]!;
    const b = extra === undefined ? [0, 0, 0] : DIR_VEC[extra]!;
    return this.grid.solid(L.x[i]! + a[0] + b[0]!, L.y[i]! + a[1] + b[1]!, L.z[i]! + a[2] + b[2]!, L.phase[i]!);
  }

  private update(i: number): void {
    const L = this.lem;

    if (L.fuse[i]! >= 0 && L.state[i]! !== LState.EXITING) {
      if (L.fuse[i]! === 0) {
        this.explode(i);
        return;
      }
      L.fuse[i] = L.fuse[i]! - 1;
    }

    const g = L.gravity[i]! as Dir;
    const f = L.facing[i]! as Dir;
    const up = opposite(g);
    const state = L.state[i]! as LState;

    if (!this.grid.inBounds(L.x[i]!, L.y[i]!, L.z[i]!)) {
      this.kill(i, DeathCause.FELL_OUT);
      return;
    }

    // Anything standing on nothing starts falling (the ground may have been dug away).
    if (state !== LState.FALL && state !== LState.CLIMB && state !== LState.EXITING && !this.solidRel(i, g)) {
      this.setState(i, LState.FALL, 1);
      L.fall[i] = 0;
      return;
    }

    if (--L.timer[i]! > 0) return;

    switch (state) {
      case LState.WALK:
        this.walk(i, g, f, up);
        break;
      case LState.FALL:
        this.fallStep(i, g);
        break;
      case LState.CLIMB:
        this.climb(i, f, up);
        break;
      case LState.BLOCK:
        L.timer[i] = 1 << 30;
        break;
      case LState.BUILD:
        this.build(i, f, up);
        break;
      case LState.BASH:
        this.bash(i, f);
        break;
      case LState.DIG:
        this.dig(i, g);
        break;
      case LState.SHRUG:
        this.setState(i, LState.WALK, this.walkTicks);
        break;
      case LState.EXITING:
        L.state[i] = LState.SAVED;
        break;
      default:
        break;
    }
  }

  private checkExit(i: number): boolean {
    const L = this.lem;
    for (const ex of this.level.exits) {
      if (ex.pos[0] === L.x[i] && ex.pos[1] === L.y[i] && ex.pos[2] === L.z[i] && (ex.phase === undefined || ex.phase === L.phase[i])) {
        this.setState(i, LState.EXITING, EXIT_TICKS);
        L.fuse[i] = -1;
        this.stats.saved++;
        if (this.isVip(i)) this.stats.vipSaved++;
        this.stats.exitTicks.push(this.tick);
        if (ex.secret) this.stats.secretSaved++;
        this.emit({ t: "saved", id: i, tick: this.tick, secret: !!ex.secret });
        return true;
      }
    }
    return false;
  }

  private walk(i: number, g: Dir, f: Dir, up: Dir): void {
    const L = this.lem;
    const ph = L.phase[i]!;
    const fv = DIR_VEC[f]!;
    const uv = DIR_VEC[up]!;
    const x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
    const ax = x + fv[0], ay = y + fv[1], az = z + fv[2];

    // Perspective links: an impossible bridge that only exists from one camera angle.
    for (const link of this.level.links ?? []) {
      if (link.snap === this.snap && link.dir === f && link.from[0] === x && link.from[1] === y && link.from[2] === z) {
        this.moveTo(i, link.to[0], link.to[1], link.to[2], this.walkTicks);
        L.px[i] = link.to[0]; L.py[i] = link.to[1]; L.pz[i] = link.to[2];
        this.emit({ t: "link", id: i });
        L.timer[i] = this.walkTicks;
        this.checkExit(i);
        return;
      }
    }

    const block = this.blockerAt(ax, ay, az, ph);
    if (block !== undefined) {
      // Signposts steer 90°; plain blockers (or signposts pointing along our gravity) send us back.
      L.facing[i] = block !== 255 && axisOf(block as Dir) !== axisOf(g) && block !== f ? block : opposite(f);
      this.emit({ t: "turn", id: i });
      L.timer[i] = this.walkTicks;
      return;
    }

    if (this.grid.solid(ax, ay, az, ph)) {
      const stepFree = !this.grid.solid(ax + uv[0], ay + uv[1], az + uv[2], ph) && !this.solidRel(i, up);
      if (stepFree && this.blockerAt(ax + uv[0], ay + uv[1], az + uv[2], ph) === undefined) {
        this.moveTo(i, ax + uv[0], ay + uv[1], az + uv[2], this.walkTicks);
      } else if (L.flags[i]! & FLAG_CLIMBER) {
        this.setState(i, LState.CLIMB, CLIMB_TICKS);
        return;
      } else {
        L.facing[i] = opposite(f);
        this.emit({ t: "turn", id: i });
      }
    } else {
      this.moveTo(i, ax, ay, az, this.walkTicks);
    }
    L.timer[i] = this.walkTicks;
    this.checkExit(i);
  }

  private fallStep(i: number, g: Dir): void {
    const L = this.lem;
    const floater = (L.flags[i]! & FLAG_FLOATER) !== 0;
    const period = floater && L.fall[i]! >= 2 ? FLOAT_TICKS : FALL_TICKS;
    if (this.solidRel(i, g)) {
      const h = L.fall[i]!;
      L.fall[i] = 0;
      if (h > SPLAT_HEIGHT && !floater) {
        this.kill(i, DeathCause.SPLAT);
        return;
      }
      this.emit({ t: "land", id: i, height: h });
      this.setState(i, LState.WALK, this.walkTicks);
      this.checkExit(i);
      return;
    }
    const gv = DIR_VEC[g]!;
    this.moveTo(i, L.x[i]! + gv[0], L.y[i]! + gv[1], L.z[i]! + gv[2], period);
    L.fall[i] = L.fall[i]! + 1;
    L.timer[i] = period;
    if (!this.grid.inBounds(L.x[i]!, L.y[i]!, L.z[i]!)) {
      this.kill(i, DeathCause.FELL_OUT);
      return;
    }
    if (this.checkExit(i)) return;
    // Land immediately when we arrive on ground so the next state starts on time.
    if (this.solidRel(i, g)) L.timer[i] = 1;
  }

  private climb(i: number, f: Dir, up: Dir): void {
    const L = this.lem;
    if (this.solidRel(i, up)) {
      L.facing[i] = opposite(f);
      this.setState(i, LState.FALL, FALL_TICKS);
      L.fall[i] = 0;
      return;
    }
    const uv = DIR_VEC[up]!;
    if (this.solidRel(i, f)) {
      this.moveTo(i, L.x[i]! + uv[0], L.y[i]! + uv[1], L.z[i]! + uv[2], CLIMB_TICKS);
      L.timer[i] = CLIMB_TICKS;
    } else {
      const fv = DIR_VEC[f]!;
      this.moveTo(i, L.x[i]! + fv[0], L.y[i]! + fv[1], L.z[i]! + fv[2], this.walkTicks);
      this.setState(i, LState.WALK, this.walkTicks);
      this.checkExit(i);
    }
  }

  private build(i: number, f: Dir, up: Dir): void {
    const L = this.lem;
    const ph = L.phase[i]!;
    const fv = DIR_VEC[f]!;
    const uv = DIR_VEC[up]!;
    const ax = L.x[i]! + fv[0], ay = L.y[i]! + fv[1], az = L.z[i]! + fv[2];
    if (this.grid.solid(ax, ay, az, ph) || L.count[i]! <= 0) {
      this.setState(i, LState.SHRUG, SHRUG_TICKS);
      return;
    }
    const existing = this.grid.get(ax, ay, az);
    this.grid.set(ax, ay, az, Mat.BRICK, existing === Mat.AIR ? phaseBit(ph) : this.grid.phase[this.grid.index(ax, ay, az)]! | phaseBit(ph));
    this.emit({ t: "brick", id: i, pos: [ax, ay, az] });
    L.count[i] = L.count[i]! - 1;
    if (this.solidRel(i, up) || this.grid.solid(ax + uv[0], ay + uv[1], az + uv[2], ph)) {
      L.facing[i] = opposite(f);
      this.setState(i, LState.WALK, this.walkTicks);
      return;
    }
    this.moveTo(i, ax + uv[0], ay + uv[1], az + uv[2], BUILD_TICKS);
    if (this.checkExit(i)) return;
    if (L.count[i]! <= 0) this.setState(i, LState.SHRUG, SHRUG_TICKS);
    else L.timer[i] = BUILD_TICKS;
  }

  private bash(i: number, f: Dir): void {
    const L = this.lem;
    const ph = L.phase[i]!;
    const fv = DIR_VEC[f]!;
    const ax = L.x[i]! + fv[0], ay = L.y[i]! + fv[1], az = L.z[i]! + fv[2];
    if (!this.grid.solid(ax, ay, az, ph)) {
      this.setState(i, LState.WALK, 1);
      return;
    }
    if (isIndestructible(this.grid.get(ax, ay, az))) {
      L.facing[i] = opposite(f);
      this.setState(i, LState.SHRUG, SHRUG_TICKS);
      return;
    }
    this.grid.carve(ax, ay, az, ph);
    this.emit({ t: "carve", id: i, pos: [ax, ay, az] });
    this.moveTo(i, ax, ay, az, this.bashTicks);
    L.timer[i] = this.bashTicks;
    this.checkExit(i);
  }

  private dig(i: number, g: Dir): void {
    const L = this.lem;
    const ph = L.phase[i]!;
    const gv = DIR_VEC[g]!;
    const bx = L.x[i]! + gv[0], by = L.y[i]! + gv[1], bz = L.z[i]! + gv[2];
    if (!this.grid.solid(bx, by, bz, ph)) {
      this.setState(i, LState.FALL, 1);
      return;
    }
    if (isIndestructible(this.grid.get(bx, by, bz))) {
      this.setState(i, LState.SHRUG, SHRUG_TICKS);
      return;
    }
    this.grid.carve(bx, by, bz, ph);
    this.emit({ t: "carve", id: i, pos: [bx, by, bz] });
    this.moveTo(i, bx, by, bz, this.digTicks);
    L.timer[i] = this.digTicks;
    this.checkExit(i);
  }

  private explode(i: number): void {
    const L = this.lem;
    const x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
    const ph = L.phase[i]!;
    for (let dy = -1; dy <= 1; dy++)
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          if (dx * dx + dy * dy + dz * dz > 2) continue;
          if (this.grid.carve(x + dx, y + dy, z + dz, ph)) this.emit({ t: "carve", id: i, pos: [x + dx, y + dy, z + dz] });
        }
    this.emit({ t: "explode", id: i, pos: [x, y, z] });
    (this.level.hazards ?? []).forEach((H, h) => {
      if (H.kind === "creature" && (H.pos[0] - x) ** 2 + (H.pos[1] - y) ** 2 + (H.pos[2] - z) ** 2 <= 49) this.wake(h);
    });
    this.kill(i, DeathCause.EXPLODED);
  }

  private hazards(i: number): void {
    const hz = this.level.hazards;
    if (!hz) return;
    const L = this.lem;
    const x = L.x[i]!, y = L.y[i]!, z = L.z[i]!;
    const moved = L.moveTick[i] === this.tick;
    for (let h = 0; h < hz.length; h++) {
      const H = hz[h]!;
      const sz = H.size ?? [1, 1, 1];
      const sy = H.rise ? this.hazardHeight(h) : sz[1];
      if (x < H.pos[0] || y < H.pos[1] || z < H.pos[2] || x >= H.pos[0] + sz[0] || y >= H.pos[1] + sy || z >= H.pos[2] + sz[2]) continue;
      switch (H.kind) {
        case "water":
          this.kill(i, DeathCause.WATER);
          return;
        case "lava":
          this.kill(i, DeathCause.LAVA);
          return;
        case "collectible":
        case "golden":
          if (!this.collected[h]) {
            this.collected[h] = 1;
            if (H.kind === "golden") this.stats.golden++;
            else this.stats.gems++;
            this.emit({ t: "collect", id: i, hazard: h, golden: H.kind === "golden" });
          }
          break;
        case "gravityPad": {
          const nd = H.dir ?? Dir.NY;
          const og = L.gravity[i]! as Dir;
          if (og === nd || L.state[i]! === LState.FALL && !moved) break;
          L.gravity[i] = nd;
          if (axisOf(L.facing[i]! as Dir) === axisOf(nd)) L.facing[i] = opposite(og);
          L.fall[i] = 0;
          this.emit({ t: "gravity", id: i, gravity: nd });
          break;
        }
        case "phaseGate":
          if (moved && !this.grid.solid(x, y, z, 1 - L.phase[i]!)) {
            L.phase[i] = 1 - L.phase[i]!;
            this.emit({ t: "shift", id: i, phase: L.phase[i]! });
          }
          break;
        case "teleporter":
          if (moved && !H.receiver) {
            for (let o = 0; o < hz.length; o++) {
              const O = hz[o]!;
              if (o !== h && O.kind === "teleporter" && O.pair === H.pair && O.receiver) {
                this.moveTo(i, O.pos[0], O.pos[1], O.pos[2], 1);
                L.px[i] = O.pos[0]; L.py[i] = O.pos[1]; L.pz[i] = O.pos[2];
                L.moveTick[i] = this.tick - 1;
                this.emit({ t: "teleport", id: i });
                return;
              }
            }
          }
          break;
      }
    }
  }
}

export function lemmingPos(sim: Simulation, i: number): Pos {
  return [sim.lem.x[i]!, sim.lem.y[i]!, sim.lem.z[i]!];
}
