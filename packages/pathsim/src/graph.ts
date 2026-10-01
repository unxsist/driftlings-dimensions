import { dhypot } from "./detMath";
import type { PathEdge, QVec, EdgeKind, Route } from "./types";

/**
 * Baking edges for levels (authoring time, float maths, done once): a smooth curve through
 * the control points (Catmull-Rom), resampled about every quarter unit into integer points
 * with a cumulative length table. The sim itself only ever reads the baked integers. Only
 * correctly rounded maths here (`dhypot`, no `Math.hypot` or `**`), so every machine bakes the
 * same integers from the same level.
 */
export function bakeEdge(a: number, b: number, kind: EdgeKind, ctrl: [number, number, number][], opts: { oneWay?: boolean; route?: Route; stone?: boolean; drop?: number; step?: number } = {}): PathEdge {
  const step = opts.step ?? 0.25;
  const dense = catmull(ctrl, 12);
  // Resample by arc length.
  const out: [number, number, number][] = [dense[0]!];
  let acc = 0;
  for (let k = 1; k < dense.length; k++) {
    const p = dense[k - 1]!, q = dense[k]!;
    let seg = dhypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    let from = p;
    while (acc + seg >= step) {
      const t = (step - acc) / seg;
      const r: [number, number, number] = [from[0] + (q[0] - from[0]) * t, from[1] + (q[1] - from[1]) * t, from[2] + (q[2] - from[2]) * t];
      out.push(r);
      seg -= step - acc;
      acc = 0;
      from = r;
    }
    acc += seg;
  }
  const last = dense[dense.length - 1]!;
  const tail = out[out.length - 1]!;
  if (dhypot(last[0] - tail[0], last[2] - tail[2], last[1] - tail[1]) > 0.02) out.push(last);
  else out[out.length - 1] = last;
  const pts: QVec[] = out.map(([x, y, z]) => [Math.round(x * 1024), Math.round(y * 1024), Math.round(z * 1024)]);
  const cum = [0];
  for (let k = 1; k < pts.length; k++) {
    const p = pts[k - 1]!, q = pts[k]!;
    cum.push(cum[k - 1]! + Math.round(dhypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])));
  }
  const e: PathEdge = { a, b, kind, pts, cum };
  if (opts.oneWay) e.oneWay = true;
  if (opts.route) e.route = opts.route;
  if (opts.stone) e.stone = true;
  if (opts.drop !== undefined) e.drop = Math.round(opts.drop * 1024);
  return e;
}

/** Catmull-Rom through the points (centripetal-ish via uniform with end padding). */
function catmull(p: [number, number, number][], per: number): [number, number, number][] {
  if (p.length < 2) return p.slice();
  const pts = [p[0]!, ...p, p[p.length - 1]!];
  const out: [number, number, number][] = [];
  for (let k = 1; k < pts.length - 2; k++) {
    const p0 = pts[k - 1]!, p1 = pts[k]!, p2 = pts[k + 1]!, p3 = pts[k + 2]!;
    for (let j = 0; j < per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t;
      const f = (i: 0 | 1 | 2) => 0.5 * (2 * p1[i] + (-p0[i] + p2[i]) * t + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3);
      out.push([f(0), f(1), f(2)]);
    }
  }
  out.push(p[p.length - 1]!);
  return out;
}
