import { bakeEdge, type EdgeKind } from "@driftlings/pathsim";
import { BASE_Y, edgeShape, type EdgeSpec, type LevelSpec } from "@driftlings/levels3";

export type V3 = [number, number, number];

/**
 * The shapes of a level's paths as the game will make them, worked out even while the level is
 * half-made (it won't compile yet): every path's points (a quarter unit apart, world units), as
 * `compile()` bakes them. Cached per path, so a drag only re-bakes the paths it touches.
 */
const cache = new Map<string, V3[]>();

export function edgePoints(spec: LevelSpec, e: EdgeSpec): V3[] {
  const A = spec.nodes[e.from], B = spec.nodes[e.to];
  if (!A || !B) return [];
  const kind: EdgeKind = e.kind ?? "walk";
  const key = `${kind}|${A.at}|${A.h}|${B.at}|${B.h}|${JSON.stringify(e.via ?? [])}`;
  let pts = cache.get(key);
  if (!pts) {
    const a: V3 = [A.at[0], BASE_Y + A.h, A.at[1]], b: V3 = [B.at[0], BASE_Y + B.h, B.at[1]];
    if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) pts = [a, b];
    else {
      const ctrl = edgeShape(kind, a, b, e.via ?? []);
      pts = bakeEdge(0, 1, kind, ctrl).pts.map((p) => [p[0] / 1024, p[1] / 1024, p[2] / 1024] as V3);
    }
    if (cache.size > 4000) cache.clear();
    cache.set(key, pts);
  }
  return pts;
}

/** Where a point stands (world units). */
export function nodePos(spec: LevelSpec, name: string): V3 | null {
  const n = spec.nodes[name];
  return n ? [n.at[0], BASE_Y + n.h, n.at[1]] : null;
}

/** A beacon's or a point's position (light points). */
export function lightPos(spec: LevelSpec, name: string): V3 | null {
  const b = spec.beacons?.[name];
  if (b) return [b.at[0], BASE_Y + b.h, b.at[1]];
  return nodePos(spec, name);
}

/** A bend's height: its own, or the smooth blend the game gives it (and whether it's its own). */
export function viaHeight(spec: LevelSpec, k: number, i: number): { h: number; own: boolean } {
  const e = spec.edges[k]!;
  const v = e.via![i]!;
  if (v[2] !== undefined) return { h: v[2], own: true };
  const pts = edgePoints(spec, e);
  let best = Infinity, y = BASE_Y;
  for (const p of pts) {
    const d = (p[0] - v[0]) ** 2 + (p[2] - v[1]) ** 2;
    if (d < best) {
      best = d;
      y = p[1];
    }
  }
  return { h: y - BASE_Y, own: false };
}

/** How many paths meet at a point. */
export const degree = (spec: LevelSpec, n: string) => spec.edges.reduce((c, e) => c + (e.from === n ? 1 : 0) + (e.to === n ? 1 : 0), 0);

/** Kinds whose path runs on the ground (slope matters there). */
export const GROUND_KINDS: readonly EdgeKind[] = ["walk", "tunnel", "blast", "cart", "gate", "door"];

/** Steepness along a path: rise over run across about a unit, at each point. */
export function slopes(pts: V3[]): Float32Array {
  const out = new Float32Array(pts.length);
  for (let k = 0; k < pts.length; k++) {
    const a = pts[Math.max(0, k - 2)]!, b = pts[Math.min(pts.length - 1, k + 2)]!;
    const run = Math.hypot(b[0] - a[0], b[2] - a[2]);
    out[k] = run < 0.05 ? 0 : Math.abs(b[1] - a[1]) / run;
  }
  return out;
}

/** Slope bands: fine to walk, steep (it'll look like a ramp), too steep (make it a climb or drop). */
export const STEEP = 0.32, TOO_STEEP = 0.62;

/** The worst slope on a path, for the checklist. */
export function worstSlope(spec: LevelSpec, e: EdgeSpec): number {
  if (!GROUND_KINDS.includes(e.kind ?? "walk")) return 0;
  let w = 0;
  for (const s of slopes(edgePoints(spec, e))) w = Math.max(w, s);
  return w;
}

/** Nearest point on a polyline (x, z only): distance, the index before it, and the share along. */
export function nearestOn(pts: V3[], x: number, z: number): { d: number; k: number; t: number; p: V3 } {
  let best = { d: Infinity, k: 0, t: 0, p: pts[0] ?? ([0, 0, 0] as V3) };
  let len = 0;
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push((len += Math.hypot(pts[k]![0] - pts[k - 1]![0], pts[k]![2] - pts[k - 1]![2])));
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k]!, b = pts[k + 1]!;
    const vx = b[0] - a[0], vz = b[2] - a[2], l2 = vx * vx + vz * vz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[2]) * vz) / l2));
    const px = a[0] + vx * t, pz = a[2] + vz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { d, k, t: len ? (cum[k]! + Math.sqrt(l2) * t) / len : 0, p: [px, a[1] + (b[1] - a[1]) * t, pz] };
  }
  return best;
}

/** A point a share `t` of the way along a polyline. */
export function pointAlong(pts: V3[], t: number): V3 {
  if (pts.length < 2) return pts[0] ?? [0, 0, 0];
  let len = 0;
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push((len += Math.hypot(pts[k]![0] - pts[k - 1]![0], pts[k]![1] - pts[k - 1]![1], pts[k]![2] - pts[k - 1]![2])));
  const want = t * len;
  for (let k = 1; k < pts.length; k++) {
    if (cum[k]! >= want) {
      const a = pts[k - 1]!, b = pts[k]!, f = (want - cum[k - 1]!) / Math.max(1e-6, cum[k]! - cum[k - 1]!);
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }
  }
  return pts[pts.length - 1]!;
}

/** The level's footprint (x, z bounds of everything placed), with a margin. */
export function bounds(spec: LevelSpec, margin = 4): { x0: number; x1: number; z0: number; z1: number; y: number } {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y = 0, n = 0;
  const see = (x: number, z: number, r = 0) => {
    x0 = Math.min(x0, x - r);
    x1 = Math.max(x1, x + r);
    z0 = Math.min(z0, z - r);
    z1 = Math.max(z1, z + r);
  };
  for (const v of Object.values(spec.nodes)) {
    see(v.at[0], v.at[1]);
    if (!v.void) {
      y += v.h;
      n++;
    }
  }
  for (const e of spec.edges) for (const v of e.via ?? []) see(v[0], v[1]);
  for (const l of spec.lands ?? []) see(l.at[0], l.at[1], l.r);
  if (!Number.isFinite(x0)) return { x0: 0, x1: 40, z0: 0, z1: 40, y: BASE_Y };
  return { x0: x0 - margin, x1: x1 + margin, z0: z0 - margin, z1: z1 + margin, y: BASE_Y + (n ? y / n : 0) };
}
