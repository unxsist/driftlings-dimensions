import { Color, Group, MeshStandardNodeMaterial, type Material, type Mesh, type MeshStandardMaterial, type Vector3 } from "three/webgpu";
import { attribute, color, dot, mix, vec3 } from "three/tsl";
import { fbm } from "@driftlings/field";
import { loadKit, partNow } from "./kits";
import { mergeStatic } from "../gfx/mergeStatic";
import { settings } from "../ui/settings";
import type { WorldDef } from "./worldDefs";
import type { Theme } from "./theme";
import type { Landmarks } from "./village";

/**
 * Homesteads and lush rims, for every level (the clutter kit, tools/blender/props_clutter.py):
 *
 * - **Homesteads**: little hand-placed-looking clusters. A yard by each home (woodpile, barrels,
 *   crates, a stump with an axe), a mailbox by the path home, pots and a planter by the cottages,
 *   a log seat and a planter by a junction or two, and out in the open meadow a vegetable patch
 *   with its washing line, a well, or hay and a cart by the windmill. Crystal levels get a small
 *   mining camp instead, the Cloud ruins urns and potted shrubs.
 * - **Greenery**: felt shrubs, ferns and lupins in clumps round the island's rim, at the trees'
 *   feet, along the paths and on the lips of the cliffs between tiers, and ivy curtains hanging
 *   over the rim and down the cliffs.
 *
 * Everything keeps off the paths and every other way the Driftlings go, the junctions, the brooks,
 * the trees and the props already standing, and is seeded by the island (the same every visit).
 * It's merged into a handful of meshes: the clutter shares one plain material (its colours are in
 * the vertex colours), the greenery another, with a little colour drift per plant.
 */

/** Something already standing on the island: what's placed here keeps `r` clear of it. */
export interface Footprint {
  x: number;
  z: number;
  r: number;
}

/** What a scattered world prop is, where (the hay goes by the windmill). */
export interface Standing extends Footprint {
  name: string;
}

/** Ground each clutter part covers (radius at scale 1). */
const ROOM: Record<string, number> = {
  barrel: 0.42, crate: 0.42, crates_stack: 0.95, woodpile: 1.0, log_bench: 0.8, stump_axe: 0.55, flower_pot: 0.28, flower_pot_b: 0.3,
  planter: 0.6, bucket: 0.3, cart: 0.95, hay_bale: 0.55, hay_bales: 1.1, well: 1.0, mailbox: 0.32, washing_line: 1.55, garden_patch: 1.3,
  picket_fence: 1.0, urn: 0.48, potted_shrub: 0.42, pick_stump: 0.55, crystal_crate: 0.42, lupins: 0.35, fern: 0.5,
};

/** One thing in a cluster, in the cluster's frame: +z faces the path it sits beside, x runs along it. */
interface Item {
  part: string;
  at: [number, number];
  /** Turn (radians) on top of the cluster's. */
  rot?: number;
  s?: number;
}
type Recipe = Item[];

const YARD: Recipe = [
  { part: "woodpile", at: [0, -0.7] },
  { part: "crates_stack", at: [-2.1, -0.3], rot: 0.35 },
  { part: "barrel", at: [1.5, -0.25] },
  { part: "barrel", at: [2.05, 0.45], s: 0.9 },
  { part: "stump_axe", at: [0.45, 1.25], rot: 2.2 },
  { part: "bucket", at: [1.35, 1.2] },
  { part: "flower_pot", at: [-1.15, 0.95] },
];
const PORCH: Recipe = [
  { part: "planter", at: [0, 0] },
  { part: "flower_pot", at: [-0.95, 0.2] },
  { part: "flower_pot_b", at: [0.95, 0.15] },
  { part: "barrel", at: [1.75, -0.35], s: 0.95 },
  { part: "bucket", at: [-1.65, -0.2] },
];
const REST: Recipe = [
  { part: "log_bench", at: [0, 0] },
  { part: "planter", at: [1.5, -0.55], rot: -0.35 },
  { part: "lupins", at: [-1.25, -0.25] },
  { part: "flower_pot_b", at: [-1.0, 0.55] },
];
const GARDEN: Recipe = [
  { part: "garden_patch", at: [0, 0] },
  { part: "picket_fence", at: [0, -1.0] },
  { part: "washing_line", at: [0.4, -2.6], rot: 0.12 },
  { part: "bucket", at: [1.7, 0.75] },
  { part: "hay_bale", at: [-2.0, -0.6], rot: 1.2 },
];
const WELL: Recipe = [
  { part: "well", at: [0, 0] },
  { part: "bucket", at: [1.05, 0.65] },
  { part: "flower_pot", at: [-1.0, 0.6] },
  { part: "lupins", at: [0.95, -0.75] },
  { part: "log_bench", at: [-0.3, 1.6], rot: 0.2, s: 0.9 },
];
const FARM: Recipe = [
  { part: "hay_bales", at: [0, 0] },
  { part: "cart", at: [2.4, 0.5], rot: 0.5 },
  { part: "hay_bale", at: [-1.75, 0.65], rot: 0.8 },
  { part: "crate", at: [1.35, -1.15], rot: 0.3 },
];
const CAMP: Recipe = [
  { part: "crates_stack", at: [0, -0.3] },
  { part: "crystal_crate", at: [1.45, 0.25], rot: 0.4 },
  { part: "barrel", at: [-1.4, 0.2] },
  { part: "pick_stump", at: [0.55, 1.35] },
  { part: "woodpile", at: [-0.4, -1.75], s: 0.9 },
  { part: "bucket", at: [2.05, -0.5] },
];
const TERRACE: Recipe = [
  { part: "urn", at: [-1.3, 0] },
  { part: "potted_shrub", at: [0, -0.2] },
  { part: "urn", at: [1.3, 0] },
];
const DOCK: Recipe = [
  { part: "crates_stack", at: [0, -0.2] },
  { part: "barrel", at: [1.55, 0.2] },
  { part: "crate", at: [-1.35, 0.3], rot: 0.4 },
  { part: "potted_shrub", at: [0.8, 1.25] },
  { part: "urn", at: [-0.7, 1.3], s: 0.9 },
];

/** Plants: which parts, how big, and whether they cast shadows. */
const PLANTS: Record<string, { s: [number, number]; shadow: boolean; room: number }> = {
  bush_a: { s: [0.95, 1.5], shadow: true, room: 0.62 },
  bush_b: { s: [0.9, 1.4], shadow: true, room: 0.55 },
  bush_c: { s: [0.9, 1.4], shadow: true, room: 0.68 },
  fern: { s: [0.9, 1.35], shadow: false, room: 0.45 },
  lupins: { s: [0.9, 1.3], shadow: false, room: 0.3 },
  ivy_hang: { s: [0.8, 1.1], shadow: false, room: 1.0 },
  ivy_short: { s: [0.8, 1.1], shadow: false, room: 0.6 },
};

/**
 * How lush each world's islands grow (shares of the Meadow's), and which plants. `recolour` (0…1)
 * turns the kit's greens into the world's own colour (the Crystal caverns' teal ferns and ivy).
 */
const GREEN: Partial<Record<Theme["id"], { rim: number; trees: number; paths: number; ivy: number; plants: string[]; tint: string; recolour: number }>> = {
  meadow: { rim: 1, trees: 1, paths: 1, ivy: 1, plants: ["bush_a", "bush_c", "bush_b", "fern", "lupins"], tint: "#ffffff", recolour: 0 },
  cloud: { rim: 0.45, trees: 0.4, paths: 0.5, ivy: 0.9, plants: ["bush_b", "bush_a", "lupins", "fern"], tint: "#ffffff", recolour: 0 },
  crystal: { rim: 0.4, trees: 0.6, paths: 0.4, ivy: 0.6, plants: ["fern"], tint: "#5fe0d8", recolour: 0.85 },
};

export interface HomesteadInput {
  def: WorldDef;
  theme: Theme;
  /** The ground paths (world points), and distance to the nearest one. */
  paths: Vector3[][];
  pathDist: (x: number, z: number) => number;
  /** What already stands on the island (rocks, the world's scatter, the level's props). */
  standing: Standing[];
  /** The level's homes, junctions and ways. */
  marks?: Landmarks;
}

export async function buildHomestead(o: HomesteadInput): Promise<Group | null> {
  const { def, theme } = o;
  const green = GREEN[theme.id];
  if (!green) return null;
  const parts = await loadKit("clutter");
  if (!parts.size) return null;
  const { cx, cz, rx, rz } = def.island;
  const [W, , D] = def.size;
  let seed = Math.round(cx * 113 + cz * 59) + 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  /** A slow 0…1 noise over the island (two octaves of value noise top out at ¾). */
  const slow = (x: number, z: number, k: number, off: number) => Math.min(1, fbm(x * k, off, z * k, 2) / 0.75);
  // Fewer plants on the lowest graphics preset.
  const lush = settings().graphics.preset === "low" ? 0.5 : 1;

  // ─── The island, as the placer sees it ─────────────────────────────────────────────────────────
  const h = (x: number, z: number) => def.heightAt(x, z);
  const onLand = (x: number, z: number) => !def.onLand || def.onLand(x, z);
  const edge = def.edgeAt ? (x: number, z: number) => def.edgeAt!(x, z) : null;
  /** Distance to a ground path: the terrain's own map (all ground kinds), else the trails. */
  const pm = def.pathMap;
  const pd = pm
    ? (x: number, z: number) => {
        const ix = Math.min(pm.nx - 1, Math.max(0, Math.floor(x / pm.cell))), iz = Math.min(pm.nz - 1, Math.max(0, Math.floor(z / pm.cell)));
        return Math.min(pm.dist[iz * pm.nx + ix]!, o.pathDist(x, z));
      }
    : o.pathDist;
  const brook = (x: number, z: number) => def.grassExclude(x, h(x, z), z);
  const marks = o.marks;
  const homes = marks?.homes ?? [];
  const entrances = marks?.entrances ?? [];
  const nodes = marks?.nodes ?? [];
  // Every way the Driftlings go (bridges, climbs, drops… not just the ground paths), on a coarse grid.
  const WAY_CELL = 2;
  const wayGrid = new Map<number, Vector3[]>();
  for (const p of marks?.ways ?? []) {
    const k = Math.floor(p.x / WAY_CELL) * 4096 + Math.floor(p.z / WAY_CELL);
    let b = wayGrid.get(k);
    if (!b) wayGrid.set(k, (b = []));
    b.push(p);
  }
  /** Is any way within r (r ≤ 2) of here? */
  const nearWay = (x: number, z: number, r: number) => {
    const gx = Math.floor(x / WAY_CELL), gz = Math.floor(z / WAY_CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of wayGrid.get((gx + i) * 4096 + gz + j) ?? []) if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true;
    return false;
  };
  const nearNode = (x: number, z: number, r: number) => nodes.some((n) => Math.hypot(n.x - x, n.z - z) < r);
  const flat = (x: number, z: number, r: number, tol: number) => {
    const y = h(x, z);
    return [[r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, -r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, r * 0.7]].every(
      ([dx, dz]) => onLand(x + dx!, z + dz!) && Math.abs(h(x + dx!, z + dz!) - y) < tol,
    );
  };
  /** Which way the nearest path lies from here (a unit vector in x, z). */
  const towardPath = (x: number, z: number): [number, number] => {
    const e = 0.6;
    const gx = pd(x + e, z) - pd(x - e, z), gz = pd(x, z + e) - pd(x, z - e);
    const l = Math.hypot(gx, gz);
    return l < 1e-4 ? [0, 1] : [-gx / l, -gz / l];
  };

  // What's standing, on a grid (the trees, rocks, scatter, props; then everything placed here).
  const TAKE_CELL = 3;
  const taken = new Map<number, Footprint[]>();
  const take = (f: Footprint) => {
    const k = Math.floor(f.x / TAKE_CELL) * 4096 + Math.floor(f.z / TAKE_CELL);
    let b = taken.get(k);
    if (!b) taken.set(k, (b = []));
    b.push(f);
  };
  /** Clear of everything standing, by r (plus their own room)? */
  const free = (x: number, z: number, r: number) => {
    const gx = Math.floor(x / TAKE_CELL), gz = Math.floor(z / TAKE_CELL);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const f of taken.get((gx + i) * 4096 + gz + j) ?? []) if (Math.hypot(f.x - x, f.z - z) < f.r + r) return false;
    return true;
  };
  for (const s of o.standing) take(s);
  for (const [x, z, , ,] of def.trees) take({ x, z, r: 0.9 });
  for (const hm of homes) take({ x: hm.x, z: hm.z, r: 3.4 });
  for (const e of entrances) take({ x: e.x, z: e.z, r: 2.6 });
  for (const [x, z, r] of def.clearings ?? []) take({ x, z, r });

  // ─── Putting things down ──────────────────────────────────────────────────────────────────────
  const clutter = new Group();
  clutter.name = "homestead";
  const leaves = new Group();
  leaves.name = "greenery";
  const tally: Record<string, number> = {};
  const put = (part: string, x: number, z: number, yaw: number, s: number, into: Group, sink = 0.04) => {
    const p = partNow(parts, part);
    if (!p) return null;
    tally[part] = (tally[part] ?? 0) + 1;
    p.position.set(x, h(x, z) - sink, z);
    p.rotation.y = yaw;
    p.scale.setScalar(s);
    into.add(p);
    return p;
  };

  /** Is there room for a thing of radius r here (on level ground, off every way)? */
  const roomFor = (x: number, z: number, r: number, y0: number | null, margin = 0.75) =>
    onLand(x, z) && !brook(x, z) && pd(x, z) > r + margin && !nearWay(x, z, r + 0.5) && free(x, z, r) && (y0 === null || Math.abs(h(x, z) - y0) < 0.6) && flat(x, z, Math.max(0.3, r * 0.8), 0.4);

  /**
   * Set a cluster down near `at` (between minD and maxD from it), beside a path (pathMin…pathMax
   * from it), facing it. The first thing in the recipe must fit, and most of the rest.
   */
  const cluster = (recipe: Recipe, at: { x: number; z: number }, minD: number, maxD: number, pathMin = 2, pathMax = 6.5) => {
    for (let tries = 0; tries < 140; tries++) {
      const a = rnd() * Math.PI * 2, d = lerp(minD, maxD, rnd());
      const x = at.x + Math.cos(a) * d, z = at.z + Math.sin(a) * d;
      const p0 = pd(x, z);
      if (p0 < pathMin || p0 > pathMax || !onLand(x, z) || nearNode(x, z, 2.6)) continue;
      const [tx, tz] = towardPath(x, z);
      const yaw = Math.atan2(tx, tz) + (rnd() - 0.5) * 0.3;
      const c = Math.cos(yaw), s = Math.sin(yaw), y0 = h(x, z);
      const fits: { it: Item; x: number; z: number }[] = [];
      for (const it of recipe) {
        const ix = x + it.at[0] * c + it.at[1] * s, iz = z - it.at[0] * s + it.at[1] * c;
        const r = (ROOM[it.part] ?? 0.5) * (it.s ?? 1);
        if (roomFor(ix, iz, r, y0) && fits.every((f) => Math.hypot(f.x - ix, f.z - iz) > r * 0.6)) fits.push({ it, x: ix, z: iz });
      }
      if (fits[0]?.it !== recipe[0] || fits.length < Math.ceil(recipe.length * 0.6)) continue;
      for (const f of fits) {
        const sc = (f.it.s ?? 1) * (0.94 + rnd() * 0.12);
        put(f.it.part, f.x, f.z, yaw + (f.it.rot ?? 0) + (rnd() - 0.5) * 0.25, sc, clutter);
        take({ x: f.x, z: f.z, r: (ROOM[f.it.part] ?? 0.5) * sc });
      }
      return { x, z };
    }
    return null;
  };

  const area = Math.PI * rx * rz;
  const scattered = o.standing.filter((s) => s.name);
  const meadow = theme.id === "meadow", crystal = theme.id === "crystal", cloud = theme.id === "cloud";

  // ─── Homesteads ──────────────────────────────────────────────────────────────────────────────
  for (const hm of homes.slice(0, 2)) {
    if (meadow) {
      cluster(YARD, hm, 4.2, 8, 1.9, 6);
      // The mailbox by the path home: at the path's edge, its door to the path.
      for (let tries = 0; tries < 120; tries++) {
        const a = rnd() * Math.PI * 2, d = lerp(3.8, 9, rnd());
        const x = hm.x + Math.cos(a) * d, z = hm.z + Math.sin(a) * d;
        const p0 = pd(x, z);
        if (p0 < 1.15 || p0 > 1.6 || nearNode(x, z, 3) || !roomFor(x, z, 0.32, null, 0.1)) continue;
        const [tx, tz] = towardPath(x, z);
        put("mailbox", x, z, Math.atan2(tz, -tx), 1, clutter, 0.02);
        take({ x, z, r: 0.45 });
        break;
      }
    } else if (crystal) cluster(CAMP, hm, 4.2, 8, 1.9, 6);
    else if (cloud) cluster(DOCK, hm, 4.2, 8, 1.9, 6);
  }
  // By the level's cottages: pots, a planter and a barrel.
  for (const s of scattered.filter((s) => s.name === "cottage").slice(0, 2)) if (meadow) cluster(PORCH, s, s.r + 0.9, s.r + 2.6, 1.6, 6);
  // A seat or two by the junctions (not the homes or the portal): those nearest the middle first.
  const junctions = nodes.filter((n) => !homes.some((m) => m.distanceTo(n) < 1) && !entrances.some((m) => m.distanceTo(n) < 1));
  junctions.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
  let rests = 0;
  for (const j of junctions) {
    if (rests >= (area > 900 ? 2 : 1)) break;
    if (cluster(meadow ? REST : crystal ? CAMP : TERRACE, j, 2.6, 4.5, 1.7, 4)) rests++;
  }
  // Hay and a cart by the windmill.
  if (meadow) for (const s of scattered.filter((s) => s.name === "windmill_body").slice(0, 1)) cluster(FARM, s, s.r + 1.5, s.r + 4.5, 2, 8);
  // Out in the open meadow: a vegetable patch and its washing line, a well, more hay.
  if (meadow) {
    const open = [GARDEN, WELL, FARM].slice(0, Math.max(1, Math.min(3, Math.round(area / 380))));
    for (const recipe of open) {
      for (let tries = 0; tries < 6; tries++) {
        const x = cx + (rnd() * 2 - 1) * rx * 0.8, z = cz + (rnd() * 2 - 1) * rz * 0.8;
        if (cluster(recipe, { x, z }, 0, 3, 3, 9)) break;
      }
    }
  }

  // ─── Greenery ────────────────────────────────────────────────────────────────────────────────
  const plant = (part: string, x: number, z: number, s: number, yaw = rnd() * Math.PI * 2, sink = 0.07, room = (PLANTS[part]?.room ?? 0.5) * s) => {
    const p = put(part, x, z, yaw, s, leaves, sink);
    if (!p) return null;
    const hue = Math.min(1, Math.max(0, slow(x, z, 0.09, 3.7) * 1.3 - 0.15 + (rnd() - 0.5) * 0.35));
    const lit = 0.9 + rnd() * 0.2;
    const shadow = PLANTS[part]?.shadow ?? false;
    p.traverse((c) => {
      const m = c as Mesh;
      if (!m.isMesh) return;
      m.userData.hue = hue;
      m.userData.lit = lit;
      m.castShadow = shadow;
    });
    take({ x, z, r: room });
    return p;
  };
  /** A plant for this spot: clumps of a kind (by a slow noise), now and then something else. */
  const kindAt = (x: number, z: number) => {
    const n = slow(x, z, 0.21, 11.3);
    const list = green.plants;
    const k = Math.floor(Math.min(0.999, Math.max(0, (n - 0.2) * 1.6)) * list.length);
    return rnd() < 0.2 ? list[Math.floor(rnd() * list.length)]! : list[k]!;
  };
  const scaleOf = (part: string, x: number, z: number) => {
    const [a, b] = PLANTS[part]?.s ?? [0.8, 1.1];
    // Smaller beside the paths (they mustn't hide the Driftlings).
    return lerp(a, b, rnd()) * Math.min(1, Math.max(0.6, (pd(x, z) - 0.8) / 2.6));
  };
  /** Poisson-ish picking from candidate spots: shuffled, then kept if far enough from the kept. */
  const spread = <T extends { x: number; z: number }>(cands: T[], gap: number, max: number) => {
    for (let i = cands.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [cands[i], cands[j]] = [cands[j]!, cands[i]!];
    }
    const kept: T[] = [];
    for (const c of cands) {
      if (kept.length >= max) break;
      if (kept.every((k) => (k.x - c.x) ** 2 + (k.z - c.z) ** 2 > gap * gap)) kept.push(c);
    }
    return kept;
  };
  const okPlant = (x: number, z: number, r: number) => onLand(x, z) && !brook(x, z) && pd(x, z) > r + 0.85 && !nearWay(x, z, r + 0.55) && !nearNode(x, z, 2) && free(x, z, r * 0.45);

  // The rim: a band just inside the island's edge, planted in clumps with gaps.
  const STEP = 0.55;
  const rim: { x: number; z: number; e: number }[] = [];
  const lips: { x: number; z: number; e: number; nx: number; nz: number }[] = [];
  /** Which way is out (down the edge distance), at a rim spot. */
  const outward = (x: number, z: number): [number, number] => {
    if (!edge) return [0, 1];
    const e = 0.8;
    const gx = edge(x + e, z) - edge(x - e, z), gz = edge(x, z + e) - edge(x, z - e);
    const l = Math.hypot(gx, gz) || 1;
    return [gx / l, gz / l];
  };
  if (edge) {
    for (let z = STEP / 2; z < D; z += STEP) {
      for (let x = STEP / 2; x < W; x += STEP) {
        const jx = x + (rnd() - 0.5) * STEP * 0.8, jz = z + (rnd() - 0.5) * STEP * 0.8;
        const e = edge(jx, jz);
        if (e > -0.05 || e < -3) continue;
        if (e < -0.55 && e > -1.9) rim.push({ x: jx, z: jz, e });
        else if (e > -0.4 && e < -0.1) {
          const [nx, nz] = outward(jx, jz);
          lips.push({ x: jx, z: jz, e, nx, nz });
        }
      }
    }
  }
  // Clumps: a slow noise says where the rim grows thick.
  const thick = (x: number, z: number) => slow(x, z, 0.11, 5.1);
  // Ivy curtains over the rim (not where a brook spills off, or a way runs to the edge).
  const ivyKept = spread(lips.filter((c) => thick(c.x + 40, c.z) > 0.3), 1.7, Math.round(80 * green.ivy * lush));
  for (const c of ivyKept) {
    if (brook(c.x, c.z) || nearWay(c.x, c.z, 1.6) || pd(c.x, c.z) < 1.1 || !free(c.x, c.z, 0.5)) continue;
    const s = lerp(0.85, 1.1, rnd());
    const p = plant(rnd() < 0.7 ? "ivy_hang" : "ivy_short", c.x, c.z, s, Math.atan2(c.nx, c.nz) + (rnd() - 0.5) * 0.2, 0.16, 0.35);
    // Hang a little longer or shorter.
    if (p) p.scale.y = s * lerp(0.8, 1.25, rnd());
  }

  /** On the rim's lip (closer to the edge than onLand allows): plants there overhang the cliff. */
  const okRim = (x: number, z: number, r: number) =>
    !!edge && edge(x, z) < -0.45 && !brook(x, z) && pd(x, z) > r + 0.85 && !nearWay(x, z, r + 0.55) && !nearNode(x, z, 2) && free(x, z, r * 0.45);
  const rimKept = spread(rim.filter((c) => thick(c.x, c.z) > 0.28), 1.5, Math.round(200 * green.rim * lush));
  const shrubs = green.plants.filter((p) => p.startsWith("bush"));
  for (const c of rimKept) {
    // Shrubs along the lip (ferns where a world has none), the smaller things tucked in round them.
    let part = kindAt(c.x, c.z);
    if (!part.startsWith("bush") && shrubs.length && rnd() < 0.75) part = shrubs[Math.floor(slow(c.x, c.z, 0.3, 2.2) * shrubs.length * 0.999)]!;
    const s = scaleOf(part, c.x, c.z) * (part.startsWith("bush") ? 1.2 : 1);
    if (!okRim(c.x, c.z, (PLANTS[part]?.room ?? 0.5) * s)) continue;
    plant(part, c.x, c.z, s, undefined, 0.1);
    // A clump: a smaller plant or two tucked in beside it.
    for (let k = 0, n = rnd() < 0.6 ? 2 : 1; k < n; k++) {
      const a = rnd() * Math.PI * 2, d = lerp(0.75, 1.15, rnd()) * s;
      const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
      const sat = rnd() < 0.35 ? "lupins" : rnd() < 0.5 ? "fern" : green.plants[Math.floor(rnd() * green.plants.length)]!;
      const ss = scaleOf(sat, x, z) * 0.75;
      if (okRim(x, z, (PLANTS[sat]?.room ?? 0.5) * ss * 0.8)) plant(sat, x, z, ss, undefined, 0.08);
    }
  }

  // The cliffs between tiers: plants on the upper lip, ivy down the face.
  const DIRS = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)] as const);
  const cliffs: { x: number; z: number; nx: number; nz: number; drop: number }[] = [];
  for (let z = 1; z < D; z += 0.9) {
    for (let x = 1; x < W; x += 0.9) {
      if (!onLand(x, z)) continue;
      const y = h(x, z);
      let best: { nx: number; nz: number; drop: number; face: number } | null = null;
      for (const [dx, dz] of DIRS) {
        // Walk out until the ground falls away: that's the face.
        for (let t = 0.25; t <= 1.5; t += 0.25) {
          const qx = x + dx * t, qz = z + dz * t;
          if (!onLand(qx, qz)) break;
          const drop = y - h(qx, qz);
          if (drop > 0.9) {
            if (!best || drop > best.drop) best = { nx: dx, nz: dz, drop: y - h(x + dx * (t + 1.2), z + dz * (t + 1.2)), face: t };
            break;
          }
        }
      }
      if (best && best.face <= 0.75 && best.drop > 0.9 && best.drop < 6) cliffs.push({ x, z, nx: best.nx, nz: best.nz, drop: best.drop });
    }
  }
  const cliffKept = spread(cliffs, 1.7, Math.round(60 * green.ivy * lush));
  for (const c of cliffKept) {
    if (brook(c.x, c.z) || nearWay(c.x, c.z, 1.5) || pd(c.x, c.z) < 1.2 || nearNode(c.x, c.z, 2.2) || !free(c.x, c.z, 0.45)) continue;
    if (thick(c.x - 30, c.z) > 0.5 || rnd() < 0.3) {
      // Ivy over the edge, as long as the drop.
      const short = c.drop < 1.9;
      const s = lerp(0.85, 1.05, rnd());
      const p = plant(short ? "ivy_short" : "ivy_hang", c.x + c.nx * 0.35, c.z + c.nz * 0.35, s, Math.atan2(c.nx, c.nz) + (rnd() - 0.5) * 0.2, 0.12, 0.35);
      if (p) p.scale.y = Math.min(1.3, (c.drop * 0.85) / (short ? 1.3 : 2.4));
    } else if (rnd() < 0.6) {
      const part = rnd() < 0.5 ? "fern" : green.plants[0]!;
      const bx = c.x - c.nx * 0.5, bz = c.z - c.nz * 0.5, s = scaleOf(part, bx, bz) * 0.8;
      if (okPlant(bx, bz, (PLANTS[part]?.room ?? 0.5) * s)) plant(part, bx, bz, s);
    }
  }

  // At the trees' feet: a few plants round each trunk.
  for (const [x, z] of def.trees) {
    const n = Math.round((2 + rnd() * 3) * green.trees * lush);
    for (let k = 0, tries = 0; k < n && tries < 16; tries++) {
      const a = rnd() * Math.PI * 2, d = lerp(1.0, 2.2, rnd());
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      const part = rnd() < 0.4 ? "fern" : kindAt(px, pz);
      const s = scaleOf(part, px, pz) * 0.9;
      const r = (PLANTS[part]?.room ?? 0.5) * s;
      if (!okPlant(px, pz, r)) continue;
      plant(part, px, pz, s);
      k++;
    }
  }

  // Along the paths: now and then a fern, lupins or a small bush at the edge.
  for (const line of o.paths) {
    for (let i = 3; i + 3 < line.length; i += 3) {
      if (rnd() > 0.5 * green.paths * lush) continue;
      const p = line[i]!, q = line[i + 3]!;
      const tx = q.x - p.x, tz = q.z - p.z, l = Math.hypot(tx, tz) || 1;
      const side = rnd() < 0.5 ? -1 : 1, off = lerp(1.45, 2.1, rnd());
      const x = p.x - (tz / l) * off * side, z = p.z + (tx / l) * off * side;
      const part = rnd() < 0.45 ? "lupins" : rnd() < 0.5 ? "fern" : kindAt(x, z);
      const s = lerp(0.6, 0.85, rnd());
      if (!okPlant(x, z, (PLANTS[part]?.room ?? 0.5) * s * 0.8)) continue;
      plant(part, x, z, s);
    }
  }

  if (!clutter.children.length && !leaves.children.length) return null;
  console.log(`[homestead] ${clutter.children.length} things, ${leaves.children.length} plants: ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  // Merge: the clutter by material; the greenery into one mesh per shadow kind, with its colour drift.
  const tint = new Color(green.tint);
  mergeStatic(clutter);
  mergeStatic(leaves, {
    perVertex: { leafHue: (m) => (m.userData.hue as number | undefined) ?? 0.5, leafLit: (m) => (m.userData.lit as number | undefined) ?? 1 },
    material: (m) => greeneryMaterial(m, tint, green.recolour),
  });
  const g = new Group();
  g.name = "homesteads";
  g.add(clutter, leaves);
  return g;
}

/**
 * The greenery's material: the kit's leaf colours (vertex colours) drifting a little per plant,
 * from sunny yellow-green to cool blue-green, a touch lighter or darker; `recolour` of it turned into
 * the world's tint (by brightness).
 */
function greeneryMaterial(src: Material, tint: Color, recolour: number): Material {
  const s = src as MeshStandardMaterial;
  const m = new MeshStandardNodeMaterial({ roughness: s.roughness ?? 0.95, metalness: 0 });
  m.name = "greenery";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vc = attribute("color", "vec4") as any;
  const hue = attribute("leafHue", "float"), lit = attribute("leafLit", "float");
  const drifted = vc.rgb.mul(mix(vec3(1.18, 1.12, 0.76), vec3(0.86, 1.03, 1.02), hue)).mul(lit);
  // Recoloured: the leaf's brightness (doubled, as greens are dim) in the world's colour.
  const own = color(tint).mul(dot(drifted, vec3(0.3, 0.59, 0.11)).mul(2.2));
  m.colorNode = recolour > 0 ? mix(drifted, own, recolour) : drifted;
  return m;
}
