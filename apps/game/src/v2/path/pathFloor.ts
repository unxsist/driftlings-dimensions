import { Mat } from "@driftlings/field";
import type { EdgeKind, PathLevel } from "@driftlings/pathsim";
import type { GroundProbe, Slab } from "../terrain/groundProbe";

const Q = 1024;
/** Brush units (the terrain's integer brushes): 64 to a world unit. */
const B = 64;
/** Paths walked on the island's own ground (bridges, glass and the tide's bars have their own). */
const OWN_GROUND: ReadonlySet<EdgeKind> = new Set<EdgeKind>(["walk", "gate", "door"]);
/** A slab's half width (the path's own width, and the walkers' sway), half thickness, and how far its top sits under the path's line. */
const HALF_W = 0.7, HALF_H = 0.35, SINK = 0.08;
/** How far a slab reaches past the bare stretch into the ground either side, and its longest piece. */
const OVERLAP = 0.45, PIECE = 1;

/**
 * Ground under every path a Driftling walks on its feet. Here and there the island as baked has
 * none under a stretch of a path: Lantern Terraces' cave opens out of the cliff right where its
 * path runs, and Coral Crown's beach path crosses a dip of the sea's carve. A walker there could
 * only float over the gap or stop at its rim while the sim walked it on. So a slab of the ground
 * either side is laid under each such stretch, the path's own width, its top just under the path:
 * the terrain draws it as an edit (only the chunks it touches mesh again), and the ground probe
 * stands walkers on it. Stretches still inside rock (a tunnel or a wall not yet opened) are left
 * alone. The sim never hears of any of it.
 */
export function pathFloors(level: PathLevel, probe: GroundProbe): Slab[] {
  const slabs: Slab[] = [];
  level.edges.forEach((E) => {
    if (!OWN_GROUND.has(E.kind)) return;
    const n = E.pts.length;
    const at = (k: number) => [E.pts[k]![0] / Q, E.pts[k]![1] / Q, E.pts[k]![2] / Q] as const;
    // Bare: no ground within reach under the line, and open air over it (not an unopened tunnel).
    const bare = E.pts.map((_, k) => {
      const [x, y, z] = at(k);
      return probe.floor(x, y, z, 0.4, 0.6) === null && probe.density(x, y + 0.5, z) < 0;
    });
    for (let k = 0; k < n; k++) {
      if (!bare[k]) continue;
      let j = k;
      while (j + 1 < n && bare[j + 1]) j++;
      // The ground the stretch leaves (its material, for the slab), and how far it runs.
      const [gx, gy, gz] = at(Math.max(0, k - 1));
      const gf = probe.floor(gx, gy, gz, 0.4, 0.6);
      const mat = gf === null ? Mat.SOIL : probe.material(gx, gf - 0.1, gz);
      const s0 = Math.max(0, E.cum[k]! / Q - OVERLAP), s1 = Math.min(E.cum[n - 1]! / Q, E.cum[j]! / Q + OVERLAP);
      const pieces = Math.max(1, Math.ceil((s1 - s0) / PIECE));
      for (let p = 0; p < pieces; p++) {
        const a = point(E, s0 + ((s1 - s0) * p) / pieces), b = point(E, s0 + ((s1 - s0) * (p + 1)) / pieces);
        const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz) || 1;
        const top = Math.min(a[1], b[1]) - SINK;
        slabs.push({
          x: Math.round(((a[0] + b[0]) / 2) * B), y: Math.round((top - HALF_H) * B), z: Math.round(((a[2] + b[2]) / 2) * B),
          fx: Math.round((dx / len) * 16384), fz: Math.round((dz / len) * 16384),
          hl: Math.round((len / 2 + 0.15) * B), hw: Math.round(HALF_W * B), hh: Math.round(HALF_H * B),
          mat: mat === Mat.AIR || mat === Mat.CRUMBLE ? Mat.SOIL : mat,
        });
      }
      k = j;
    }
  });
  return slabs;
}

/** The point `s` units along an edge's samples (world units). */
function point(E: PathLevel["edges"][number], s: number): [number, number, number] {
  const want = s * Q;
  let k = 1;
  while (k < E.cum.length - 1 && E.cum[k]! < want) k++;
  const c0 = E.cum[k - 1]!, c1 = E.cum[k]!, t = c1 > c0 ? Math.max(0, Math.min(1, (want - c0) / (c1 - c0))) : 0;
  const p = E.pts[k - 1]!, q = E.pts[k]!;
  return [(p[0] + (q[0] - p[0]) * t) / Q, (p[1] + (q[1] - p[1]) * t) / Q, (p[2] + (q[2] - p[2]) * t) / Q];
}

/** A slab as the terrain's worker lays it (an `addPlank` brush). */
export const slabBrush = (s: Slab) => ({ op: "plank", x: s.x, y: s.y, z: s.z, fx: s.fx, fz: s.fz, hl: s.hl, hw: s.hw, hh: s.hh, mat: s.mat });
