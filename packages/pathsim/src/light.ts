import { dhypot } from "./detMath";
import type { LightGraph, QVec } from "./types";

/**
 * Light beams (Crystal Caverns). Sources shine along all their lanes. A beam reaching a point
 * without a prism carries straight on (the most straight-on lane within about 60°) or stops;
 * reaching a point with a prism, it splits along every other lane. Beams are lanes with a
 * direction: beam 2·l runs lanes[l][0] → lanes[l][1], beam 2·l + 1 the other way.
 */

/** cos 60° in the units of `unit()` dot products (1024 · 1024 / 2). */
const STRAIGHT_ENOUGH = 524288;

/** A direction scaled to about 1024 long, in whole numbers (zero for a zero vector). */
function unit(from: QVec, to: QVec): [number, number, number] {
  const x = to[0] - from[0], y = to[1] - from[1], z = to[2] - from[2];
  const l = dhypot(x, y, z);
  if (l === 0) return [0, 0, 0];
  return [Math.round((x * 1024) / l), Math.round((y * 1024) / l), Math.round((z * 1024) / l)];
}

/** The beam along lane l leaving point p. */
export function beamFrom(lanes: [number, number][], l: number, p: number): number {
  return 2 * l + (lanes[l]![0] === p ? 0 : 1);
}

/** The point beam h runs to. */
export function beamTo(lanes: [number, number][], h: number): number {
  const lane = lanes[h >> 1]!;
  return h & 1 ? lane[0] : lane[1];
}

/**
 * Bake a light graph: points (Q), the path node under each (-1 for a free-standing beacon),
 * lanes and sources, plus the `through` table of where light carries on at each point when
 * no prism stands there (worked out once, in whole numbers, so every machine agrees).
 */
export function bakeLight(points: QVec[], node: number[], lanes: [number, number][], sources: number[]): LightGraph {
  const at = lanesAt(points.length, lanes);
  const through = new Array<number>(lanes.length * 2).fill(-1);
  for (let h = 0; h < lanes.length * 2; h++) {
    const l = h >> 1, from = h & 1 ? lanes[l]![1] : lanes[l]![0], to = beamTo(lanes, h);
    if (from === to) continue;
    const din = unit(points[from]!, points[to]!);
    let best = -1, bestDot = STRAIGHT_ENOUGH - 1;
    for (const l2 of at[to]!) {
      if (l2 === l) continue;
      const out = beamFrom(lanes, l2, to), next = beamTo(lanes, out);
      if (next === to) continue;
      const dout = unit(points[to]!, points[next]!);
      const dot = din[0] * dout[0] + din[1] * dout[1] + din[2] * dout[2];
      // Ties go to the lower lane (it was seen first).
      if (dot > bestDot) {
        bestDot = dot;
        best = out;
      }
    }
    through[h] = best;
  }
  return { points: points.map((p) => [p[0], p[1], p[2]] as QVec), node: node.slice(), lanes: lanes.map(([a, b]) => [a, b] as [number, number]), sources: sources.slice(), through };
}

/** The lanes touching each point, in lane order. */
export function lanesAt(points: number, lanes: [number, number][]): number[][] {
  const at: number[][] = Array.from({ length: points }, () => []);
  lanes.forEach(([a, b], l) => {
    at[a]?.push(l);
    if (b !== a) at[b]?.push(l);
  });
  return at;
}

/**
 * Where the light reaches with prisms standing at the given points: every lit beam and every
 * lit point (sources are always lit). A breadth-first walk in lane order, each beam once.
 */
export function shine(g: LightGraph, at: number[][], prism: (point: number) => boolean): { beams: Uint8Array; points: Uint8Array } {
  const beams = new Uint8Array(g.lanes.length * 2), points = new Uint8Array(g.points.length);
  const queue: number[] = [];
  const send = (h: number) => {
    if (beams[h]) return;
    beams[h] = 1;
    queue.push(h);
  };
  for (const s of g.sources) {
    if (s < 0 || s >= points.length) continue;
    points[s] = 1;
    for (const l of at[s]!) send(beamFrom(g.lanes, l, s));
  }
  for (let q = 0; q < queue.length; q++) {
    const h = queue[q]!, l = h >> 1, p = beamTo(g.lanes, h);
    points[p] = 1;
    if (prism(p)) {
      for (const l2 of at[p]!) if (l2 !== l) send(beamFrom(g.lanes, l2, p));
    } else if (g.through[h]! >= 0) send(g.through[h]!);
  }
  return { beams, points };
}
