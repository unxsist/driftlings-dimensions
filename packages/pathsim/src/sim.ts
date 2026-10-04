import { lanesAt, shine } from "./light";
import { Cause, Kit, LState, type EdgeKind, type Input, type PathEdge, type PathLevel, type QVec, type SimEvent, type Skill, type TideCycle } from "./types";

/**
 * The path sim. Driftlings walk the level's path graph: along an edge, then at each node they
 * take the way a guide points, or open a link they carry the kit for, or climb/float if they
 * can, or else follow the junction's default. Integer-only and deterministic: the same level,
 * seed and inputs always give the same run.
 */
export const TPS = 60;
export const WALK_SPEED = 20;
export const SPLAT_HEIGHT = 5 * 1024;
const GRAVITY = 2;
const FALL_MAX = 110;
const FLOAT_SPEED = 7;
const LIFT_SPEED = 8;
const BOUNCE_SPEED = 30;
const CART_SPEED = 62;
const GLIDE_SPEED = 13;
const CLIMB_SPEED = 9;
/** Riding an updraft under a kite (Q/tick). */
export const SOAR_SPEED = 10;
/** A warp between teleport runes takes exactly this long, however far apart they stand. */
export const WARP_TICKS = 48;
/** Paddling a raft across water (Q/tick): a little slower than walking. */
export const PADDLE_SPEED = 13;
/** Washed back along a crossing by the rising tide (Q/tick). */
export const WASH_SPEED = 16;
/**
 * The crowd waiting at a shore steps onto the drained sand in single file, in the order it came:
 * each sets off once the one before it is this far out (Q), while there's still time to get
 * across. So a short low tide carries only so many over, and the rest wait for the next.
 */
export const QUEUE_GAP = 400;
const ARRIVE_TICKS = 50;
const EXIT_TICKS = 30;
export const BOMB_FUSE = 5 * TPS;
/** A bomb opens blast links whose middle is within this reach (Q). */
export const BOMB_R = 2200;
/** A guide assigned this close to the node ahead walks on and stands there (Q). */
const GUIDE_SNAP = 1700;
/** Link work: one step per `span` Q of edge, `ticks` ticks each. */
const WORK: Record<"bridge" | "tunnel" | "dig", { span: number; ticks: number }> = {
  bridge: { span: 512, ticks: 16 },
  tunnel: { span: 384, ticks: 20 },
  dig: { span: 384, ticks: 18 },
};

export const FLAG_FLOATER = 1;
export const FLAG_CLIMBER = 2;
export const FLAG_WISP = 4;
export const FLAG_LANTERN = 8;
export const FLAG_KITE = 16;
/** Carrying a raft (Coral Cove). A bit apart from the others, so another world's gear can take 32. */
export const FLAG_RAFT = 64;

/** Route tiers a saved driftling went by (easy 0, hard 1, secret 2). */
const ROUTE_TIER: Record<string, number> = { easy: 0, hard: 1, secret: 2 };

export function h32(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b + 0x632be5ab) | 0, 0xc2b2ae35) ^ Math.imul((c + 0x27d4eb2f) | 0, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

export class Driftlings {
  readonly n: number;
  edge: Int16Array;
  /** Distance along the edge from its `a` end (Q). */
  s: Int32Array;
  /** +1 walking a → b, -1 walking b → a. */
  dir: Int8Array;
  state: Uint8Array;
  timer: Int32Array;
  speed: Uint8Array;
  /** Fall speed (Q/tick) while dropping. */
  vel: Int16Array;
  flags: Uint8Array;
  kit: Uint8Array;
  fuse: Int16Array;
  cause: Uint8Array;
  /** Highest route tier this driftling has walked. */
  route: Uint8Array;
  /** Guides: the node they stand at (-1 = mid-path), and the edge they point along. */
  gNode: Int16Array;
  gEdge: Int16Array;
  /** Wants to stand as a guide at the next node it reaches. */
  pendingGuide: Uint8Array;
  /** Link work: steps done / total. */
  work: Int16Array;
  workN: Int16Array;
  /**
   * On a tide crossing: the shore (node) it stepped onto the sand from, where a flood washes it
   * back to whichever way it's heading by then (-1: not on a crossing).
   */
  shore: Int16Array;
  constructor(n: number) {
    this.n = n;
    this.edge = new Int16Array(n);
    this.s = new Int32Array(n);
    this.dir = new Int8Array(n).fill(1);
    this.state = new Uint8Array(n);
    this.timer = new Int32Array(n);
    this.speed = new Uint8Array(n);
    this.vel = new Int16Array(n);
    this.flags = new Uint8Array(n);
    this.kit = new Uint8Array(n);
    this.fuse = new Int16Array(n).fill(-1);
    this.cause = new Uint8Array(n);
    this.route = new Uint8Array(n);
    this.gNode = new Int16Array(n).fill(-1);
    this.gEdge = new Int16Array(n).fill(-1);
    this.pendingGuide = new Uint8Array(n);
    this.work = new Int16Array(n);
    this.workN = new Int16Array(n);
    this.shore = new Int16Array(n).fill(-1);
  }
  clone(): Driftlings {
    const c = new Driftlings(this.n);
    for (const k of FIELDS) (c[k] as { set(a: ArrayLike<number>): void }).set(this[k]);
    return c;
  }
}
const FIELDS = ["edge", "s", "dir", "state", "timer", "speed", "vel", "flags", "kit", "fuse", "cause", "route", "gNode", "gEdge", "pendingGuide", "work", "workN", "shore"] as const;

export interface Stats {
  spawned: number;
  saved: number;
  dead: number;
  skillsUsed: number;
  exitTicks: number[];
  linksOpened: number;
  /** Bombs that blasted a way open. */
  heroes: number;
  collected: number;
  /** Saved driftlings by the hardest route they took: [easy, hard, secret]. */
  routes: [number, number, number];
}

export interface Snapshot {
  tick: number;
  lem: Driftlings;
  open: Uint8Array;
  used: Uint8Array;
  taken: Uint8Array;
  posts: Int16Array;
  skills: Partial<Record<Skill, number>>;
  stats: Stats;
  rate: number;
  nextSpawn: number;
  nuked: boolean;
  finished: boolean;
  prisms: Uint8Array;
  litPoint: Uint8Array;
  litBeam: Uint8Array;
}

/** Per-kind helpers. */
const LINKS: Partial<Record<EdgeKind, Kit>> = { bridge: Kit.BUILDER, tunnel: Kit.BASHER, dig: Kit.DIGGER };
const KIT_OF: Partial<Record<Skill, Kit>> = { builder: Kit.BUILDER, basher: Kit.BASHER, digger: Kit.DIGGER, prism: Kit.PRISM };
/** Edges that start closed (links, unlit spirit glass, gates and doors). */
const STARTS_CLOSED: Partial<Record<EdgeKind, true>> = { bridge: true, tunnel: true, dig: true, blast: true, spirit: true, gate: true, door: true };

/** Why a skill can't be given: gone (home or lost), none left, already has it, busy, or (a guide)
 * there's a guide standing where this one would stand. */
export type AssignBlock = "gone" | "none-left" | "already" | "busy" | "guided";

export class PathSim {
  readonly level: PathLevel;
  readonly seed: number;
  tick = 0;
  lem: Driftlings;
  /** Which edges are open (links start closed; gates follow their switches). */
  open: Uint8Array;
  /** Crumbling paths: crossings used so far (FALLEN once it has fallen away). */
  used: Uint8Array;
  /** Collectibles already picked up. */
  taken: Uint8Array;
  /**
   * Signposts planted at junctions, waiting for a guide: the edge each points along (-1: none).
   * The next plain walker to reach the junction takes the post and stands there as its guide.
   */
  posts: Int16Array;
  skills: Partial<Record<Skill, number>>;
  stats: Stats;
  /** Prisms set down, per node (1: a prism stands at this prism spot). */
  prisms: Uint8Array;
  /** Light points lit now (they power doors, lifts and runes). */
  litPoint: Uint8Array;
  /** Beams lit now: 2·lane for lanes[l][0] → lanes[l][1], 2·lane + 1 the other way. */
  litBeam: Uint8Array;
  /** Release rate 1…99 (50 = the level's interval). */
  rate = 50;
  nuked = false;
  finished = false;
  private nextSpawn = FIRST_SPAWN;
  private inputs: Input[] = [];
  private events: SimEvent[] = [];
  /** The light point at each node (-1: none), and the lanes at each light point. */
  private pointAt: Int16Array;
  private lanesAtPoint: number[][];

  constructor(level: PathLevel, seed = 1) {
    this.level = level;
    this.seed = seed;
    this.lem = new Driftlings(level.driftlings);
    // Tide crossings start as their cycle says (open while the sandbar is dry).
    this.open = new Uint8Array(level.edges.map((e) => (STARTS_CLOSED[e.kind] ? 0 : e.kind === "tide" && e.tide && !tideDry(e.tide, 0) ? 0 : 1)));
    this.used = new Uint8Array(level.edges.length);
    this.taken = new Uint8Array(level.collectibles?.length ?? 0);
    this.posts = new Int16Array(level.nodes.length).fill(-1);
    this.skills = { ...level.skills };
    this.stats = { spawned: 0, saved: 0, dead: 0, skillsUsed: 0, exitTicks: [], linksOpened: 0, heroes: 0, collected: 0, routes: [0, 0, 0] };
    const light = level.light;
    this.prisms = new Uint8Array(level.nodes.length);
    this.litPoint = new Uint8Array(light?.points.length ?? 0);
    this.litBeam = new Uint8Array((light?.lanes.length ?? 0) * 2);
    this.pointAt = new Int16Array(level.nodes.length).fill(-1);
    light?.node.forEach((n, p) => {
      if (n >= 0 && n < level.nodes.length) this.pointAt[n] = p;
    });
    this.lanesAtPoint = light ? lanesAt(light.points.length, light.lanes) : [];
    this.relight(false);
  }

  push(inp: Input) {
    this.inputs.push(inp);
  }

  // ─── Queries ───────────────────────────────────────────────────────────────

  /** Why skill `skill` can't be given to driftling i right now (null = it can). */
  whyNot(i: number, skill: Skill): AssignBlock | null {
    const L = this.lem;
    if (i < 0 || i >= this.stats.spawned) return "gone";
    const s = L.state[i]!;
    if (s === LState.DEAD || s === LState.SAVED || s === LState.EXITING) return "gone";
    const r = this.stateBlock(i, skill, s);
    return r ?? (this.left(skill) <= 0 ? "none-left" : null);
  }
  /** How many of a skill are left to give (guides waiting at planted posts are spoken for). */
  left(skill: Skill): number {
    const n = this.skills[skill] ?? 0;
    return skill === "guide" ? n - this.postsWaiting() : n;
  }
  postsWaiting(): number {
    let k = 0;
    for (const p of this.posts) if (p >= 0) k++;
    return k;
  }
  /** The guide standing at node n (or -1). */
  guideAt(n: number): number {
    for (let j = 0; j < this.stats.spawned; j++) if (this.lem.state[j] === LState.GUIDE && this.lem.gNode[j] === n) return j;
    return -1;
  }
  canAssign(i: number, skill: Skill) {
    return this.whyNot(i, skill) === null;
  }
  private stateBlock(i: number, skill: Skill, s: number): AssignBlock | null {
    const L = this.lem;
    // Waiting at a shore for the tide counts as walking (it's standing on its path).
    const walking = s === LState.WALK || s === LState.WAIT;
    switch (skill) {
      case "guide": {
        if (s === LState.GUIDE || L.pendingGuide[i]) return "already";
        if (!walking) return "busy";
        // One guide to a junction or shore: a second there would only stand about.
        const n = this.guideSpot(i);
        return n >= 0 && this.guideAt(n) >= 0 ? "guided" : null;
      }
      case "builder": case "basher": case "digger": return L.kit[i] ? "already" : walking ? null : "busy";
      case "floater": return L.flags[i]! & FLAG_FLOATER ? "already" : null;
      case "climber": return L.flags[i]! & FLAG_CLIMBER ? "already" : null;
      case "wisp": return L.flags[i]! & FLAG_WISP ? "already" : null;
      case "lantern": return L.flags[i]! & FLAG_LANTERN ? "already" : null;
      case "kite": return L.flags[i]! & FLAG_KITE ? "already" : null;
      case "bomber": return L.fuse[i]! >= 0 ? "already" : null;
      case "prism": return L.kit[i] ? "already" : walking ? null : "busy";
      case "raft": return L.flags[i]! & FLAG_RAFT ? "already" : null;
    }
  }

  /**
   * Where driftling i would stand if made a guide now: the shore it waits at, the junction just
   * ahead (it walks on to it), or -1 for right here, mid-path.
   */
  private guideSpot(i: number): number {
    const L = this.lem;
    if (L.state[i] === LState.WAIT) return this.shoreOf(i);
    const E = this.level.edges[L.edge[i]!]!;
    const ahead = L.dir[i]! > 0 ? edgeLen(E) - L.s[i]! : L.s[i]!;
    return ahead <= GUIDE_SNAP ? (L.dir[i]! > 0 ? E.b : E.a) : -1;
  }

  /** World position of driftling i (Q). */
  posOf(i: number): QVec {
    const L = this.lem;
    return edgePoint(this.level.edges[L.edge[i]!]!, L.s[i]!);
  }

  /** The node driftling i stands at as a guide (or -1). */
  guideNode(i: number) {
    return this.lem.state[i] === LState.GUIDE ? this.lem.gNode[i]! : -1;
  }

  /** Every edge touching node n, with the direction you'd walk it leaving n. */
  edgesAt(n: number): { edge: number; dir: 1 | -1 }[] {
    const out: { edge: number; dir: 1 | -1 }[] = [];
    this.level.edges.forEach((e, k) => {
      if (e.a === n) out.push({ edge: k, dir: 1 });
      else if (e.b === n) out.push({ edge: k, dir: -1 });
    });
    return out;
  }

  /** Driftlings still on their way (guides standing at their posts don't count: once only
   * they are left, the level is over — release a guide in time to bring it home too). */
  get active() {
    let n = 0;
    for (let i = 0; i < this.stats.spawned; i++) {
      const s = this.lem.state[i]!;
      if (s !== LState.DEAD && s !== LState.SAVED && s !== LState.GUIDE) n++;
    }
    return n;
  }

  // ─── Step ──────────────────────────────────────────────────────────────────

  step(): SimEvent[] {
    this.events = [];
    if (this.finished) return this.events;
    this.applyDue();
    // At the start, say where the light already shines (the renderer draws its beams).
    if (this.tick === 0 && this.litPoint.includes(1)) this.emitLight();
    this.spawn();
    this.gates();
    this.tides();
    const L = this.lem;
    for (let i = 0; i < this.stats.spawned; i++) {
      const s = L.state[i]!;
      if (s === LState.DEAD || s === LState.SAVED) continue;
      this.update(i);
    }
    this.tick++;
    const allOut = this.stats.spawned === this.level.driftlings || this.nuked;
    if ((allOut && this.active === 0) || this.tick >= this.level.timeLimit) this.finished = true;
    return this.events;
  }

  /**
   * Apply the inputs due by now without running the tick: the first thing a step does anyway.
   * The game calls it while the Driftlings wait at the portal (tick 0, before the first step),
   * so a signpost planted then stands at once; the step that follows finds them done, and the run
   * plays out exactly as if they had waited for it. Returns what they did.
   */
  settle(): SimEvent[] {
    this.events = [];
    if (!this.finished) this.applyDue();
    return this.events;
  }

  private applyDue() {
    if (!this.inputs.length) return;
    const now = this.inputs.filter((i) => i.tick <= this.tick);
    this.inputs = this.inputs.filter((i) => i.tick > this.tick);
    for (const inp of now) this.apply(inp);
  }

  snapshot(): Snapshot {
    return {
      tick: this.tick, lem: this.lem.clone(), open: this.open.slice(), used: this.used.slice(), taken: this.taken.slice(), posts: this.posts.slice(), skills: { ...this.skills },
      stats: { ...this.stats, exitTicks: [...this.stats.exitTicks], routes: [...this.stats.routes] as Stats["routes"] }, rate: this.rate, nextSpawn: this.nextSpawn, nuked: this.nuked, finished: this.finished,
      prisms: this.prisms.slice(), litPoint: this.litPoint.slice(), litBeam: this.litBeam.slice(),
    };
  }

  restore(s: Snapshot) {
    this.tick = s.tick;
    this.lem = s.lem.clone();
    this.open = s.open.slice();
    this.used = s.used.slice();
    this.taken = s.taken.slice();
    this.posts = s.posts.slice();
    this.skills = { ...s.skills };
    this.stats = { ...s.stats, exitTicks: [...s.stats.exitTicks], routes: [...s.stats.routes] as Stats["routes"] };
    this.rate = s.rate;
    this.nextSpawn = s.nextSpawn;
    this.nuked = s.nuked;
    this.finished = s.finished;
    this.prisms = s.prisms.slice();
    this.litPoint = s.litPoint.slice();
    this.litBeam = s.litBeam.slice();
    this.inputs = [];
  }

  /** FNV-1a over everything that matters. */
  hash(): number {
    let h = 0x811c9dc5;
    const mix = (v: number) => {
      h = Math.imul(h ^ (v & 0xffff), 0x01000193);
      h = Math.imul(h ^ ((v >>> 16) & 0xffff), 0x01000193);
    };
    const L = this.lem;
    for (let i = 0; i < this.stats.spawned; i++) {
      mix(L.edge[i]!); mix(L.s[i]!); mix(L.dir[i]! + 2); mix(L.state[i]!); mix(L.timer[i]!);
      mix(L.kit[i]! | (L.flags[i]! << 4)); mix(L.fuse[i]!); mix(L.gNode[i]!); mix(L.gEdge[i]!);
      // The shore of a tide crossing (only out on one, so other levels' hashes stay as they were).
      if (L.shore[i]! >= 0) mix(0x100000 + L.shore[i]!);
    }
    for (let k = 0; k < this.open.length; k++) mix(this.open[k]! | (this.used[k]! << 1));
    for (let k = 0; k < this.posts.length; k++) if (this.posts[k]! >= 0) mix(k * 4096 + this.posts[k]!);
    // Prisms and light (nothing to mix on levels without them, so their hashes stay as they were).
    for (let k = 0; k < this.prisms.length; k++) if (this.prisms[k]) mix(0x40000 + k);
    for (let k = 0; k < this.litBeam.length; k++) if (this.litBeam[k]) mix(0x80000 + k);
    mix(this.tick); mix(this.stats.saved); mix(this.stats.dead);
    return h >>> 0;
  }

  // ─── Internals ─────────────────────────────────────────────────────────────

  private emit(e: SimEvent) {
    this.events.push(e);
  }

  private apply(inp: Input) {
    const L = this.lem;
    switch (inp.kind) {
      case "nuke": {
        if (this.nuked) return;
        this.nuked = true;
        for (let i = 0; i < this.stats.spawned; i++) {
          const s = L.state[i]!;
          if (s !== LState.DEAD && s !== LState.SAVED && s !== LState.EXITING && L.fuse[i]! < 0) L.fuse[i] = 60 + ((i * 7) % 30);
        }
        return;
      }
      case "rate":
        this.rate = Math.max(1, Math.min(99, inp.rate | 0));
        return;
      case "point": {
        const i = inp.driftling;
        if (L.state[i] !== LState.GUIDE || L.gNode[i]! < 0) return;
        if (this.edgesAt(L.gNode[i]!).some((x) => x.edge === inp.edge)) {
          L.gEdge[i] = inp.edge;
          this.emit({ t: "guide", id: i, node: L.gNode[i]!, edge: inp.edge });
        }
        return;
      }
      case "post": {
        // A guide already stands there: point it. Else plant (or re-point) a signpost.
        const n = inp.node;
        if (n < 0 || n >= this.posts.length || !this.edgesAt(n).some((x) => x.edge === inp.edge)) return;
        const g = this.guideAt(n);
        if (g >= 0) {
          L.gEdge[g] = inp.edge;
          this.emit({ t: "guide", id: g, node: n, edge: inp.edge });
          return;
        }
        if (this.posts[n]! < 0 && this.left("guide") <= 0) return;
        this.posts[n] = inp.edge;
        this.emit({ t: "post", node: n, edge: inp.edge });
        return;
      }
      case "unpost": {
        const n = inp.node;
        if (n < 0 || n >= this.posts.length) return;
        if (this.posts[n]! >= 0) {
          this.posts[n] = -1;
          this.emit({ t: "unpost", node: n });
          return;
        }
        const g = this.guideAt(n);
        if (g >= 0) this.apply({ tick: inp.tick, kind: "release", driftling: g });
        return;
      }
      case "release": {
        const i = inp.driftling;
        if (L.state[i] !== LState.GUIDE) return;
        this.emit({ t: "release", id: i });
        const n = L.gNode[i]!;
        L.gNode[i] = -1;
        L.state[i] = LState.WALK;
        // At a junction it sets off along the way it pointed; mid-path it just walks on.
        if (n >= 0) this.atNode(i, n, L.gEdge[i]! >= 0 ? L.gEdge[i]! : L.edge[i]!, true);
        return;
      }
      case "assign": {
        const i = inp.driftling, skill = inp.skill;
        if (!this.canAssign(i, skill)) return;
        this.skills[skill] = (this.skills[skill] ?? 0) - 1;
        this.stats.skillsUsed++;
        this.emit({ t: "assign", id: i, skill });
        switch (skill) {
          case "guide": {
            // Waiting at a tide's shore: it stands guide at that shore, pointing out over the water.
            if (L.state[i] === LState.WAIT) return this.standGuide(i, this.shoreOf(i), L.edge[i]!);
            // Near a junction: walk on and stand there. Otherwise: stand here, turning people back.
            if (this.guideSpot(i) >= 0) L.pendingGuide[i] = 1;
            else {
              L.state[i] = LState.GUIDE;
              L.gNode[i] = -1;
              L.gEdge[i] = L.edge[i]!;
              this.emit({ t: "guide", id: i, node: -1, edge: L.edge[i]! });
            }
            return;
          }
          case "builder": case "basher": case "digger": case "prism":
            L.kit[i] = KIT_OF[skill]!;
            return;
          case "floater": L.flags[i] = L.flags[i]! | FLAG_FLOATER; return;
          case "climber": L.flags[i] = L.flags[i]! | FLAG_CLIMBER; return;
          case "wisp": L.flags[i] = L.flags[i]! | FLAG_WISP; return;
          case "lantern": L.flags[i] = L.flags[i]! | FLAG_LANTERN; return;
          case "kite": L.flags[i] = L.flags[i]! | FLAG_KITE; return;
          case "bomber": L.fuse[i] = BOMB_FUSE; return;
          case "raft":
            L.flags[i] = L.flags[i]! | FLAG_RAFT;
            // Waiting at a flooded crossing: it pushes off straight away (and in the queue for a
            // dry one, it doesn't wait its turn). Being washed back: it climbs aboard and paddles
            // on, the way it was heading (as a raft caught by the flood does).
            if (L.state[i] === LState.WAIT && !this.flooded(L.edge[i]!)) L.state[i] = LState.WALK;
            else if (L.state[i] === LState.WAIT || L.state[i] === LState.WASH) {
              L.state[i] = LState.PADDLE;
              this.emit({ t: "paddle", id: i, edge: L.edge[i]! });
            }
            return;
        }
      }
    }
  }

  private spawn() {
    const lv = this.level;
    if (this.nuked || this.stats.spawned >= lv.driftlings || this.tick < this.nextSpawn) return;
    const i = this.stats.spawned++;
    const L = this.lem;
    const e = lv.edges[lv.entrance.edge]!;
    L.edge[i] = lv.entrance.edge;
    L.dir[i] = e.a === lv.entrance.node ? 1 : -1;
    L.s[i] = L.dir[i]! > 0 ? 0 : edgeLen(e);
    L.shore[i] = e.kind === "tide" ? lv.entrance.node : -1;
    L.speed[i] = WALK_SPEED - 1 + (h32(this.seed, i, 8) % 3);
    L.state[i] = LState.ARRIVE;
    L.timer[i] = ARRIVE_TICKS;
    this.emit({ t: "spawn", id: i });
    // Release rate 50 = the level's interval; 99 ≈ a fifth of it; 1 ≈ twice it.
    const interval = Math.max(12, Math.trunc((lv.releaseInterval * (100 - this.rate) * 2) / 100));
    this.nextSpawn = this.tick + interval;
  }

  /** Gates follow their switches: open while a guide stands on the switch. */
  private gates() {
    const lv = this.level;
    for (let k = 0; k < lv.edges.length; k++) {
      const E = lv.edges[k]!;
      if (E.kind !== "gate" || E.pad === undefined) continue;
      const held = this.guideAt(E.pad) >= 0 ? 1 : 0;
      if (held === this.open[k]) continue;
      this.open[k] = held;
      this.emit({ t: "gate", edge: k, open: held === 1 });
    }
  }

  /**
   * Tide crossings follow their cycles: open while the sandbar is dry. The tide is a pure function
   * of the tick (nothing more to snapshot); `open` keeps it so the hash and the renderer see it.
   */
  private tides() {
    const lv = this.level;
    for (let k = 0; k < lv.edges.length; k++) {
      const E = lv.edges[k]!;
      if (E.kind !== "tide" || !E.tide) continue;
      const dry = tideDry(E.tide, this.tick) ? 1 : 0;
      if (dry === this.open[k]) continue;
      this.open[k] = dry;
      this.emit({ t: "tide", edge: k, high: dry === 0 });
    }
  }

  /** Is edge e a tide crossing under water right now? */
  flooded(e: number): boolean {
    return this.level.edges[e]!.kind === "tide" && this.open[e] === 0;
  }

  /**
   * The shore a driftling on a tide crossing stepped onto the sand from: where a flood washes it
   * back to, and where it waits. (Whichever way it's heading: a guide out on the sand may have
   * turned it round.)
   */
  private shoreOf(i: number): number {
    const L = this.lem, E = this.level.edges[L.edge[i]!]!, n = L.shore[i]!;
    return n === E.a || n === E.b ? n : L.dir[i]! > 0 ? E.a : E.b;
  }

  /** Where shore n of edge e is along it (Q): 0 at its `a` end, its length at `b`. */
  private shoreS(e: number, n: number): number {
    const E = this.level.edges[e]!;
    return n === E.a ? 0 : edgeLen(E);
  }

  /**
   * Caught out on a crossing as the tide comes in: a raft paddles on; anyone else is washed back
   * to the shore it came from. One still standing on that shore (it set foot on the sand just as
   * the water came in) simply waits there.
   */
  private flood(i: number) {
    const L = this.lem, e = L.edge[i]!;
    if (L.flags[i]! & FLAG_RAFT) {
      L.state[i] = LState.PADDLE;
      this.emit({ t: "paddle", id: i, edge: e });
      return;
    }
    const n = this.shoreOf(i);
    if (L.s[i] === this.shoreS(e, n)) return this.standAtShore(i, n);
    L.state[i] = LState.WASH;
    this.emit({ t: "wash", id: i, edge: e });
  }

  /** Floating back to the shore it set off from (at its own pace, whichever way it faced). */
  private washBack(i: number) {
    const L = this.lem, e = L.edge[i]!, n = this.shoreOf(i), to = this.shoreS(e, n), s = L.s[i]!;
    if (Math.abs(to - s) > WASH_SPEED) {
      L.s[i] = s + (to > s ? WASH_SPEED : -WASH_SPEED);
      return;
    }
    L.s[i] = to;
    this.emit({ t: "ashore", id: i, edge: e });
    this.standAtShore(i, n);
  }

  /**
   * On shore n of its tide crossing while the water's in: it waits there, facing out over the
   * water. (Should that shore be home, it's home: nobody waits on the doorstep.)
   */
  private standAtShore(i: number, n: number) {
    const L = this.lem, e = L.edge[i]!;
    L.dir[i] = this.level.edges[e]!.a === n ? 1 : -1;
    if (this.level.nodes[n]!.exit) return this.atNode(i, n, e, false);
    this.wait(i, e);
  }

  /** Stand waiting at the shore (it joins the back of the queue there: its ticket is the tick). */
  private wait(i: number, e: number) {
    this.lem.state[i] = LState.WAIT;
    this.lem.timer[i] = this.tick;
    this.emit({ t: "wait", id: i, edge: e });
  }

  /**
   * Waiting at the shore of a crossing: once the water's gone out, the queue steps onto the sand
   * in single file (see QUEUE_GAP). A signpost planted at the shore, or a guide there pointing
   * another way, changes its mind; a raft-bearer never waits, it pushes off.
   */
  private waitAtShore(i: number) {
    const L = this.lem, e = L.edge[i]!, flooded = this.flooded(e);
    if (L.flags[i]! & FLAG_RAFT) {
      if (!flooded) {
        L.state[i] = LState.WALK;
        return;
      }
      L.state[i] = LState.PADDLE;
      this.emit({ t: "paddle", id: i, edge: e });
      return;
    }
    const n = this.shoreOf(i);
    if (this.takePost(i, n)) return;
    const g = this.guideAt(n);
    if (g >= 0 && g !== i) {
      const to = L.gEdge[g]!;
      if (to >= 0 && to !== e) {
        const w = this.way(i, to, n);
        if (w && (w.open || w.opener)) return this.take(i, n, to, w.dir, w.open);
      }
    }
    if (!flooded && this.nextOff(i, n, e)) L.state[i] = LState.WALK;
  }

  /** Is anyone queueing at shore n of crossing e? */
  private queued(n: number, e: number): boolean {
    const L = this.lem;
    for (let j = 0; j < this.stats.spawned; j++) if (L.state[j] === LState.WAIT && L.edge[j] === e && this.shoreOf(j) === n) return true;
    return false;
  }

  /**
   * Is it waiting driftling i's turn to step onto the sand at shore n of crossing e: first in the
   * queue there (by ticket, then number), with the one before it already a pace out, and still
   * time to get across before the sea comes back? (The queue watches the water: once there isn't,
   * the rest wait for the next low tide rather than be caught out.)
   */
  private nextOff(i: number, n: number, e: number): boolean {
    const L = this.lem, E = this.level.edges[e]!;
    if (E.tide && Math.ceil(edgeLen(E) / L.speed[i]!) >= E.tide.dry - tideAt(E.tide, this.tick)) return false;
    const s0 = this.shoreS(e, n), out = E.a === n ? 1 : -1;
    for (let j = 0; j < this.stats.spawned; j++) {
      if (j === i || L.edge[j] !== e) continue;
      const st = L.state[j];
      if (st === LState.WAIT) {
        if (this.shoreOf(j) === n && (L.timer[j]! < L.timer[i]! || (L.timer[j] === L.timer[i] && j < i))) return false;
      } else if (st === LState.WALK && L.dir[j] === out && Math.abs(L.s[j]! - s0) < QUEUE_GAP) return false;
    }
    return true;
  }

  /** Is light point p lit (so what it powers works)? */
  powered(p: number | undefined): boolean {
    return p !== undefined && this.litPoint[p] === 1;
  }

  /** The light point standing at node n, or -1. */
  lightPointAt(n: number): number {
    return this.pointAt[n] ?? -1;
  }

  /**
   * Work out the light again (at the start, and whenever a prism is set down), then open or
   * close the doors it powers. Light only changes when prisms do, so this is rare.
   */
  private relight(events: boolean) {
    const g = this.level.light;
    if (!g) return;
    const { beams, points } = shine(g, this.lanesAtPoint, (p) => {
      const n = g.node[p]!;
      return n >= 0 && this.prisms[n] === 1;
    });
    let changed = false;
    for (let k = 0; k < beams.length && !changed; k++) if (beams[k] !== this.litBeam[k]) changed = true;
    for (let k = 0; k < points.length && !changed; k++) if (points[k] !== this.litPoint[k]) changed = true;
    this.litBeam = beams;
    this.litPoint = points;
    if (changed && events) this.emitLight();
    const lv = this.level;
    for (let k = 0; k < lv.edges.length; k++) {
      const E = lv.edges[k]!;
      if (E.kind !== "door") continue;
      const open = this.powered(E.power) ? 1 : 0;
      if (open === this.open[k]) continue;
      this.open[k] = open;
      if (events) this.emit({ t: "door", edge: k, open: open === 1 });
    }
  }

  private emitLight() {
    const beams: number[] = [], points: number[] = [];
    this.litBeam.forEach((v, k) => v && beams.push(k));
    this.litPoint.forEach((v, k) => v && points.push(k));
    this.emit({ t: "light", beams, points });
  }

  private kill(i: number, cause: Cause) {
    this.lem.state[i] = LState.DEAD;
    this.lem.cause[i] = cause;
    this.stats.dead++;
    this.emit({ t: "death", id: i, cause });
  }

  private update(i: number) {
    const L = this.lem;
    if (L.fuse[i]! >= 0 && L.state[i] !== LState.EXITING) {
      if (L.fuse[i] === 0) return this.explode(i);
      L.fuse[i] = L.fuse[i]! - 1;
    }
    switch (L.state[i] as LState) {
      case LState.ARRIVE:
        if (--L.timer[i]! <= 0) {
          L.state[i] = LState.WALK;
          this.emit({ t: "land", id: i });
        }
        return;
      case LState.WALK:
        if (this.flooded(L.edge[i]!)) return this.flood(i);
        return this.move(i, L.speed[i]!);
      case LState.WAIT: return this.waitAtShore(i);
      case LState.WASH: return this.washBack(i);
      case LState.PADDLE:
        // The water went out under a raft: it walks the rest of the way.
        if (this.level.edges[L.edge[i]!]!.kind === "tide" && !this.flooded(L.edge[i]!)) {
          L.state[i] = LState.WALK;
          this.emit({ t: "ashore", id: i, edge: L.edge[i]! });
          return this.move(i, L.speed[i]!);
        }
        return this.move(i, PADDLE_SPEED);
      case LState.GUIDE:
        // A guide standing out on a sandbar as the tide comes in lets go, and is washed back too.
        if (L.gNode[i]! < 0 && this.flooded(L.edge[i]!)) {
          this.emit({ t: "release", id: i });
          L.state[i] = LState.WALK;
          return this.flood(i);
        }
        return;
      case LState.FALL: L.vel[i] = Math.min(FALL_MAX, L.vel[i]! + GRAVITY); return this.move(i, L.vel[i]!);
      case LState.FLOAT: return this.move(i, FLOAT_SPEED);
      case LState.LIFT: return this.move(i, LIFT_SPEED);
      case LState.CLIMB: return this.move(i, CLIMB_SPEED);
      case LState.BOUNCE: return this.move(i, BOUNCE_SPEED);
      case LState.RIDE: return this.move(i, CART_SPEED);
      case LState.GLIDE: return this.move(i, GLIDE_SPEED);
      case LState.SOAR: return this.move(i, SOAR_SPEED);
      case LState.WARP: return this.warp(i);
      case LState.BUILD: case LState.BASH: case LState.DIG: return this.doWork(i);
      case LState.EXITING:
        if (--L.timer[i]! <= 0) L.state[i] = LState.SAVED;
        return;
      default: return;
    }
  }

  /** Advance along the current edge; arriving at its end, decide what's next. */
  private move(i: number, v: number) {
    const L = this.lem, e = this.level.edges[L.edge[i]!]!, len = edgeLen(e);
    const s0 = L.s[i]!;
    let s = s0 + L.dir[i]! * v;
    // A guide standing mid-path turns walkers back.
    if (L.state[i] === LState.WALK && this.hitsGuide(i, s0, s)) {
      L.dir[i] = -L.dir[i]! as 1 | -1;
      this.emit({ t: "turn", id: i });
      return;
    }
    this.collect(i, s0, s);
    if (s >= 0 && s <= len) {
      L.s[i] = s;
      return;
    }
    s = s < 0 ? 0 : len;
    L.s[i] = s;
    const node = s === 0 ? e.a : e.b;
    if (e.kind === "crumble") this.crumbleBehind(i, L.edge[i]!);
    // Coming off a drop, a lift or a climb: land (a long fall without an umbrella is fatal).
    const st = L.state[i]!;
    if (st === LState.FALL && (e.drop ?? 0) > SPLAT_HEIGHT && !(L.flags[i]! & FLAG_FLOATER)) return this.kill(i, Cause.SPLAT);
    if (st !== LState.WALK) {
      L.state[i] = LState.WALK;
      L.vel[i] = 0;
      // A raft beaches on the far shore; anything else lands.
      this.emit(st === LState.PADDLE ? { t: "ashore", id: i, edge: L.edge[i]! } : { t: "land", id: i });
    }
    this.atNode(i, node, L.edge[i]!, false);
  }

  /**
   * Warping between runes: exactly WARP_TICKS ticks, however long the edge. It drifts along
   * (for the renderer) without quite reaching the far rune, then steps out on the last tick.
   */
  private warp(i: number) {
    const L = this.lem, E = this.level.edges[L.edge[i]!]!, len = edgeLen(E);
    if (--L.timer[i]! > 0) {
      const s0 = L.s[i]!;
      const s = Math.max(0, Math.min(len, s0 + L.dir[i]! * Math.trunc((len + WARP_TICKS - 1) / WARP_TICKS)));
      this.collect(i, s0, s);
      L.s[i] = s;
      return;
    }
    this.move(i, len + 1);
  }

  /** Driftling i stepped off crumbling path e: if it's used up and nobody else is on it, it falls. */
  private crumbleBehind(i: number, e: number) {
    if (this.open[e] || this.used[e] === FALLEN) return;
    const L = this.lem;
    for (let j = 0; j < this.stats.spawned; j++) {
      if (j === i || L.edge[j] !== e) continue;
      const st = L.state[j]!;
      if (st !== LState.DEAD && st !== LState.SAVED && st !== LState.EXITING) return;
    }
    this.used[e] = FALLEN;
    this.emit({ t: "crumble", edge: e });
  }

  private hitsGuide(i: number, s0: number, s1: number): boolean {
    const L = this.lem, e = L.edge[i]!;
    const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
    for (let j = 0; j < this.stats.spawned; j++) {
      if (j === i || L.state[j] !== LState.GUIDE || L.gNode[j]! >= 0 || L.edge[j] !== e) continue;
      const g = L.s[j]!;
      // Only when walking into it (not while stepping away from it).
      if (g > lo && g <= hi) return true;
    }
    return false;
  }

  private collect(i: number, s0: number, s1: number) {
    const cs = this.level.collectibles;
    if (!cs) return;
    const e = this.lem.edge[i]!, lo = Math.min(s0, s1), hi = Math.max(s0, s1);
    cs.forEach((c, k) => {
      if (this.taken[k] || c.edge !== e || c.s < lo || c.s > hi) return;
      this.taken[k] = 1;
      this.stats.collected++;
      this.emit({ t: "collect", id: i, k });
    });
  }

  /** Can driftling i walk edge e leaving node n (and which way)? */
  private way(i: number, e: number, n: number): { dir: 1 | -1; open: boolean; opener: boolean } | null {
    const E = this.level.edges[e]!, L = this.lem;
    const dir: 1 | -1 = E.a === n ? 1 : -1;
    if (dir < 0 && E.oneWay) return null;
    const kitFor = LINKS[E.kind];
    if (kitFor !== undefined && !this.open[e]) return { dir, open: false, opener: L.kit[i] === kitFor };
    if (E.kind === "blast" && !this.open[e]) return { dir, open: false, opener: false };
    if (E.kind === "climb") return { dir, open: (L.flags[i]! & FLAG_CLIMBER) !== 0, opener: false };
    if (this.liftNeedsWisp(E)) return { dir, open: (L.flags[i]! & FLAG_WISP) !== 0, opener: false };
    // Only kites ride an updraft; a rune with power only works while its point is lit.
    if (E.kind === "updraft") return { dir, open: (L.flags[i]! & FLAG_KITE) !== 0, opener: false };
    // Only rafts cross a lagoon. (A tide crossing is the way on, dry or not: under water, walkers
    // wait at its shore.)
    if (E.kind === "lagoon") return { dir, open: (L.flags[i]! & FLAG_RAFT) !== 0, opener: false };
    if (E.kind === "rune" && E.power !== undefined && !this.powered(E.power)) return { dir, open: false, opener: false };
    // An unlit spirit bridge: only a lantern-bearer can step onto it (and lights it).
    if (E.kind === "spirit" && !this.open[e]) return { dir, open: false, opener: (L.flags[i]! & FLAG_LANTERN) !== 0 };
    if (E.kind === "gust") return { dir, open: (L.flags[i]! & FLAG_FLOATER) !== 0, opener: false };
    // A crumbling path that's used up, a gate nobody holds open, or a dark crystal door.
    if ((E.kind === "crumble" || E.kind === "gate" || E.kind === "door") && !this.open[e]) return { dir, open: false, opener: false };
    return { dir, open: true, opener: false };
  }

  /** A lift that only carries wisp-bearers right now: no float stone, and not lit by its power. */
  private liftNeedsWisp(E: PathEdge): boolean {
    if (E.kind !== "lift") return false;
    if (E.power !== undefined) return !this.powered(E.power);
    return !E.stone;
  }

  /**
   * Driftling i is at node n, having come along edge `inc`. Home? Stand as a guide? Otherwise
   * pick the way on: a guide's pointing, a link it can open, a climb or a wisp-lift it's
   * equipped for, the junction's default, the straightest open way — or back the way it came.
   * `leaving` (a released guide): `inc` is the way it wants to go, not the way it came.
   */
  private atNode(i: number, n: number, inc: number, leaving: boolean) {
    const L = this.lem, lv = this.level;
    if (lv.nodes[n]!.exit) {
      L.state[i] = LState.EXITING;
      L.timer[i] = EXIT_TICKS;
      L.fuse[i] = -1;
      this.stats.saved++;
      this.stats.routes[Math.min(2, L.route[i]!) as 0 | 1 | 2]++;
      this.stats.exitTicks.push(this.tick);
      this.emit({ t: "saved", id: i, tick: this.tick });
      return;
    }
    if (!leaving && this.takePost(i, n)) return;
    // Carrying a prism to a free prism spot: set it down here (the light shifts), and walk on.
    if (L.kit[i] === Kit.PRISM && lv.nodes[n]!.facet && !this.prisms[n]) {
      this.prisms[n] = 1;
      L.kit[i] = Kit.NONE;
      this.emit({ t: "prism", node: n, by: i });
      this.relight(true);
    }
    if (L.pendingGuide[i]) {
      L.pendingGuide[i] = 0;
      // Someone stood guide here first: the guide goes back in the bag, and it walks on.
      if (this.guideAt(n) >= 0) {
        this.skills.guide = (this.skills.guide ?? 0) + 1;
        this.stats.skillsUsed--;
      } else return this.standGuide(i, n, this.choose(i, n, inc) ?? inc);
    }
    if (leaving) {
      const w = this.way(i, inc, n);
      if (w && (w.open || w.opener)) return this.take(i, n, inc, w.dir, w.open);
    }
    const next = this.choose(i, n, leaving ? -1 : inc);
    if (next === null) {
      // Nowhere to go (a dead end they can't walk back along): stand and wait.
      L.state[i] = LState.WALK;
      return;
    }
    const w = this.way(i, next, n)!;
    if (next === inc && !leaving) this.emit({ t: "turn", id: i });
    this.take(i, n, next, w.dir, w.open);
  }

  /**
   * A signpost planted at node n: the first plain walker along takes it and stands there as its
   * guide (not one carrying a kit, an umbrella, a rope, a wisp, a raft or a fuse: they have jobs
   * of their own). True if driftling i took it.
   */
  private takePost(i: number, n: number): boolean {
    const L = this.lem;
    if (this.posts[n]! < 0 || L.pendingGuide[i] || L.kit[i] || L.flags[i] || L.fuse[i]! >= 0 || (this.skills.guide ?? 0) <= 0 || this.guideAt(n) >= 0) return false;
    this.skills.guide = this.skills.guide! - 1;
    this.stats.skillsUsed++;
    L.state[i] = LState.GUIDE;
    L.gNode[i] = n;
    L.gEdge[i] = this.posts[n]!;
    this.posts[n] = -1;
    this.emit({ t: "assign", id: i, skill: "guide" });
    this.emit({ t: "guide", id: i, node: n, edge: L.gEdge[i]! });
    return true;
  }

  /**
   * Driftling i stands guide at node n, pointing along `edge`. A signpost already planted there
   * (waiting for a guide) is its to hold: it points where the post did, and the post comes up.
   */
  private standGuide(i: number, n: number, edge: number) {
    const L = this.lem;
    if (this.posts[n]! >= 0) {
      edge = this.posts[n]!;
      this.posts[n] = -1;
      this.emit({ t: "unpost", node: n });
    }
    L.state[i] = LState.GUIDE;
    L.gNode[i] = n;
    L.gEdge[i] = edge;
    this.emit({ t: "guide", id: i, node: n, edge });
  }

  /** Which edge driftling i leaves node n by (null: none it can take). */
  private choose(i: number, n: number, inc: number): number | null {
    const L = this.lem, lv = this.level;
    const options = this.edgesAt(n).filter((x) => x.edge !== inc);
    const usable = (e: number) => {
      const w = this.way(i, e, n);
      return w !== null && (w.open || w.opener);
    };
    // 1. A guide standing here.
    for (let j = 0; j < this.stats.spawned; j++) {
      if (j === i || L.state[j] !== LState.GUIDE || L.gNode[j] !== n) continue;
      const g = L.gEdge[j]!;
      if (g === inc && inc >= 0) {
        const back = this.way(i, inc, n);
        if (back && back.open) return inc;
      } else if (g >= 0 && usable(g)) return g;
      break;
    }
    // 2. Something it's equipped for: a link to open, a wall to climb, a lift to float up, a
    // gust to glide, an updraft to ride or a lagoon to paddle.
    for (const o of options) {
      const E = lv.edges[o.edge]!, w = this.way(i, o.edge, n);
      if (!w) continue;
      if (w.opener) return o.edge;
      if (w.open && (E.kind === "climb" || this.liftNeedsWisp(E) || E.kind === "gust" || E.kind === "updraft" || E.kind === "lagoon")) return o.edge;
    }
    // 3. The junction's default.
    const d = inc >= 0 ? lv.defaults[n]?.[inc] : undefined;
    if (d !== undefined && usable(d) && this.way(i, d, n)!.open) return d;
    // 4. The straightest open way on.
    let best: number | null = null, bestDot = -Infinity;
    const [tx, tz] = inc >= 0 ? arrivalDir(lv.edges[inc]!, n) : [0, 0];
    for (const o of options) {
      const w = this.way(i, o.edge, n);
      if (!w || !w.open) continue;
      const [ox, oz] = departDir(lv.edges[o.edge]!, n);
      const dot = tx * ox + tz * oz;
      if (dot > bestDot) {
        bestDot = dot;
        best = o.edge;
      }
    }
    if (best !== null) return best;
    // 5. Back the way it came.
    if (inc >= 0) {
      const back = this.way(i, inc, n);
      if (back && back.open) return inc;
    }
    return null;
  }

  /** Set off along edge e from node n (opening it first if it's a closed link). */
  private take(i: number, n: number, e: number, dir: 1 | -1, open: boolean) {
    const L = this.lem, E = this.level.edges[e]!;
    L.edge[i] = e;
    L.dir[i] = dir;
    L.s[i] = dir > 0 ? 0 : edgeLen(E);
    L.vel[i] = 0;
    L.shore[i] = E.kind === "tide" ? n : -1;
    if (E.route) L.route[i] = Math.max(L.route[i]!, ROUTE_TIER[E.route]!);
    if (!open && E.kind === "spirit") {
      // A lantern touches the spirit glass: it wakes and stays solid.
      this.open[e] = 1;
      this.stats.linksOpened++;
      this.emit({ t: "lit", edge: e, by: i });
      this.emit({ t: "open", edge: e, by: i });
      L.state[i] = LState.WALK;
      return;
    }
    if (!open) {
      // Open the link: builders lay planks, bashers tunnel, diggers dig down — step by step.
      const kind = E.kind as "bridge" | "tunnel" | "dig";
      const w = WORK[kind];
      L.state[i] = kind === "bridge" ? LState.BUILD : kind === "tunnel" ? LState.BASH : LState.DIG;
      L.work[i] = 0;
      L.workN[i] = Math.max(1, Math.ceil(edgeLen(E) / w.span));
      L.timer[i] = w.ticks;
      return;
    }
    switch (E.kind) {
      case "crumble": {
        // One more crossing used: when none are left, nobody else may step on.
        const left = Math.max(0, (E.crossings ?? CRUMBLE_CROSSINGS) - ++this.used[e]!);
        if (left === 0) this.open[e] = 0;
        this.emit({ t: "crack", edge: e, by: i, left });
        L.state[i] = LState.WALK;
        return;
      }
      case "drop":
        L.state[i] = L.flags[i]! & FLAG_FLOATER ? LState.FLOAT : LState.FALL;
        if (L.state[i] === LState.FLOAT) this.emit({ t: "float", id: i });
        return;
      case "dig": L.state[i] = LState.FALL; return;
      case "lift":
        L.state[i] = LState.LIFT;
        this.emit({ t: "lift", id: i, stone: !!E.stone });
        return;
      case "climb": L.state[i] = LState.CLIMB; return;
      case "bounce":
        L.state[i] = LState.BOUNCE;
        this.emit({ t: "bounce", id: i });
        return;
      case "cart":
        L.state[i] = LState.RIDE;
        this.emit({ t: "ride", id: i, edge: e });
        return;
      case "gust":
        L.state[i] = LState.GLIDE;
        this.emit({ t: "glide", id: i });
        return;
      case "updraft":
        L.state[i] = LState.SOAR;
        this.emit({ t: "soar", id: i });
        return;
      case "rune":
        L.state[i] = LState.WARP;
        L.timer[i] = WARP_TICKS;
        this.emit({ t: "warp", id: i, edge: e });
        return;
      case "tide":
        // Dry: across it walks (behind anyone still queueing to step off). Under water: a raft
        // paddles over; anyone else waits at the shore.
        if (L.flags[i]! & FLAG_RAFT) {
          if (this.open[e]) L.state[i] = LState.WALK;
          else {
            L.state[i] = LState.PADDLE;
            this.emit({ t: "paddle", id: i, edge: e });
          }
        } else if (this.open[e] && !this.queued(n, e)) L.state[i] = LState.WALK;
        else this.wait(i, e);
        return;
      case "lagoon":
        L.state[i] = LState.PADDLE;
        this.emit({ t: "paddle", id: i, edge: e });
        return;
      default: L.state[i] = LState.WALK;
    }
  }

  private doWork(i: number) {
    const L = this.lem, e = L.edge[i]!, E = this.level.edges[e]!;
    if (--L.timer[i]! > 0) return;
    const kind = E.kind as "bridge" | "tunnel" | "dig";
    const k = ++L.work[i]!, n = L.workN[i]!, len = edgeLen(E);
    // It works its way along as the link takes shape.
    const at = Math.trunc((len * k) / n);
    L.s[i] = L.dir[i]! > 0 ? at : len - at;
    this.emit({ t: "work", id: i, edge: e, kind, k, n, pos: edgePoint(E, L.s[i]!) });
    if (k < n) {
      L.timer[i] = WORK[kind].ticks;
      return;
    }
    this.open[e] = 1;
    L.kit[i] = Kit.NONE;
    this.stats.linksOpened++;
    this.emit({ t: "open", edge: e, by: i });
    // Done: carry on along the far side (a dug shaft drops them to its bottom).
    L.s[i] = L.dir[i]! > 0 ? len : 0;
    L.state[i] = LState.WALK;
    this.atNode(i, L.dir[i]! > 0 ? E.b : E.a, e, false);
  }

  private explode(i: number) {
    const L = this.lem, lv = this.level;
    const p = this.posOf(i);
    const opened: number[] = [];
    lv.edges.forEach((E, k) => {
      if (E.kind !== "blast" || this.open[k]) return;
      const m = blastPoint(E);
      const dx = m[0] - p[0], dy = m[1] - p[1], dz = m[2] - p[2];
      if (dx * dx + dy * dy + dz * dz <= BOMB_R * BOMB_R) {
        this.open[k] = 1;
        opened.push(k);
        this.stats.linksOpened++;
        this.emit({ t: "open", edge: k, by: i });
      }
    });
    if (opened.length) this.stats.heroes++;
    // A guide that goes off frees its post.
    L.gNode[i] = -1;
    this.emit({ t: "explode", id: i, pos: p, opened });
    this.kill(i, Cause.EXPLODED);
  }
}

const FIRST_SPAWN = 45;
/** A crumbling path holds this many crossings unless the level says otherwise. */
export const CRUMBLE_CROSSINGS = 3;
/** `used` of a crumbling path that has fallen away. */
const FALLEN = 255;

/** How many ticks into its cycle a tide crossing is at `tick` (0 … period − 1). */
export function tideAt(c: TideCycle, tick: number): number {
  const p = Math.max(1, c.period);
  return (((tick + c.phase) % p) + p) % p;
}

/** Is a tide crossing's sandbar dry at `tick`? */
export function tideDry(c: TideCycle, tick: number): boolean {
  return tideAt(c, tick) < c.dry;
}

export function edgeLen(e: PathEdge): number {
  return e.cum[e.cum.length - 1]!;
}

/** The point at distance s along edge e (Q, linear between samples). */
export function edgePoint(e: PathEdge, s: number): QVec {
  const c = e.cum;
  if (s <= 0) return [...e.pts[0]!] as QVec;
  const last = c.length - 1;
  if (s >= c[last]!) return [...e.pts[last]!] as QVec;
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (c[mid]! <= s) lo = mid;
    else hi = mid;
  }
  const a = e.pts[lo]!, b = e.pts[hi]!, span = c[hi]! - c[lo]!;
  const t = span > 0 ? s - c[lo]! : 0;
  return [a[0] + Math.trunc(((b[0] - a[0]) * t) / (span || 1)), a[1] + Math.trunc(((b[1] - a[1]) * t) / (span || 1)), a[2] + Math.trunc(((b[2] - a[2]) * t) / (span || 1))];
}

/** Horizontal direction of travel arriving at node n along edge e (unnormalised). */
function arrivalDir(e: PathEdge, n: number): [number, number] {
  const p = e.pts, k = p.length;
  const [a, b] = e.b === n ? [p[Math.max(0, k - 4)]!, p[k - 1]!] : [p[Math.min(k - 1, 3)]!, p[0]!];
  return norm(b[0] - a[0], b[2] - a[2]);
}
/** Horizontal direction leaving node n along edge e. */
function departDir(e: PathEdge, n: number): [number, number] {
  const p = e.pts, k = p.length;
  const [a, b] = e.a === n ? [p[0]!, p[Math.min(k - 1, 3)]!] : [p[k - 1]!, p[Math.max(0, k - 4)]!];
  return norm(b[0] - a[0], b[2] - a[2]);
}
/** Scale a direction to about 1024 long (integer; exact enough for comparing turns). */
function norm(x: number, z: number): [number, number] {
  const l = Math.max(Math.abs(x), Math.abs(z), 1);
  return [Math.trunc((x * 1024) / l), Math.trunc((z * 1024) / l)];
}

/** The direction (Q, unnormalised) edge e sets off in from its `a` end. */
export function departDirOf(e: PathEdge): [number, number, number] {
  const a = e.pts[0]!, b = e.pts[Math.min(e.pts.length - 1, 4)]!;
  return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
}

/** Where a blast edge's crumbly wall stands: a little way in from its `a` end (where the
 * driftlings can reach it), or its middle if it's short. */
export function blastPoint(e: PathEdge): QVec {
  return edgePoint(e, Math.min(1229, Math.trunc(edgeLen(e) / 2)));
}
