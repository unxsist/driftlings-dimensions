import { Vector3 } from "three/webgpu";
import { edgeLen, edgePoint, type PathLevel } from "@driftlings/pathsim";

const Q = 1024;
/** A Q-unit point as a world position. */
export const wv = (p: readonly number[]) => new Vector3(p[0]! / Q, p[1]! / Q, p[2]! / Q);

/** The ground under a point (NaN off the island). */
export type Ground = (x: number, z: number) => number;

/**
 * A spot about `dist` off the path at node k for a prop that belongs to it (a prism pedestal, a
 * rune stone, a kite post): clear of every path leaving the node, on firm ground near the path's
 * height, and leaning toward `toward` (a direction, or nothing) when there's a choice.
 */
export function besidePath(level: PathLevel, k: number, ground: Ground, dist: number, toward?: Vector3): Vector3 {
  const n = wv(level.nodes[k]!.pos);
  const away: Vector3[] = [];
  for (const E of level.edges) {
    if (E.a !== k && E.b !== k) continue;
    const q = wv(edgePoint(E, E.a === k ? Math.min(edgeLen(E), 600) : Math.max(0, edgeLen(E) - 600)));
    const d = q.sub(n).setY(0);
    // A path straight up or down (a lift, an updraft) has no say.
    if (d.lengthSq() > 0.01) away.push(d.normalize());
  }
  let best = n.clone(), bestScore = -Infinity;
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2, d = new Vector3(Math.sin(ang), 0, Math.cos(ang));
    const at = n.clone().addScaledVector(d, dist);
    const h = ground(at.x, at.z);
    let score = (away.length ? Math.min(...away.map((w) => 1 - w.dot(d))) : 1) * 2 + (toward ? d.dot(toward) * 0.6 : 0);
    if (Number.isNaN(h) || Math.abs(h - n.y) > 0.7) score -= 10;
    if (score > bestScore) {
      bestScore = score;
      best = at.setY(Number.isNaN(h) || Math.abs(h - n.y) > 0.7 ? n.y : Math.min(n.y, h) - 0.02);
    }
  }
  return best;
}
