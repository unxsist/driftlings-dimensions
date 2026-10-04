import { Vector3 } from "three/webgpu";
import { edgeLen, edgePoint, type EdgeKind, type PathEdge, type PathLevel } from "@driftlings/pathsim";
import type { GroundProbe } from "../terrain/groundProbe";

const Q = 1024;
/** Links whose walkers leave the ground for a while: their drawn line is shaped to clear the rock. */
const AIR: ReadonlySet<EdgeKind> = new Set<EdgeKind>(["drop", "lift", "updraft", "climb", "bounce", "gust"]);
/** Kinds that rise up a face: they hug it (climbs) or keep clear of it (lifts, updrafts, bounces). */
const RISING: ReadonlySet<EdgeKind> = new Set<EdgeKind>(["lift", "updraft", "climb", "bounce"]);
/** A body's half-depth: how far its middle keeps from a rock face. */
const R = 0.3;
/** A body's half-width: how far its sides keep from a face beside it. */
const SIDE = 0.22;
/** Heights up the body (from the feet) that must stay out of the rock. */
const BODY = [0.12, 0.5, 0.9];

/**
 * The drawn line of a Driftling's trip along a link that leaves the ground: off a cliff, up a
 * lift, an updraft or a climbing rope, over a bounce cap, across a gust. The sim's own line (a
 * curve between its two ends) knows nothing of the rock it passes, so a floater would sink into
 * the cliff under the lip and a lift rider would rise through the edge of the ledge it's going
 * to. Each such link's line is reshaped once, when the level starts, from where the island is
 * solid (a GroundProbe):
 *   - off a lip: out past the cliff's face before falling, then down clear of it;
 *   - up a face: up clear of it (a climber with its hands on it), over the top only once above
 *     the lip, then onto the ledge;
 *   - across a gust: over the banks rather than through them.
 * Both ends stay where the sim's are (on the ground the Driftling walks off and onto), and a
 * Driftling is drawn at the same share of the line as it is of the sim's, so the timing is the
 * sim's own. Only the drawing changes: the sim never sees any of this.
 */
export class AirPaths {
  private lines = new Map<number, Float32Array>();

  constructor(private level: PathLevel, probe: GroundProbe) {
    level.edges.forEach((E, e) => {
      if (AIR.has(E.kind)) this.lines.set(e, shape(E, probe));
    });
  }

  /** Whether edge e's walkers are drawn along a shaped line. */
  has(e: number): boolean {
    return this.lines.has(e);
  }

  /** The drawn point `s` (Q) along edge e, in Q (as the sim's positions), into `out`. False: not shaped. */
  at(e: number, s: number, out: number[]): boolean {
    const L = this.lines.get(e);
    if (!L) return false;
    const n = L.length / 3, len = edgeLen(this.level.edges[e]!);
    const f = Math.max(0, Math.min(1, len > 0 ? s / len : 0)) * (n - 1);
    const k = Math.min(n - 2, Math.floor(f)), t = f - k;
    for (let c = 0; c < 3; c++) out[c] = Math.round((L[k * 3 + c]! * (1 - t) + L[(k + 1) * 3 + c]! * t) * Q);
    return true;
  }

  /** Edge e's drawn line (world units), for the props drawn along it (ropes, columns of light). */
  line(e: number): Vector3[] | null {
    const L = this.lines.get(e);
    if (!L) return null;
    const out: Vector3[] = [];
    for (let k = 0; k < L.length; k += 3) out.push(new Vector3(L[k]!, L[k + 1]!, L[k + 2]!));
    return out;
  }
}

/** One link's drawn line: the sim's, sampled finely, moved out of the rock. */
function shape(E: PathEdge, probe: GroundProbe): Float32Array {
  const len = edgeLen(E);
  const n = Math.max(24, Math.min(400, Math.ceil(len / Q / 0.08)));
  const a = E.pts[0]!, b = E.pts[E.pts.length - 1]!;
  const ax = a[0] / Q, ay = a[1] / Q, az = a[2] / Q, by = b[1] / Q;
  let dx = b[0] / Q - ax, dz = b[2] / Q - az;
  const flat = Math.hypot(dx, dz);
  if (flat < 1e-3) [dx, dz] = [0, 1];
  else [dx, dz] = [dx / flat, dz / flat];
  const h = new Float64Array(n), y = new Float64Array(n), side = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const p = edgePoint(E, Math.round((len * k) / (n - 1)));
    const px = p[0] / Q - ax, pz = p[2] / Q - az;
    h[k] = px * dx + pz * dz;
    side[k] = -px * dz + pz * dx;
    y[k] = p[1] / Q;
  }
  const point = (k: number, hh = h[k]!, yy = y[k]!, ss = side[k]!) => [ax + dx * hh - dz * ss, yy, az + dz * hh + dx * ss] as const;
  /** Whether a body standing at (hh, yy), `ss` to the side of the line, is in rock (with `margin` to spare). */
  const blocked = (k: number, hh: number, yy: number, margin = 0, ss = side[k]!) => {
    for (const [oh, os] of [[0, 0], [R, 0], [-R, 0], [0, SIDE], [0, -SIDE]] as const) {
      const [x, , z] = point(k, hh + oh, yy, ss + os);
      for (const up of BODY) if (probe.density(x, yy + up, z) > -margin) return true;
    }
    return false;
  };
  const rising = RISING.has(E.kind) && by > ay + 0.3, falling = E.kind === "drop" && by < ay - 0.3;
  const top = Math.max(ay, by), bottom = Math.min(ay, by);
  // A fall into the void: its far end isn't ground to land on (it hangs in the air past the
  // island, or in the bulge of the island's root far below the lip), so the end is shaped like
  // the rest and kept clear of the rock, and the line may be pushed further out past the root.
  const bx = b[0] / Q, bz = b[2] / Q;
  const intoVoid = falling && !(probe.floor(bx, by, bz, 0.3, 0.45) !== null && probe.density(bx, by + 0.5, bz) < 0);
  const last = intoVoid ? n : n - 1;
  // Lifts and updrafts: in to the column (a lift's light stands halfway across; an updraft's vent
  // a step out), straight up it to just over the top, then across onto the ledge. (The sim's own
  // lines drift across as they rise and only reach the top as they arrive: they cut the lip.)
  if (rising && (E.kind === "lift" || E.kind === "updraft")) {
    const hop = 0.35, H = h[n - 1]!, hr = E.kind === "lift" ? H * 0.5 : Math.min(0.9, H * 0.35);
    const ease = (t: number) => t * t * (3 - 2 * t);
    for (let k = 1; k < n - 1; k++) {
      const u = k / (n - 1);
      if (u < 0.12) {
        h[k] = hr * ease(u / 0.12);
        y[k] = ay + 0.15 * (u / 0.12);
      } else if (u < 0.8) {
        h[k] = hr;
        y[k] = ay + 0.15 + (by + hop - ay - 0.15) * ease((u - 0.12) / 0.68);
      } else {
        const t = (u - 0.8) / 0.2;
        h[k] = hr + (H - hr) * ease(t);
        y[k] = by + hop * Math.cos(t * Math.PI * 0.5);
      }
      side[k] = side[k]! * (u < 0.12 ? 1 - u / 0.12 : 0);
    }
  }
  // Out of the rock: rising, back toward the open side under the face (a climber hugs it);
  // falling, out past the face of the cliff it leaves.
  const way = rising ? -1 : 1;
  for (let k = 1; k < last; k++) {
    if (y[k]! >= top - 0.02 && !falling) continue;
    if (y[k]! <= bottom + 0.02 && rising) continue;
    const climbing = E.kind === "climb" && y[k]! > ay + 0.04 && y[k]! < by - 0.04;
    if (blocked(k, h[k]!, y[k]!, 8)) {
      // Step by step along the way out until the body's clear, or off to one side (a lift beside
      // a cliff that runs along it): as far as three units, six for a fall past an island's root,
      // twelve into the void (a root can bulge out a long way under the lip).
      for (let d = 0.04; d <= (intoVoid ? 12 : falling ? 6 : 3); d += 0.04) {
        if (!blocked(k, h[k]! + way * d, y[k]!, 8)) {
          h[k] = h[k]! + way * d;
          break;
        }
        if (climbing || d > 1.2) continue;
        const s = [1, -1].find((sg) => !blocked(k, h[k]!, y[k]!, 8, side[k]! + sg * d));
        if (s !== undefined) {
          side[k] = side[k]! + s * d;
          break;
        }
      }
    } else if (climbing) {
      // A climber out in the open pulls in to the face ahead, hands on the rock (if it's in reach).
      for (let d = 0.04; d <= 3; d += 0.04) {
        if (!blocked(k, h[k]! - way * d, y[k]!, 8)) continue;
        h[k] = h[k]! - way * (d - 0.04);
        break;
      }
    }
  }
  // Into the void, a faller never drifts back in under the island (its end hangs below the root):
  // once out past the lip, it stays at least that far out.
  if (intoVoid) for (let k = 1; k < n; k++) h[k] = Math.max(h[k]!, h[k - 1]!);
  // Smooth the line without letting it back into the rock: a few passes of easing each point
  // toward its neighbours, kept only where the body stays clear.
  for (let pass = 0; pass < 6; pass++) {
    for (let k = 1; k < last; k++) {
      // (The end of a fall into the void has no neighbour after it: it eases toward the one before.)
      const k1 = Math.min(n - 1, k + 1), end = k1 === k;
      const want = end ? (h[k - 1]! + h[k]! * 3) / 4 : (h[k - 1]! + h[k]! * 2 + h[k1]!) / 4;
      const wy = end ? y[k]! : (y[k - 1]! + y[k]! * 2 + y[k1]!) / 4;
      const ws = end ? (side[k - 1]! + side[k]! * 3) / 4 : (side[k - 1]! + side[k]! * 2 + side[k1]!) / 4;
      if (!blocked(k, want, wy, 8, ws) || blocked(k, h[k]!, y[k]!, 8)) {
        h[k] = want;
        y[k] = wy;
        side[k] = ws;
      }
    }
  }
  // Last: feet never below the ground they pass over (the edges of a gust's banks, a lip's grass).
  for (let k = 1; k < n - 1; k++) {
    const [x, , z] = point(k);
    const f = probe.floor(x, y[k]!, z, 0.35, 0.05);
    if (f !== null && f > y[k]!) y[k] = f;
  }
  const out = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const p = point(k);
    out.set([p[0], p[1], p[2]], k * 3);
  }
  // The ends exactly where the sim's are (but for a fall into the void: it ends where it fell, clear).
  out.set([ax, ay, az], 0);
  if (!intoVoid) out.set([bx, by, bz], (n - 1) * 3);
  return out;
}
