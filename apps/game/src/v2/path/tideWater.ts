import { tideAt, type PathLevel, type TideCycle } from "@driftlings/pathsim";

/**
 * Coral Cove's water, as the renderer sees it: the bodies of water the level's tide crossings
 * and lagoons lie in, and how high each stands at any moment. A tide's level follows its sim
 * cycle exactly: it sinks below the sandbar while the bar is dry and rises over it while it's
 * flooded, crossing the bar's top at the very ticks the sim floods and drains it, so what you
 * see is what the Driftlings get. Pure functions of the level and the (fractional) tick.
 */

const Q = 1024;
/** How far the water stands over the sandbar at high tide, and under it at low tide. */
export const TIDE_HIGH = 0.34, TIDE_LOW = 0.4;
/** The water just covers the bar as it floods (and just uncovers it as it drains). */
const TIDE_MID = 0.05;
/** Still water stands this far over a lagoon path's lowest point. */
const LAGOON_DEPTH = 0.42;
/** Water spreads this far beyond its paths (world units), wherever the ground is low enough. */
export const WATER_REACH = 10;

export interface WaterBody {
  /** The tide crossings and lagoons in it (edge indices). */
  edges: number[];
  /** The tide setting its level (null: a still lagoon). */
  cycle: TideCycle | null;
  /** The tide crossing that sets it (or -1). */
  tideEdge: number;
  /** World y: the sandbar's top, and the water at its lowest, at the bar, at its highest. */
  bar: number;
  low: number;
  mid: number;
  high: number;
  /** Bounds in world x, z (paths ± WATER_REACH). */
  min: [number, number];
  max: [number, number];
}

/** The water bodies of a level: tide crossings and lagoons whose water would touch share one. */
export function waterBodies(level: PathLevel): WaterBody[] {
  const raw: { edges: number[]; min: [number, number]; max: [number, number] }[] = [];
  level.edges.forEach((E, k) => {
    if (E.kind !== "tide" && E.kind !== "lagoon") return;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of E.pts) {
      x0 = Math.min(x0, p[0] / Q);
      x1 = Math.max(x1, p[0] / Q);
      z0 = Math.min(z0, p[2] / Q);
      z1 = Math.max(z1, p[2] / Q);
    }
    raw.push({ edges: [k], min: [x0 - WATER_REACH, z0 - WATER_REACH], max: [x1 + WATER_REACH, z1 + WATER_REACH] });
  });
  // Merge overlapping ones (until nothing changes).
  for (let merged = true; merged;) {
    merged = false;
    for (let a = 0; a < raw.length && !merged; a++) for (let b = a + 1; b < raw.length && !merged; b++) {
      const A = raw[a]!, B = raw[b]!;
      if (A.min[0] > B.max[0] - 4 || B.min[0] > A.max[0] - 4 || A.min[1] > B.max[1] - 4 || B.min[1] > A.max[1] - 4) continue;
      A.edges.push(...B.edges);
      A.min = [Math.min(A.min[0], B.min[0]), Math.min(A.min[1], B.min[1])];
      A.max = [Math.max(A.max[0], B.max[0]), Math.max(A.max[1], B.max[1])];
      raw.splice(b, 1);
      merged = true;
    }
  }
  return raw.map((r) => {
    const tideEdge = r.edges.find((k) => level.edges[k]!.kind === "tide") ?? -1;
    const lowest = (k: number) => {
      const pts = level.edges[k]!.pts;
      let y = Infinity;
      for (const p of pts) y = Math.min(y, p[1] / Q);
      return y;
    };
    if (tideEdge >= 0) {
      const bar = lowest(tideEdge);
      return { ...r, cycle: level.edges[tideEdge]!.tide ?? { period: 960, dry: 480, phase: 0 }, tideEdge, bar, low: bar - TIDE_LOW, mid: bar + TIDE_MID, high: bar + TIDE_HIGH };
    }
    const floor = Math.min(...r.edges.map(lowest));
    const still = floor + LAGOON_DEPTH;
    return { ...r, cycle: null, tideEdge: -1, bar: floor, low: still, mid: still, high: still };
  });
}

/**
 * The water's height (world y) at a fractional tick. A tide's: from the bar (as it drains) down
 * to its lowest and back while dry, then from the bar up to its highest and back while flooded.
 */
export function waterLevel(b: WaterBody, tick: number): number {
  const c = b.cycle;
  if (!c) return b.mid;
  const at = tideAt(c, Math.floor(tick)) + (tick - Math.floor(tick));
  if (at < c.dry) return b.mid - (b.mid - b.low) * Math.sin((Math.PI * at) / c.dry);
  return b.mid + (b.high - b.mid) * Math.sin((Math.PI * (at - c.dry)) / Math.max(1, c.period - c.dry));
}

/** How far through the tide's cycle it is, 0 … 1 from the moment it last drained (null: still water). */
export function tideFraction(b: WaterBody, tick: number): number | null {
  return b.cycle ? (tideAt(b.cycle, Math.floor(tick)) + (tick - Math.floor(tick))) / b.cycle.period : null;
}

/** Each edge's water body (or -1), for quick lookups. */
export function bodyOfEdge(level: PathLevel, bodies: WaterBody[]): Int16Array {
  const out = new Int16Array(level.edges.length).fill(-1);
  bodies.forEach((b, k) => {
    for (const e of b.edges) out[e] = k;
  });
  return out;
}
