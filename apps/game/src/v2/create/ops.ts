import type { EdgeKind } from "@driftlings/pathsim";
import { ONE_WAY, type EdgeSpec, type LevelSpec } from "@driftlings/levels3";
import { t } from "../i18n";

/**
 * Changes to a level spec that keep it whole: points renamed, removed or split keep the junction
 * defaults, treasures, gate switches and light that name them pointing at the right things. All
 * of them change the spec in place (call them inside `doc.edit`).
 */

export const edgeName = (e: EdgeSpec) => e.name ?? `${e.from}-${e.to}`;

/** The edge a reference names (as `compile()` reads it), or -1. */
export function edgeRef(spec: LevelSpec, ref: string, at?: string): number {
  const byName = spec.edges.findIndex((e) => e.name === ref);
  if (byName >= 0) return byName;
  if (at !== undefined) {
    const k = spec.edges.findIndex((e) => (e.from === at && e.to === ref) || (e.to === at && e.from === ref));
    if (k >= 0) return k;
  }
  return spec.edges.findIndex((e) => edgeName(e) === ref);
}

/** Every name in use (points and beacons share one namespace). */
const taken = (spec: LevelSpec, n: string) => !!spec.nodes[n] || !!spec.beacons?.[n];

/** A fresh name: `base1`, `base2`… */
/** The word a new point, fork, beacon or path is named after ("point1"), in the player's language (letters a–z only). */
export const idWord = (kind: "point" | "fork" | "beacon" | "path" | "start" | "home"): string => t(`create.id.${kind}`);

export function freshName(spec: LevelSpec, base: string): string {
  for (let k = 1; ; k++) if (!taken(spec, `${base}${k}`)) return `${base}${k}`;
}

/** Junction defaults and treasures with their edges as indices (so edges can move about). */
interface Refs {
  defaults: { node: string; from: number; to: number }[];
  treasures: { edge: number; at: number }[];
}

function readRefs(spec: LevelSpec): Refs {
  return {
    defaults: (spec.defaults ?? []).map((d) => ({ node: d.node, from: edgeRef(spec, d.from, d.node), to: edgeRef(spec, d.to, d.node) })),
    treasures: (spec.collectibles ?? []).map((c) => ({ edge: edgeRef(spec, c.edge), at: c.at })),
  };
}

/**
 * Write the references back, in the simplest form that's unambiguous: a junction default names
 * the neighbouring point (or the path's name, when two paths join the same points); a treasure
 * names its path (giving the path a name when its from-to name isn't unique).
 */
function writeRefs(spec: LevelSpec, r: Refs) {
  const at = (node: string, k: number): string | null => {
    const e = spec.edges[k];
    if (!e || (e.from !== node && e.to !== node)) return null;
    const other = e.from === node ? e.to : e.from;
    const twins = spec.edges.filter((x) => (x.from === node && x.to === other) || (x.to === node && x.from === other)).length;
    if (twins === 1 && !spec.edges.some((x) => x.name === other)) return other;
    e.name ??= freshEdgeName(spec);
    return e.name;
  };
  const defaults: NonNullable<LevelSpec["defaults"]> = [];
  for (const d of r.defaults) {
    if (!spec.nodes[d.node]) continue;
    const from = at(d.node, d.from), to = at(d.node, d.to);
    if (from && to && d.from !== d.to) defaults.push({ node: d.node, from, to });
  }
  if (defaults.length) spec.defaults = defaults;
  else delete spec.defaults;
  const treasures: NonNullable<LevelSpec["collectibles"]> = [];
  for (const t of r.treasures) {
    const e = spec.edges[t.edge];
    if (!e) continue;
    const plain = `${e.from}-${e.to}`;
    if (!e.name && spec.edges.filter((x) => edgeName(x) === plain).length > 1) e.name = freshEdgeName(spec);
    treasures.push({ edge: edgeName(e), at: Math.round(t.at * 1000) / 1000 });
  }
  if (treasures.length) spec.collectibles = treasures;
  else delete spec.collectibles;
}

function freshEdgeName(spec: LevelSpec) {
  for (let k = 1; ; k++) {
    const n = `${idWord("path")}${k}`;
    if (!spec.edges.some((e) => e.name === n) && !spec.nodes[n]) return n;
  }
}

/** Change the edges with their references kept: `f` changes the edges and moves the references (edge -1: gone). */
function withRefs(spec: LevelSpec, f: (r: Refs) => void) {
  const r = readRefs(spec);
  f(r);
  r.defaults = r.defaults.filter((d) => d.from >= 0 && d.to >= 0);
  r.treasures = r.treasures.filter((t) => t.edge >= 0);
  writeRefs(spec, r);
}

// ─── Points ──────────────────────────────────────────────────────────────────

export function addNode(spec: LevelSpec, at: [number, number], h: number, base = idWord("point")): string {
  const name = freshName(spec, base);
  spec.nodes[name] = { at: [round(at[0]), round(at[1])], h };
  return name;
}

export function addEdge(spec: LevelSpec, from: string, to: string, via: [number, number][] = []): number {
  const e: EdgeSpec = { from, to };
  if (via.length) e.via = via.map(([x, z]) => [round(x), round(z)] as [number, number]);
  spec.edges.push(e);
  return spec.edges.length - 1;
}

/** Remove these paths (and the treasures on them, the defaults that use them). */
export function deleteEdges(spec: LevelSpec, ks: number[]) {
  const gone = new Set(ks);
  withRefs(spec, (r) => {
    const map: number[] = [];
    let n = 0;
    spec.edges.forEach((_, k) => (map[k] = gone.has(k) ? -1 : n++));
    spec.edges = spec.edges.filter((_, k) => !gone.has(k));
    const to = (old: number) => (old >= 0 ? (map[old] ?? -1) : -1);
    for (const d of r.defaults) {
      d.from = to(d.from);
      d.to = to(d.to);
    }
    for (const t of r.treasures) t.edge = to(t.edge);
  });
}

/** Remove a point, the paths that touch it, and every mention of it. */
export function deleteNode(spec: LevelSpec, name: string) {
  deleteEdges(spec, spec.edges.flatMap((e, k) => (e.from === name || e.to === name ? [k] : [])));
  delete spec.nodes[name];
  for (const e of spec.edges) {
    if (e.pad === name) delete e.pad;
    if (e.power === name) delete e.power;
  }
  forgetLightPoint(spec, name);
}

/** Give a point a new name everywhere it's mentioned. */
export function renameNode(spec: LevelSpec, from: string, to: string): boolean {
  if (from === to || taken(spec, to) || !/^[A-Za-z0-9_-]{1,24}$/.test(to)) return false;
  const r = readRefs(spec);
  const nodes: LevelSpec["nodes"] = {};
  // Keep the order (the first-written point order is the sim's node order).
  for (const [k, v] of Object.entries(spec.nodes)) nodes[k === from ? to : k] = v;
  spec.nodes = nodes;
  for (const e of spec.edges) {
    if (e.from === from) e.from = to;
    if (e.to === from) e.to = to;
    if (e.pad === from) e.pad = to;
    if (e.power === from) e.power = to;
  }
  for (const d of r.defaults) if (d.node === from) d.node = to;
  if (spec.light) {
    spec.light.sources = spec.light.sources.map((s) => (s === from ? to : s));
    spec.light.lanes = spec.light.lanes.map(([a, b]) => [a === from ? to : a, b === from ? to : b]);
  }
  writeRefs(spec, r);
  return true;
}

/**
 * Split path k at (x, z) with a new point there (height `h`): two paths, its bends shared out,
 * treasures and defaults following. Returns the new point's name.
 */
export function splitEdge(spec: LevelSpec, k: number, x: number, z: number, h: number): string {
  const e = spec.edges[k]!;
  const name = freshName(spec, idWord("fork"));
  const A = spec.nodes[e.from]!, B = spec.nodes[e.to]!;
  const poly: [number, number][] = [A.at, ...(e.via ?? []).map((v) => [v[0], v[1]] as [number, number]), B.at];
  // Where along the bends' line the split falls (by segment).
  let best = Infinity, seg = 0, tSeg = 0;
  for (let i = 0; i < poly.length - 1; i++) {
    const [ax, az] = poly[i]!, [bx, bz] = poly[i + 1]!;
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    const d = Math.hypot(x - ax - vx * t, z - az - vz * t);
    if (d < best) {
      best = d;
      seg = i;
      tSeg = t;
    }
  }
  // The share of the path's length before the split (for treasures).
  const lens = poly.slice(1).map((p, i) => Math.hypot(p[0] - poly[i]![0], p[1] - poly[i]![1]));
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  const before = (lens.slice(0, seg).reduce((a, b) => a + b, 0) + lens[seg]! * tSeg) / total;
  spec.nodes[name] = { at: [round(x), round(z)], h: Math.round(h * 10) / 10 };
  const via = e.via ?? [];
  const first: EdgeSpec = { ...e, to: name, via: via.slice(0, seg) };
  const second: EdgeSpec = { ...e, from: name, via: via.slice(seg) };
  delete first.name;
  delete second.name;
  if (e.name) first.name = e.name;
  for (const half of [first, second]) if (!half.via?.length) delete half.via;
  withRefs(spec, (r) => {
    spec.edges.splice(k, 1, first, second);
    const to = (old: number, node?: string) => (old < k ? old : old > k ? old + 1 : node === e.to ? k + 1 : k);
    for (const d of r.defaults) {
      d.from = to(d.from, d.node);
      d.to = to(d.to, d.node);
    }
    // Treasures past the split move to the second half.
    for (const t of r.treasures) {
      if (t.edge !== k) t.edge = to(t.edge);
      else if (t.at <= before) t.at = t.at / Math.max(1e-3, before);
      else {
        t.edge = k + 1;
        t.at = (t.at - before) / Math.max(1e-3, 1 - before);
      }
    }
  });
  return name;
}

/** Join two paths that meet at a point with only those two: the point goes, its bend stays. */
export function mergeAt(spec: LevelSpec, name: string): boolean {
  const ks = spec.edges.flatMap((e, k) => (e.from === name || e.to === name ? [k] : []));
  const n = spec.nodes[name];
  if (ks.length !== 2 || !n || n.entrance || n.exit) return false;
  const [a, b] = [spec.edges[ks[0]!]!, spec.edges[ks[1]!]!];
  if ((a.kind ?? "walk") !== (b.kind ?? "walk")) return false;
  // Orient: a runs into the point, b runs out of it.
  const ain = a.to === name ? a : flipped(a), bout = b.from === name ? b : flipped(b);
  const joined: EdgeSpec = { ...ain, to: bout.to, via: [...(ain.via ?? []), [n.at[0], n.at[1], n.h], ...(bout.via ?? [])] };
  delete joined.name;
  deleteEdges(spec, ks);
  delete spec.nodes[name];
  spec.edges.push(joined);
  forgetLightPoint(spec, name);
  return true;
}

const flipped = (e: EdgeSpec): EdgeSpec => ({ ...e, from: e.to, to: e.from, ...(e.via ? { via: [...e.via].reverse() } : {}) });

/** Turn a path round (one-way links go the other way). */
export function flipEdge(spec: LevelSpec, k: number) {
  const e = spec.edges[k]!;
  [e.from, e.to] = [e.to, e.from];
  if (e.via) e.via.reverse();
}

/** Kinds that only go up (from the low end to the high end). */
const UPWARD: EdgeKind[] = ["climb", "lift", "bounce", "updraft"];
const DOWNWARD: EdgeKind[] = ["drop", "dig"];

/**
 * Make path k this kind of link. One-way kinds are turned to go the way they must (climbs and
 * lifts up, drops and digs down); what belonged to the old kind (a gate's switch, a door's power,
 * a crumbling path's crossings) goes with it.
 */
export function setKind(spec: LevelSpec, k: number, kind: EdgeKind) {
  const e = spec.edges[k]!;
  if (kind === "walk") delete e.kind;
  else e.kind = kind;
  if (kind !== "gate") delete e.pad;
  if (!["door", "lift", "rune"].includes(kind)) delete e.power;
  if (kind !== "crumble") delete e.crossings;
  if (kind !== "lift") delete e.stone;
  if (kind !== "tide") delete e.tide;
  // Links take their own shape: bends only belong to walks, bridges and tunnels.
  if (!["walk", "bridge", "tunnel", "blast", "spirit", "crumble", "gate", "door", "cart"].includes(kind)) delete e.via;
  const ha = spec.nodes[e.from]?.h ?? 0, hb = spec.nodes[e.to]?.h ?? 0;
  if ((UPWARD.includes(kind) && ha > hb) || (DOWNWARD.includes(kind) && ha < hb)) flipEdge(spec, k);
}

export const isOneWay = (kind: EdgeKind | undefined) => ONE_WAY.includes(kind ?? "walk");

// ─── Bends ───────────────────────────────────────────────────────────────────

/** A bend on path k at (x, z), slotted in where it falls along the path. Returns its index. */
export function addVia(spec: LevelSpec, k: number, x: number, z: number): number {
  const e = spec.edges[k]!;
  const A = spec.nodes[e.from]!, B = spec.nodes[e.to]!;
  const poly: [number, number][] = [A.at, ...(e.via ?? []).map((v) => [v[0], v[1]] as [number, number]), B.at];
  let best = Infinity, seg = 0;
  for (let i = 0; i < poly.length - 1; i++) {
    const [ax, az] = poly[i]!, [bx, bz] = poly[i + 1]!;
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
    const d = Math.hypot(x - ax - vx * t, z - az - vz * t);
    if (d < best) {
      best = d;
      seg = i;
    }
  }
  (e.via ??= []).splice(seg, 0, [round(x), round(z)]);
  return seg;
}

export function deleteVia(spec: LevelSpec, k: number, i: number) {
  const e = spec.edges[k]!;
  e.via?.splice(i, 1);
  if (!e.via?.length) delete e.via;
}

// ─── Light ───────────────────────────────────────────────────────────────────

/** A light point (beacon or path point) is gone: lanes and sources lose it. */
export function forgetLightPoint(spec: LevelSpec, name: string) {
  if (!spec.light) return;
  spec.light.sources = spec.light.sources.filter((s) => s !== name);
  spec.light.lanes = spec.light.lanes.filter(([a, b]) => a !== name && b !== name);
  if (!spec.light.sources.length && !spec.light.lanes.length) delete spec.light;
}

export function deleteBeacon(spec: LevelSpec, name: string) {
  if (spec.beacons) {
    delete spec.beacons[name];
    if (!Object.keys(spec.beacons).length) delete spec.beacons;
  }
  for (const e of spec.edges) if (e.power === name) delete e.power;
  forgetLightPoint(spec, name);
}

export function toggleLane(spec: LevelSpec, a: string, b: string) {
  const L = (spec.light ??= { sources: [], lanes: [] });
  const k = L.lanes.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));
  if (k >= 0) L.lanes.splice(k, 1);
  else L.lanes.push([a, b]);
  if (!L.sources.length && !L.lanes.length) delete spec.light;
}

export function toggleSource(spec: LevelSpec, name: string) {
  const L = (spec.light ??= { sources: [], lanes: [] });
  const k = L.sources.indexOf(name);
  if (k >= 0) L.sources.splice(k, 1);
  else L.sources.push(name);
  if (!L.sources.length && !L.lanes.length) delete spec.light;
}

// ─── The whole level ─────────────────────────────────────────────────────────

/**
 * Keep everything on the map: the island grows from (0, 0), so nothing may stand closer than
 * `margin` to it. If something does, the whole level slides over (points, bends, meadows, brooks,
 * beacons, props). Returns the slide, so the camera can follow.
 */
export function keepOnMap(spec: LevelSpec, margin = 8): [number, number] {
  let x0 = Infinity, z0 = Infinity;
  const see = (x: number, z: number, r = 0) => {
    x0 = Math.min(x0, x - r);
    z0 = Math.min(z0, z - r);
  };
  for (const n of Object.values(spec.nodes)) see(n.at[0], n.at[1]);
  for (const e of spec.edges) for (const v of e.via ?? []) see(v[0], v[1]);
  for (const l of spec.lands ?? []) see(l.at[0], l.at[1], l.r - 4);
  for (const b of spec.brooks ?? []) for (const p of b) see(p[0], p[1]);
  for (const b of Object.values(spec.beacons ?? {})) see(b.at[0], b.at[1]);
  for (const p of spec.props ?? []) see(p.at[0], p.at[1]);
  const dx = x0 < margin ? Math.ceil(margin - x0) : 0, dz = z0 < margin ? Math.ceil(margin - z0) : 0;
  if (!dx && !dz) return [0, 0];
  shiftAll(spec, dx, dz);
  return [dx, dz];
}

export function shiftAll(spec: LevelSpec, dx: number, dz: number) {
  const mv = (p: number[]) => {
    p[0] = round(p[0]! + dx);
    p[1] = round(p[1]! + dz);
  };
  for (const n of Object.values(spec.nodes)) mv(n.at);
  for (const e of spec.edges) for (const v of e.via ?? []) mv(v);
  for (const l of spec.lands ?? []) mv(l.at);
  for (const b of spec.brooks ?? []) for (const p of b) mv(p);
  for (const b of Object.values(spec.beacons ?? {})) mv(b.at);
  for (const p of spec.props ?? []) mv(p.at);
  for (const t of spec.decor?.bigTrees ?? []) mv(t);
}

/** Positions are kept to a hundredth (tidy files, stable fingerprints). */
export const round = (v: number) => Math.round(v * 100) / 100;
/** Heights snap to half a unit. */
export const snapH = (v: number) => Math.round(v * 2) / 2;
