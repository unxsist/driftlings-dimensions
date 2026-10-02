import { Plane, Ray, Raycaster, Sphere, Vector2, Vector3, type PerspectiveCamera } from "three/webgpu";
import type { LevelSpec } from "@driftlings/levels3";
import { edgePoints, type V3 } from "./geometry";
import type { Handle, Hit } from "./overlay";

/** Kinds of thing a tool wants to find under the pointer. */
export type HitKind = Hit["kind"];

/**
 * Finding what's under the pointer: handles by their distance on screen (28 px with a mouse,
 * 44 px under a finger), paths by the distance to their line on screen, props by their bounding
 * spheres, and the ground by a ray onto the island (or, out over the sky, onto a level plane).
 */
export class Picker {
  private ray = new Raycaster();
  private v = new Vector3();

  constructor(
    private camera: PerspectiveCamera,
    private o: {
      handles(): Handle[];
      spec(): LevelSpec;
      /** The island's raycast targets (terrain chunks). */
      ground(ndc: Vector2): Vector3 | null;
      /** Each prop's bounding sphere (world), or null. */
      propSphere(i: number): Sphere | null;
    },
  ) {}

  ndc(x: number, y: number): Vector2 {
    return new Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  }

  /** A world point on screen (px). */
  toScreen(p: Vector3 | V3): [number, number, boolean] {
    if (Array.isArray(p)) this.v.set(p[0], p[1], p[2]);
    else this.v.copy(p);
    this.v.project(this.camera);
    return [(this.v.x + 1) * 0.5 * innerWidth, (1 - this.v.y) * 0.5 * innerHeight, this.v.z < 1];
  }

  /** The nearest handle of these kinds within reach of (x, y). */
  handle(x: number, y: number, kinds: HitKind[], touch: boolean): Hit | null {
    const reach = touch ? 44 : 28;
    let best: Handle | null = null, bestD = Infinity;
    for (const h of this.o.handles()) {
      if (!kinds.includes(h.hit.kind)) continue;
      const [sx, sy, front] = this.toScreen(h.at);
      if (!front) continue;
      // Higher-ranked handles win ties: they count as a little closer.
      const d = Math.hypot(sx - x, sy - y) - h.rank * 3;
      if (d < reach && d < bestD) {
        bestD = d;
        best = h;
      }
    }
    return best?.hit ?? null;
  }

  /** The nearest path within reach on screen, and the point on it under the pointer. */
  edge(x: number, y: number, touch: boolean, filter?: (k: number) => boolean): { index: number; at: V3 } | null {
    const reach = touch ? 26 : 16;
    const s = this.o.spec();
    let best: { index: number; at: V3 } | null = null, bestD = reach;
    s.edges.forEach((e, k) => {
      if (filter && !filter(k)) return;
      const pts = edgePoints(s, e);
      let prev: [number, number, boolean] | null = null;
      for (let i = 0; i < pts.length; i += 2) {
        const p = pts[i]!;
        const q = this.toScreen(p);
        if (prev && q[2] && prev[2]) {
          const [ax, ay] = prev, [bx, by] = q;
          const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2));
          const d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
          if (d < bestD) {
            bestD = d;
            const a = pts[Math.max(0, i - 2)]!;
            best = { index: k, at: [a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t, a[2] + (p[2] - a[2]) * t] };
          }
        }
        prev = q;
      }
    });
    return best;
  }

  /** The nearest prop the pointer's ray passes through. */
  prop(x: number, y: number): number | null {
    this.ray.setFromCamera(this.ndc(x, y), this.camera);
    const r: Ray = this.ray.ray;
    let best: number | null = null, bestT = Infinity;
    const n = this.o.spec().props?.length ?? 0;
    for (let i = 0; i < n; i++) {
      const s = this.o.propSphere(i);
      if (!s) continue;
      const hit = r.intersectSphere(s, this.v);
      if (!hit) continue;
      const t = hit.distanceTo(r.origin);
      if (t < bestT) {
        bestT = t;
        best = i;
      }
    }
    return best;
  }

  /** The island under (x, y); out over the sky, the level plane at height `y0` instead. */
  ground(x: number, y: number, y0: number): { p: Vector3; onIsland: boolean } | null {
    const ndc = this.ndc(x, y);
    const g = this.o.ground(ndc);
    if (g) return { p: g, onIsland: true };
    return this.plane(x, y, y0);
  }

  /** Where the pointer's ray meets the level plane at height y0. */
  plane(x: number, y: number, y0: number): { p: Vector3; onIsland: boolean } | null {
    this.ray.setFromCamera(this.ndc(x, y), this.camera);
    const p = this.ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -y0), new Vector3());
    return p ? { p, onIsland: false } : null;
  }

  /**
   * Where the pointer's ray meets a vertical plane through `at` that faces the camera (the
   * height gizmo: drag a knob up and down its stalk).
   */
  upright(x: number, y: number, at: Vector3): Vector3 | null {
    this.ray.setFromCamera(this.ndc(x, y), this.camera);
    const n = this.camera.position.clone().sub(at).setY(0);
    if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
    n.normalize();
    return this.ray.ray.intersectPlane(new Plane().setFromNormalAndCoplanarPoint(n, at), new Vector3());
  }
}
