import { TPS, bakeEdge, bakeLight, dcos, dhypot, dsin, type EdgeKind, type LightGraph, type PathLevel, type QVec, type TideCycle } from "@driftlings/pathsim";
import { BASE_Y, DEFAULT_MARGIN, DEFAULT_WIDTH, TIDE_DEFAULT, type EdgeSpec, type LevelSpec } from "./spec";
import { LevelError, errorsOf, validate } from "./validate";

type V3 = [number, number, number];

/** An edge's shape for the terrain generator (world units). */
export interface EdgeGeo {
  /**
   * What the ground does along it. Sandbars and lagoons (tide, lagoon) are ground the island grows
   * along, like a path ("walk"): their water is drawn over that ground. `link` keeps the real kind.
   */
  kind: EdgeKind;
  /** The edge's own kind (the same as `kind` but for tide crossings and lagoons). */
  link: EdgeKind;
  name: string;
  from: string;
  to: string;
  /** Points along it, about a quarter unit apart. */
  pts: V3[];
  width: number;
  margin: number;
  cave: boolean;
  deck: boolean;
}

export interface Compiled {
  spec: LevelSpec;
  level: PathLevel;
  nodeNames: string[];
  nodePos: V3[];
  edges: EdgeGeo[];
  /** The light points' names (beacons first, then points on the light), in `level.light` order. */
  lightNames: string[];
}

/** Kinds that only go one way, from `from` to `to`. */
export const ONE_WAY: readonly EdgeKind[] = ["drop", "dig", "climb", "lift", "bounce", "cart", "gust", "updraft"];

/**
 * Turn a written level into the path graph the sim walks (and shapes for the generator).
 * Checks it first: a level with errors (see `validate()`) throws a LevelError listing them.
 */
export function compile(spec: LevelSpec): Compiled {
  const errors = errorsOf(validate(spec));
  if (errors.length) throw new LevelError(spec.id, errors);
  const nodeNames = Object.keys(spec.nodes);
  const idx = (n: string) => {
    const k = nodeNames.indexOf(n);
    if (k < 0) throw new Error(`${spec.id}: unknown node "${n}"`);
    return k;
  };
  const nodePos: V3[] = nodeNames.map((n) => {
    const s = spec.nodes[n]!;
    return [s.at[0], BASE_Y + s.h, s.at[1]];
  });
  const edgeName = (e: EdgeSpec) => e.name ?? `${e.from}-${e.to}`;
  const light = lightOf(spec, nodeNames, nodePos);
  const geos: EdgeGeo[] = [];
  const pathEdges = spec.edges.map((e) => {
    const kind = e.kind ?? "walk";
    const a = idx(e.from), b = idx(e.to);
    const ctrl = shape(kind, nodePos[a]!, nodePos[b]!, e.via ?? []);
    const drop = kind === "drop" ? nodePos[a]![1] - nodePos[b]![1] : undefined;
    const pe = bakeEdge(a, b, kind, ctrl, { oneWay: ONE_WAY.includes(kind), route: e.route, stone: e.stone, drop });
    if (kind === "crumble" && e.crossings !== undefined) pe.crossings = e.crossings;
    if (kind === "gate") {
      if (!e.pad) throw new Error(`${spec.id}: gate ${edgeName(e)} has no switch (pad)`);
      if (!spec.nodes[e.pad]?.switch) throw new Error(`${spec.id}: gate ${edgeName(e)}: "${e.pad}" isn't a switch node`);
      pe.pad = idx(e.pad);
    }
    if (e.power !== undefined) {
      const p = light.names.indexOf(e.power);
      if (p < 0) throw new Error(`${spec.id}: ${edgeName(e)} is powered by "${e.power}", which isn't a light point`);
      pe.power = p;
    }
    if (kind === "tide") pe.tide = tideCycle(e.tide);
    geos.push({
      kind: groundKind(kind), link: kind, name: edgeName(e), from: e.from, to: e.to, pts: pe.pts.map((p) => [p[0] / 1024, p[1] / 1024, p[2] / 1024] as V3),
      width: e.width ?? DEFAULT_WIDTH, margin: e.margin ?? DEFAULT_MARGIN, cave: !!e.cave, deck: !!e.deck,
    });
    return pe;
  });
  // An edge by name, or the edge between node n and neighbour m.
  const edgeRef = (ref: string, at?: string): number => {
    const byName = spec.edges.findIndex((e) => e.name === ref);
    if (byName >= 0) return byName;
    if (at !== undefined) {
      const k = spec.edges.findIndex((e) => (e.from === at && e.to === ref) || (e.to === at && e.from === ref));
      if (k >= 0) return k;
    }
    const k = spec.edges.findIndex((e) => edgeName(e) === ref);
    if (k >= 0) return k;
    throw new Error(`${spec.id}: unknown edge "${ref}"${at ? ` at ${at}` : ""}`);
  };
  const defaults: PathLevel["defaults"] = {};
  for (const d of spec.defaults ?? []) {
    const n = idx(d.node);
    (defaults[n] ??= {})[edgeRef(d.from, d.node)] = edgeRef(d.to, d.node);
  }
  const entranceNode = nodeNames.findIndex((n) => spec.nodes[n]!.entrance);
  if (entranceNode < 0) throw new Error(`${spec.id}: no entrance node`);
  const entranceEdge = pathEdges.findIndex((e) => e.a === entranceNode || e.b === entranceNode);
  const level: PathLevel = {
    id: spec.id,
    name: spec.name,
    hint: spec.hint,
    nodes: nodeNames.map((n, k) => ({
      pos: nodePos[k]!.map((v) => Math.round(v * 1024)) as [number, number, number],
      ...(spec.nodes[n]!.exit ? { exit: true } : {}), ...(spec.nodes[n]!.switch ? { pad: true } : {}), ...(spec.nodes[n]!.facet ? { facet: true } : {}),
    })),
    edges: pathEdges,
    defaults,
    entrance: { node: entranceNode, edge: entranceEdge },
    collectibles: (spec.collectibles ?? []).map((c) => {
      const e = edgeRef(c.edge);
      const cum = pathEdges[e]!.cum;
      return { edge: e, s: Math.round(cum[cum.length - 1]! * c.at) };
    }),
    driftlings: spec.driftlings,
    saveQuota: spec.quota,
    perfect: spec.perfect,
    releaseInterval: Math.round(spec.release * TPS),
    skills: spec.skills,
    // Cozy: running out of time never loses a level. The limit is only a safety net for a level
    // left running with nobody able to get anywhere: at least ten minutes, and four times par.
    timeLimit: Math.round(Math.max(spec.time, spec.par * 4, 600) * TPS),
    parTime: Math.round(spec.par * TPS),
    stars: spec.stars,
  };
  if (light.graph) level.light = light.graph;
  return { spec, level, nodeNames, nodePos, edges: geos, lightNames: light.names };
}

/** Kinds whose path runs through water (Coral Cove): the island grows along them as ground. */
export const WATER_KINDS: readonly EdgeKind[] = ["tide", "lagoon"];
/** What the ground does along an edge of this kind (EdgeGeo.kind): water runs over ground. */
export const groundKind = (kind: EdgeKind): EdgeKind => (WATER_KINDS.includes(kind) ? "walk" : kind);

/** A tide crossing's cycle in ticks (from seconds; the level's, or TIDE_DEFAULT). */
export function tideCycle(t: EdgeSpec["tide"]): TideCycle {
  const period = Math.max(2, Math.round((t?.period ?? TIDE_DEFAULT.period) * TPS));
  const dry = Math.min(period - 1, Math.max(1, Math.round((t?.dry ?? TIDE_DEFAULT.dry) * TPS)));
  const phase = ((Math.round((t?.phase ?? TIDE_DEFAULT.phase) * TPS) % period) + period) % period;
  return { period, dry, phase };
}

/**
 * The light graph: beacons (in the order written), then the path points the light names (in
 * node order) become light points; lanes and sources by index. No light, no graph (so levels
 * without light compile, and fingerprint, exactly as before).
 */
function lightOf(spec: LevelSpec, nodeNames: string[], nodePos: V3[]): { graph?: LightGraph; names: string[] } {
  const beacons = spec.beacons ?? {};
  const named = new Set<string>([...(spec.light?.sources ?? []), ...(spec.light?.lanes ?? []).flat()]);
  for (const e of spec.edges) if (e.power !== undefined) named.add(e.power);
  const own = (n: string) => Object.prototype.hasOwnProperty.call(beacons, n);
  const names = [...Object.keys(beacons), ...nodeNames.filter((n) => named.has(n) && !own(n))];
  if (!names.length) return { names };
  const q = (v: number) => Math.round(v * 1024);
  const points: QVec[] = names.map((n) => {
    const b = own(n) ? beacons[n] : undefined;
    const p: V3 = b ? [b.at[0], BASE_Y + b.h, b.at[1]] : nodePos[nodeNames.indexOf(n)]!;
    return [q(p[0]), q(p[1]), q(p[2])];
  });
  const node = names.map((n) => (own(n) ? -1 : nodeNames.indexOf(n)));
  const at = (n: string) => names.indexOf(n);
  const lanes = (spec.light?.lanes ?? []).map(([a, b]) => [at(a), at(b)] as [number, number]);
  const sources = (spec.light?.sources ?? []).map(at);
  return { graph: bakeLight(points, node, lanes, sources), names };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Control points for an edge from a to b. Walks bend through `via` (heights blended along the
 * way unless given); links take the shape of what happens on them. Deterministic maths only
 * (`dsin`, `dhypot`): these points become the sim's integers.
 */
function shape(kind: EdgeKind, a: V3, b: V3, via: ([number, number] | [number, number, number])[]): V3[] {
  const at = (t: number, y: number): V3 => [lerp(a[0], b[0], t), y, lerp(a[2], b[2], t)];
  switch (kind) {
    case "drop": {
      // Off the lip, a little out, then down in a ballistic curve onto the landing.
      const out: V3[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        out.push(at(Math.min(1, t * 1.15), a[1] + (b[1] - a[1]) * t * t));
      }
      out[8] = b;
      return out;
    }
    case "climb":
      // Across to the foot of the face, straight up it, over the top.
      return [a, at(0.4, a[1]), at(0.46, lerp(a[1], b[1], 0.5)), at(0.52, b[1]), b];
    case "lift":
      // Up a column of light, drifting forward as it rises.
      return [a, at(0.25, lerp(a[1], b[1], 0.2)), at(0.5, lerp(a[1], b[1], 0.6)), at(0.75, lerp(a[1], b[1], 0.92)), b];
    case "dig":
      return [a, at(0.5, lerp(a[1], b[1], 0.5)), b];
    case "rune":
      // Straight from stone to stone: the warp is drawn as a shimmer between them.
      return [a, b];
    case "updraft": {
      // Up the column of wind, curling over onto the ledge at the top (a quarter circle).
      const out: V3[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = (k / 8) * (Math.PI / 2);
        out.push(at(1 - dcos(t), lerp(a[1], b[1], dsin(t))));
      }
      out[0] = a;
      out[8] = b;
      return out;
    }
    case "bounce": {
      // Thrown up in a high arc over the lip, landing on the ledge.
      const out: V3[] = [];
      const peak = Math.max(a[1], b[1]) + 2.2;
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        // A parabola through a (t=0), the peak (t≈0.6) and b (t=1).
        const y = (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * (peak * 1.25 - 0.125 * (a[1] + b[1])) + t * t * b[1];
        out.push(at(t, y));
      }
      out[10] = b;
      return out;
    }
    case "gust": {
      // Lifted a little by the wind, drifting across, settling onto the far side.
      const out: V3[] = [];
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        out.push(at(t, lerp(a[1], b[1], t) + dsin(t * Math.PI) * 1.6));
      }
      out[10] = b;
      return out;
    }
    default: {
      // Walks, bridges, tunnels: through the bends; heights blend smoothly by distance.
      const xz: [number, number, number | undefined][] = [[a[0], a[2], a[1]], ...via.map((v) => [v[0], v[1], v[2] === undefined ? undefined : v[2] + BASE_Y] as [number, number, number | undefined]), [b[0], b[2], b[1]]];
      const d = [0];
      for (let k = 1; k < xz.length; k++) d.push(d[k - 1]! + dhypot(xz[k]![0] - xz[k - 1]![0], xz[k]![1] - xz[k - 1]![1]));
      const total = d[d.length - 1]! || 1;
      return xz.map(([x, z, y], k) => [x, y ?? lerp(a[1], b[1], smooth(d[k]! / total)), z]);
    }
  }
}

/**
 * An edge's control points as `compile()` shapes them (world units, y including BASE_Y): for the
 * editor, which draws paths while a level is still half-made (and so won't compile yet).
 */
export const edgeShape = shape;
