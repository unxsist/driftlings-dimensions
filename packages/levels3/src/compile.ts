import { TPS, bakeEdge, bakeLight, edgeLen, type EdgeKind, type LightGraph, type PathLevel, type QVec } from "@driftlings/pathsim";
import { shape } from "./shape";
import { BASE_Y, DEFAULT_MARGIN, DEFAULT_WIDTH, type EdgeSpec, type LevelSpec } from "./spec";
import { tideCycle } from "./tide";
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
    if (kind === "tide") pe.tide = tideCycle(e.tide, edgeLen(pe));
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
  // Out of the portal onto a plain path (validate makes sure there is one): Driftlings start
  // walking, so they mustn't start on water, a wall or a gap.
  const entranceEdge = pathEdges.findIndex((e) => (e.a === entranceNode || e.b === entranceNode) && e.kind === "walk");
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

/**
 * An edge's control points as `compile()` shapes them (world units, y including BASE_Y): for the
 * editor, which draws paths while a level is still half-made (and so won't compile yet).
 */
export const edgeShape = shape;
