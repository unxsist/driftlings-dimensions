import { ACTOR_BUBBLE as FLAG_BUBBLE, ACTOR_CLIMBER as C2, ACTOR_FLOATER as F2, ACTOR_KITE as K2, ACTOR_LANTERN as LN2, ACTOR_PRISM as P2, ACTOR_RAFT as R2, ActorState as S2, SIGNPOST, type ActorArrays, type ActorView } from "../actors/actorView";
import { WARP_TICKS, FLAG_CLIMBER, FLAG_FLOATER, FLAG_KITE, FLAG_LANTERN, FLAG_RAFT, Kit, LState, SPLAT_HEIGHT, edgePoint, h32, type PathLevel, type PathSim } from "@driftlings/pathsim";
import { bodyOfEdge, waterBodies, waterLevel, type WaterBody } from "./tideWater";
import { Footing } from "../actors/footing";
import type { AirPaths } from "./airPaths";
import type { GroundProbe } from "../terrain/groundProbe";
import type { EdgeKind } from "@driftlings/pathsim";

/** How a Driftling in sim state `st` on an edge of `kind` meets the world (actors/footing.ts). */
function footingOf(st: LState, kind: EdgeKind): Footing {
  switch (st) {
    case LState.DIG: return Footing.DIG;
    case LState.WALK: case LState.GUIDE: case LState.WAIT: case LState.BUILD: case LState.BASH: case LState.WARP:
      return kind === "bridge" || kind === "crumble" || kind === "spirit" ? Footing.DECK : Footing.GROUND;
    case LState.FALL: return kind === "dig" ? Footing.SHAFT : Footing.AIR;
    case LState.WASH: case LState.PADDLE: return Footing.WATER;
    default: return Footing.AIR;
  }
}

const Q = 1024;
/** How far above its node the portal hangs (driftlings drift down from it). */
export const PORTAL_UP = 5.5;
const ARRIVE_TICKS = 50;

/**
 * The path sim, seen the way the driftling renderer (SimDriftlings) reads a sim: world positions,
 * a heading, and an animation state per driftling. Walkers sway gently either side of their
 * path so the crowd reads as a loose, living single file rather than beads on a wire.
 */
export class PathView implements ActorView {
  lem: ActorArrays;
  stats = { spawned: 0 };
  tick = 0;
  /** Each walker's offset to one side of its line (world units, x and z). */
  private swayX: Float32Array;
  private swayZ: Float32Array;
  private cliff: Uint8Array;
  /** Coral Cove: the water bodies, each edge's body, and where each Driftling stands back from it. */
  readonly water: WaterBody[];
  private waterOf: Int16Array;
  private offX: Float32Array;
  private offZ: Float32Array;
  /** Where arriving driftlings come out of (the portal's core, Q); they drift down to the path. */
  arriveFrom: [number, number, number] | null = null;

  /** Where a flight's shaped line puts a Driftling (scratch). */
  private flight = [0, 0, 0];

  /** `air`: the drawn lines of the links that leave the ground (shaped clear of the rock). */
  constructor(public sim: PathSim, private air: AirPaths | null = null, private ground: GroundProbe | null = null) {
    const n = sim.level.driftlings;
    this.lem = {
      n,
      x: new Int32Array(n), y: new Int32Array(n), z: new Int32Array(n),
      heading: new Int16Array(n), face: new Int16Array(n),
      state: new Uint8Array(n), flags: new Uint8Array(n), fuse: new Int16Array(n).fill(-1), count: new Int16Array(n), timer: new Int32Array(n),
      speed: new Uint8Array(n), pause: new Int16Array(n), fallStart: new Int32Array(n), fear: new Uint8Array(n), ground: new Uint8Array(n), water: new Float32Array(n).fill(NaN),
    };
    this.swayX = new Float32Array(n);
    this.swayZ = new Float32Array(n);
    // Nodes where a deadly drop begins (as far as an umbrella-less walker is concerned).
    this.cliff = new Uint8Array(sim.level.nodes.length);
    for (const e of sim.level.edges) if (e.kind === "drop" && (e.drop ?? 0) > SPLAT_HEIGHT) this.cliff[e.a] = 1;
    this.water = waterBodies(sim.level);
    this.waterOf = bodyOfEdge(sim.level, this.water);
    this.offX = new Float32Array(n);
    this.offZ = new Float32Array(n);
    this.sync();
  }

  /** Refresh from the path sim (call after every step, and after a restore). */
  sync() {
    const P = this.sim, L = P.lem, V = this.lem, lv = P.level;
    this.stats.spawned = P.stats.spawned;
    this.tick = P.tick;
    for (let i = 0; i < P.stats.spawned; i++) {
      const E = lv.edges[L.edge[i]!]!;
      const st = L.state[i]! as LState;
      let p = edgePoint(E, L.s[i]!);
      // Off the ground (a fall, a lift, a climb…): along the link's line as drawn, clear of the rock.
      const flying = st === LState.FALL || st === LState.FLOAT || st === LState.LIFT || st === LState.CLIMB || st === LState.BOUNCE || st === LState.GLIDE || st === LState.SOAR;
      if (flying && this.air?.at(L.edge[i]!, L.s[i]!, this.flight)) p = [this.flight[0]!, this.flight[1]!, this.flight[2]!];
      // Heading: along the path the way it's going (kept when climbing straight up).
      const ahead = edgePoint(E, L.s[i]! + L.dir[i]! * 200), behind = edgePoint(E, L.s[i]! - L.dir[i]! * 200);
      const dx = ahead[0] - behind[0], dz = ahead[2] - behind[2];
      let heading = V.heading[i]!;
      if (Math.abs(dx) + Math.abs(dz) > 40) heading = headingOf(dx, dz);
      if (st === LState.GUIDE && L.gNode[i]! >= 0) {
        // A guide stands at its junction facing the way it points.
        p = lv.nodes[L.gNode[i]!]!.pos;
        const g = L.gEdge[i]!;
        if (g >= 0) heading = departHeading(lv, g, L.gNode[i]!);
      }
      // Loose single file: a personal offset to one side of the line, drifting slowly as they go.
      // (Eased in the world rather than kept as a side of the way it's going: a walker turning
      // round drifts across the path instead of jumping to its other side.)
      const walking = st === LState.WALK || st === LState.GUIDE;
      const want = walking ? (((h32(P.seed, i, 11) % 1000) / 1000 - 0.5) * 0.55 + Math.sin(L.s[i]! / 1400 + i * 1.7) * 0.12) : 0;
      const a = (heading / 4096) * Math.PI * 2;
      this.swayX[i] = this.swayX[i]! + (Math.cos(a) * want - this.swayX[i]!) * 0.08;
      this.swayZ[i] = this.swayZ[i]! + (-Math.sin(a) * want - this.swayZ[i]!) * 0.08;
      const x = p[0] + Math.round(this.swayX[i]! * Q);
      let y = p[1];
      const z = p[2] + Math.round(this.swayZ[i]! * Q);
      let state: number = S2.WALK, flags = 0, count = 0, timer = 0, fallStart = y, wantX = 0, wantZ = 0, water = NaN;
      if (L.flags[i]! & FLAG_FLOATER) flags |= F2;
      if (L.flags[i]! & FLAG_CLIMBER) flags |= C2;
      if (L.flags[i]! & FLAG_LANTERN) flags |= LN2;
      if (L.flags[i]! & FLAG_KITE) flags |= K2;
      if (L.flags[i]! & FLAG_RAFT) flags |= R2;
      if (L.kit[i] === Kit.PRISM) flags |= P2;
      switch (st) {
        case LState.ARRIVE: {
          // Drifting out of the portal's core in a bubble, down onto the path.
          state = S2.FALL;
          flags |= FLAG_BUBBLE;
          const t = L.timer[i]! / ARRIVE_TICKS;
          if (this.arriveFrom) {
            const f = this.arriveFrom, k = t * t;
            V.x[i] = f[0] + Math.round((x - f[0]) * (1 - t));
            V.z[i] = f[2] + Math.round((z - f[2]) * (1 - t));
            y = y + Math.round((f[1] - y) * k);
          } else y += Math.round(PORTAL_UP * Q * t * t);
          fallStart = y;
          break;
        }
        case LState.GUIDE: state = S2.BLOCK; count = SIGNPOST; break;
        case LState.BUILD: state = S2.BUILD; count = (L.workN[i]! - L.work[i]!) * 3; break;
        case LState.BASH: state = S2.BASH; break;
        case LState.DIG: state = S2.DIG; break;
        case LState.FALL: state = S2.FALL; fallStart = y + 5000; break;
        case LState.FLOAT: state = S2.FALL; flags |= F2; fallStart = y + 5000; break;
        case LState.LIFT: state = S2.FALL; flags |= F2; fallStart = y + 5000; break;
        case LState.CLIMB: state = S2.CLIMB; break;
        case LState.BOUNCE: state = S2.FALL; fallStart = y + 5000; break;
        case LState.GLIDE: state = S2.FALL; flags |= F2; fallStart = y + 5000; break;
        case LState.SOAR: state = S2.SOAR; break;
        case LState.WARP: {
          // Sinking into the near rune, then (hidden) across, then rising from the far one: it
          // stands at whichever end it's at rather than drifting over the gap.
          state = S2.WARP;
          timer = L.timer[i]!;
          const far = timer <= WARP_TICKS / 2, fwd = L.dir[i]! > 0;
          const end = E.pts[far === fwd ? E.pts.length - 1 : 0]!;
          V.x[i] = end[0];
          V.z[i] = end[2];
          y = end[1];
          break;
        }
        case LState.RIDE: state = S2.WALK; break;
        case LState.WAIT: {
          // Waiting for low water: a little crowd on the shore, facing out over the water, in
          // rows of three by its place in the queue (the next to step onto the sand at the front).
          state = S2.WAIT;
          const n = L.dir[i]! > 0 ? E.a : E.b;
          heading = departHeading(lv, L.edge[i]!, n);
          const h = (heading / 4096) * Math.PI * 2, fx = Math.sin(h), fz = Math.cos(h);
          let rank = 0;
          for (let j = 0; j < P.stats.spawned; j++) {
            if (j === i || L.state[j] !== LState.WAIT || L.edge[j] !== L.edge[i] || L.dir[j] !== L.dir[i]) continue;
            if (L.timer[j]! < L.timer[i]! || (L.timer[j] === L.timer[i] && j < i)) rank++;
          }
          const jit = (k: number) => ((h32(P.seed, i, k) % 1000) / 1000 - 0.5) * 0.22;
          let back = 0.35 + Math.floor(rank / 3) * 0.5 + jit(21), side = ((rank % 3) - 1) * 0.55 + jit(22);
          // On the dry shore, not out in the sea: a place whose ground runs down under the path (a
          // beach sloping into the water) closes in toward the path, then steps further back.
          const g = this.ground, py = p[1] / Q;
          const low = () => {
            const f = g!.floor((x - (fx * back - fz * side) * Q) / Q, py, (z - (fz * back + fx * side) * Q) / Q, 0.5, 0.9);
            return f === null || f < py - 0.2;
          };
          for (let k = 0; g && k < 5 && low(); k++) {
            if (Math.abs(side) > 0.12) side *= 0.4;
            else back += 0.45;
          }
          wantX = (-fx * back + fz * side) * Q;
          wantZ = (-fz * back - fx * side) * Q;
          break;
        }
        case LState.WASH: case LState.PADDLE: {
          // Bobbing in the water, or riding a raft on it (on the path where that's above the water).
          state = st === LState.WASH ? S2.WASH : S2.PADDLE;
          const b = this.waterOf[L.edge[i]!]!;
          if (b >= 0) {
            const w = waterLevel(this.water[b]!, P.tick) * Q;
            y = st === LState.PADDLE ? Math.max(y, Math.round(w + 0.05 * Q)) : Math.max(y, Math.round(w - 0.2 * Q));
            water = w / Q;
          }
          break;
        }
        case LState.EXITING: state = S2.EXITING; timer = L.timer[i]!; break;
        case LState.SAVED: state = S2.SAVED; break;
        case LState.DEAD: state = S2.DEAD; break;
        default: state = S2.WALK;
      }
      // Stepping into (and out of) a place in the waiting crowd, a little at a time.
      this.offX[i] = this.offX[i]! + (wantX - this.offX[i]!) * 0.07;
      this.offZ[i] = this.offZ[i]! + (wantZ - this.offZ[i]!) * 0.07;
      if ((st !== LState.ARRIVE || !this.arriveFrom) && st !== LState.WARP) {
        V.x[i] = x + Math.round(this.offX[i]!);
        V.z[i] = z + Math.round(this.offZ[i]!);
      }
      V.y[i] = y;
      V.heading[i] = heading; V.face[i] = heading;
      V.state[i] = state; V.flags[i] = flags; V.fuse[i] = L.fuse[i]!; V.count[i] = count; V.timer[i] = timer;
      V.speed[i] = st === LState.RIDE ? 0 : L.speed[i]!; V.fallStart[i] = fallStart;
      // Teetering: walking the last stretch before a node where a deadly drop starts, no umbrella.
      let fear = 0;
      if (st === LState.WALK && !(L.flags[i]! & FLAG_FLOATER)) {
        const end = L.dir[i]! > 0 ? E.b : E.a, left = L.dir[i]! > 0 ? E.cum[E.cum.length - 1]! - L.s[i]! : L.s[i]!;
        fear = this.cliff[end] && left < 1.6 * Q ? 1 : 0;
      }
      V.fear[i] = fear;
      V.ground![i] = footingOf(st, E.kind);
      V.water![i] = water;
    }
  }

  /** World position (units) of driftling i, from the view. */
  pos(i: number): [number, number, number] {
    return [this.lem.x[i]! / Q, this.lem.y[i]! / Q, this.lem.z[i]! / Q];
  }
}

export function headingOf(dx: number, dz: number): number {
  return ((Math.round((Math.atan2(dx, dz) / (Math.PI * 2)) * 4096) % 4096) + 4096) % 4096;
}

/** Heading leaving node n along edge e. */
export function departHeading(lv: PathLevel, e: number, n: number): number {
  const E = lv.edges[e]!, p = E.pts, k = p.length;
  const [a, b] = E.a === n ? [p[0]!, p[Math.min(k - 1, 4)]!] : [p[k - 1]!, p[Math.max(0, k - 5)]!];
  return headingOf(b[0] - a[0], b[2] - a[2]);
}
