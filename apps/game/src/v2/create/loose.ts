import { TPS, bakeEdge, edgeLen, type EdgeKind, type PathLevel } from "@driftlings/pathsim";
import {
  BASE_Y, DEFAULT_MARGIN, DEFAULT_WIDTH, ONE_WAY, TerrainGen, edgeShape, groundKind, placeDecor, sceneOf, tideCycle,
  type Compiled, type EdgeGeo, type Generated, type LevelSpec,
} from "@driftlings/levels3";

type V3 = [number, number, number];

/**
 * A level compiled loosely, for its island only: what `compile()` makes of the paths and points
 * (the very same shapes, so the island is the one the level will have), but without checking the
 * level first. The editor's island follows every edit, even while the level is half-made (no
 * home yet, a point not joined up); paths to points that don't exist are left out.
 */
export function looseCompile(spec: LevelSpec): Compiled {
  const nodeNames = Object.keys(spec.nodes);
  const nodePos: V3[] = nodeNames.map((n) => {
    const s = spec.nodes[n]!;
    return [s.at[0], BASE_Y + s.h, s.at[1]];
  });
  const geos: EdgeGeo[] = [];
  const edges: PathLevel["edges"] = [];
  for (const e of spec.edges) {
    const a = nodeNames.indexOf(e.from), b = nodeNames.indexOf(e.to);
    if (a < 0 || b < 0 || a === b) continue;
    const kind: EdgeKind = e.kind ?? "walk";
    const pe = bakeEdge(a, b, kind, edgeShape(kind, nodePos[a]!, nodePos[b]!, e.via ?? []), { oneWay: ONE_WAY.includes(kind) });
    if (kind === "tide") pe.tide = tideCycle(e.tide, edgeLen(pe));
    edges.push(pe);
    geos.push({
      kind: groundKind(kind), link: kind, name: e.name ?? `${e.from}-${e.to}`, from: e.from, to: e.to, pts: pe.pts.map((p) => [p[0] / 1024, p[1] / 1024, p[2] / 1024] as V3),
      width: e.width ?? DEFAULT_WIDTH, margin: e.margin ?? DEFAULT_MARGIN, cave: !!e.cave, deck: !!e.deck,
    });
  }
  const ent = Math.max(0, nodeNames.findIndex((n) => spec.nodes[n]!.entrance));
  // Out of the portal onto a plain path, as compile() does (any path while there's none yet).
  const touches = (e: PathLevel["edges"][number]) => e.a === ent || e.b === ent;
  const walkIn = edges.findIndex((e) => touches(e) && e.kind === "walk");
  const level: PathLevel = {
    id: spec.id, name: spec.name,
    nodes: nodeNames.map((n, k) => ({ pos: nodePos[k]!.map((v) => Math.round(v * 1024)) as V3, ...(spec.nodes[n]!.exit ? { exit: true } : {}) })),
    edges, defaults: {},
    entrance: { node: ent, edge: Math.max(0, walkIn >= 0 ? walkIn : edges.findIndex(touches)) },
    driftlings: spec.driftlings, saveQuota: spec.quota, releaseInterval: Math.round(spec.release * TPS), skills: spec.skills,
    timeLimit: 600 * TPS, parTime: Math.round(spec.par * TPS), stars: spec.stars,
  };
  return { spec, level, nodeNames, nodePos, edges: geos, lightNames: [] };
}

/** The island side of `generate()` for a level that may not compile yet. */
export function looseGenerate(spec: LevelSpec): Generated {
  const compiled = looseCompile(spec);
  const terrain = new TerrainGen(compiled);
  return { spec, compiled, level: compiled.level, terrain, scene: sceneOf(terrain), decor: placeDecor(compiled, terrain) };
}

/**
 * What of a level shapes its island (paths, points, meadows, brooks, the scenery settings):
 * when this is unchanged, the island needn't be grown again.
 */
export function islandKey(spec: LevelSpec): string {
  return JSON.stringify([
    spec.id,
    Object.entries(spec.nodes).map(([k, n]) => [k, n.at, n.h, !!n.void, !!n.entrance, !!n.exit, !!n.lantern]),
    spec.edges.map((e) => [e.from, e.to, e.kind ?? "walk", e.via ?? [], e.width, e.margin, !!e.cave, !!e.deck]),
    spec.lands ?? [], spec.brooks ?? [], spec.decor ?? {},
  ]);
}
