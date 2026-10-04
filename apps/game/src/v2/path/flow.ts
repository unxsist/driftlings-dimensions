import { SPLAT_HEIGHT, type PathLevel, type PathSim } from "@driftlings/pathsim";

/** One stretch of a route: edge `edge` walked from its `a` end (dir 1) or its `b` end (-1). */
export interface Leg {
  edge: number;
  dir: 1 | -1;
}

/** How a route ends. */
export type RouteEnd = "home" | "fall" | "stuck" | "loop" | "junction" | "link";

/** A link a plain walker can't take: it needs a skill (or something else) first. */
const NEEDS: ReadonlySet<string> = new Set(["bridge", "tunnel", "dig", "blast", "climb", "updraft", "lagoon", "gust"]);

/**
 * Where a plain Driftling (no kit, no umbrella, no rope) goes from here, as the sim would send it:
 * the guide or signpost standing at each junction, else the junction's default, else the
 * straightest open way, else back the way it came. Read from the sim's state now (links opened,
 * signposts planted, gates held, the tide), never changing it. For the path hints: the crowd's
 * route from the portal, and where each way out of a junction leads.
 */
export class Flow {
  /** Each node's edges. */
  private at: number[][];
  /** Nodes where three or more paths meet. */
  readonly junction: Uint8Array;

  constructor(private level: PathLevel) {
    this.at = level.nodes.map(() => []);
    level.edges.forEach((E, e) => {
      this.at[E.a]!.push(e);
      this.at[E.b]!.push(e);
    });
    this.junction = new Uint8Array(level.nodes.length);
    this.at.forEach((es, n) => (this.junction[n] = es.length >= 3 && !level.nodes[n]!.exit ? 1 : 0));
  }

  /** Whether a plain walker may set off along edge e from node n now (and which way). */
  open(sim: PathSim, e: number, n: number): 1 | -1 | 0 {
    const E = this.level.edges[e]!, dir: 1 | -1 = E.a === n ? 1 : -1;
    if (dir < 0 && E.oneWay) return 0;
    if (NEEDS.has(E.kind) && !sim.open[e]) return 0;
    if (E.kind === "climb" || E.kind === "updraft" || E.kind === "lagoon" || E.kind === "gust") return 0;
    if (E.kind === "lift") return E.power !== undefined ? (sim.powered(E.power) ? dir : 0) : E.stone ? dir : 0;
    if (E.kind === "rune" && E.power !== undefined && !sim.powered(E.power)) return 0;
    if ((E.kind === "spirit" || E.kind === "crumble" || E.kind === "gate" || E.kind === "door") && !sim.open[e]) return 0;
    return dir;
  }

  /** The way out of node n a plain walker takes, having come along `inc` (-1: none). */
  next(sim: PathSim, n: number, inc: number): number | null {
    const lv = this.level;
    const usable = (e: number) => e !== inc && this.open(sim, e, n) !== 0;
    // A guide standing here, or a signpost waiting for one.
    const g = sim.guideAt(n);
    const pointed = g >= 0 ? sim.lem.gEdge[g]! : sim.posts[n]!;
    if (pointed >= 0 && (usable(pointed) || (pointed === inc && this.open(sim, inc, n) !== 0))) return pointed;
    const d = inc >= 0 ? lv.defaults[n]?.[inc] : undefined;
    if (d !== undefined && usable(d)) return d;
    let best: number | null = null, bestDot = -Infinity;
    const [tx, tz] = inc >= 0 ? this.dirAt(inc, n, true) : [0, 0];
    for (const e of this.at[n]!) {
      if (!usable(e)) continue;
      const [ox, oz] = this.dirAt(e, n, false);
      const dot = tx * ox + tz * oz;
      if (dot > bestDot) [best, bestDot] = [e, dot];
    }
    if (best !== null) return best;
    return inc >= 0 && this.open(sim, inc, n) !== 0 ? inc : null;
  }

  /** The flat direction of edge e at node n: arriving there (`arriving`) or leaving it. */
  private dirAt(e: number, n: number, arriving: boolean): [number, number] {
    const p = this.level.edges[e]!.pts, k = p.length, atA = this.level.edges[e]!.a === n;
    const [from, to] = atA ? [p[0]!, p[Math.min(k - 1, 3)]!] : [p[k - 1]!, p[Math.max(0, k - 4)]!];
    let x = to[0] - from[0], z = to[2] - from[2];
    if (arriving) [x, z] = [-x, -z];
    const l = Math.hypot(x, z) || 1;
    return [x / l, z / l];
  }

  /**
   * The route from node n setting off along edge e (or, with e = -1, as a walker arriving there
   * would choose). `stopAt`: end at the next junction or link a skill must open (a way's preview).
   */
  route(sim: PathSim, n: number, e: number, stopAt = false): { legs: Leg[]; end: RouteEnd } {
    const lv = this.level, legs: Leg[] = [], seen = new Set<string>();
    let node = n, edge = e >= 0 ? e : this.next(sim, n, -1);
    let inc = -1;
    for (let guard = 0; guard < 400; guard++) {
      if (edge === null) return { legs, end: "stuck" };
      const E = lv.edges[edge]!, dir = this.open(sim, edge, node);
      if (dir === 0) return { legs, end: "link" };
      const key = `${edge}:${dir}`;
      if (seen.has(key)) return { legs, end: "loop" };
      seen.add(key);
      legs.push({ edge, dir });
      if (E.kind === "drop" && (E.drop ?? 0) > SPLAT_HEIGHT) return { legs, end: "fall" };
      const far = dir > 0 ? E.b : E.a;
      if (lv.nodes[far]!.exit) return { legs, end: "home" };
      if (stopAt && this.junction[far]) return { legs, end: "junction" };
      inc = edge;
      node = far;
      edge = this.next(sim, node, inc);
      if (stopAt && edge !== null && this.open(sim, edge, node) === 0) return { legs, end: "link" };
    }
    return { legs, end: "loop" };
  }

  /** The crowd's route from the portal, as things stand. */
  crowd(sim: PathSim): { legs: Leg[]; end: RouteEnd } {
    const { node, edge } = this.level.entrance;
    return this.route(sim, node, edge);
  }

  /** The edges at node n, and those a walker can set off along now. */
  edgesAt(n: number): number[] {
    return this.at[n]!;
  }
}
