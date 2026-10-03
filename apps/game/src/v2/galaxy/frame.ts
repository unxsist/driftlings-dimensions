import { MathUtils, PerspectiveCamera, Vector3 } from "three/webgpu";

/** A rectangle on screen (CSS px). */
export interface Rect { l: number; t: number; r: number; b: number }

/** What a camera shot must show whole. */
export interface Sight {
  /** Things in the galaxy, each as a few points round it (an island with its props and roots). */
  solids: Vector3[][];
  /** Felt tags hung over points in the galaxy: the point, how far above it the tag's bottom edge
   * hangs, and the tag's height (on screen, CSS px). A tag needs that much room over its point; it
   * can slide sideways to stay on screen, so only its height is framed. */
  tags: { at: Vector3; lift: number; h: number }[];
}

/** The open sky a shot must fit in: `room` (inside the window's edges, under the beam, over the
 * hint) less the HUD pieces in it (`keepOut`: the sign, the button perch, the lanterns). */
export interface Sky { room: Rect; keepOut: Rect[] }

/** The camera's orbit round its focus. */
export interface Orbit { yaw: number; pitch: number; dist: number; focus: Vector3 }

/** The window (CSS px), how near and far the camera may stand, and how far it sways either way round
 * its yaw while the shot holds (radians: everything must stay whole all through the sway). */
export interface Frame { W: number; H: number; near: number; far: number; sway: number }

/** Where a camera on an orbit stands. */
export function orbitTo(cam: PerspectiveCamera, o: Orbit): void {
  const f = o.focus;
  cam.position.set(f.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, f.y + Math.sin(o.pitch) * o.dist, f.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
  cam.lookAt(f);
}

const meets = (a: Rect, o: Rect) => a.l < o.r && a.r > o.l && a.t < o.b && a.b > o.t;
const probe = new PerspectiveCamera();
const v = new Vector3();

/**
 * Frames a shot: keeps its angle (yaw, pitch) and finds the nearest distance, and the focus, at which
 * everything in `sight` is whole on screen, inside the sky's room and clear of the HUD, as near the
 * room's middle as the HUD allows. So the galaxy fills whatever window it's in (a wide desktop, a
 * tall phone, a short landscape one) and nothing hides behind the sign or runs off an edge.
 *
 * Moving the focus across the view slides the picture (all but exactly: nearer things slide a little
 * more), so the search runs on screen: for each distance, the boxes of everything are projected once
 * and the free slides of that picture tried, nearest the middle first. Two rounds settle the parallax.
 */
export function frameShot(cam: PerspectiveCamera, from: Orbit, sight: Sight, sky: Sky, { W, H, near, far, sway }: Frame): Orbit {
  probe.fov = cam.fov;
  probe.aspect = cam.aspect;
  probe.near = cam.near;
  probe.far = cam.far;
  probe.updateProjectionMatrix();
  const shot: Orbit = { ...from, focus: from.focus.clone() };
  const yaws = sway > 0 ? [from.yaw - sway, from.yaw, from.yaw + sway] : [from.yaw];
  /** The screen box of everything seen from `dist`, all through the sway (null: something is behind the camera). */
  const boxesAt = (dist: number): Rect[] | null => {
    const out: Rect[] = [...sight.solids, ...sight.tags].map(() => ({ l: Infinity, t: Infinity, r: -Infinity, b: -Infinity }));
    const grow = (b: Rect, l: number, t: number, r: number, bt: number) => {
      b.l = Math.min(b.l, l); b.t = Math.min(b.t, t); b.r = Math.max(b.r, r); b.b = Math.max(b.b, bt);
    };
    for (const yaw of yaws) {
      orbitTo(probe, { ...shot, yaw, dist });
      probe.updateMatrixWorld();
      for (let i = 0; i < sight.solids.length; i++) {
        for (const p of sight.solids[i]!) {
          v.copy(p).project(probe);
          if (v.z > 1) return null;
          const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
          grow(out[i]!, x, y, x, y);
        }
      }
      sight.tags.forEach((t, k) => {
        v.copy(t.at).project(probe);
        const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H - t.lift;
        grow(out[sight.solids.length + k]!, x, y - t.h, x, y);
      });
    }
    return out;
  };
  /** The slide (px) that puts every box in the room and clear of the HUD, nearest the middle; null if none. */
  const slideFor = (boxes: Rect[]): { x: number; y: number } | null => {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const o of boxes) {
      l = Math.min(l, o.l); t = Math.min(t, o.t); r = Math.max(r, o.r); b = Math.max(b, o.b);
    }
    const { room, keepOut } = sky;
    const x0 = room.l - l, x1 = room.r - r, y0 = room.t - t, y1 = room.b - b;
    if (x0 > x1 || y0 > y1) return null;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, n = 10;
    const tries: { x: number; y: number; d: number }[] = [];
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n; j++) {
        const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * j) / n;
        tries.push({ x, y, d: Math.hypot(x - mx, y - my) });
      }
    }
    tries.sort((p, q) => p.d - q.d);
    const clearAt = (x: number, y: number) => boxes.every((o) => !keepOut.some((k) => meets({ l: o.l + x, r: o.r + x, t: o.t + y, b: o.b + y }, k)));
    /** The middle of the run of clear slides through `at` (between lo and hi), so the picture sits
     * evenly in the sky the HUD leaves, not hard up under it with the air all at the other end. */
    const centre = (lo: number, hi: number, at: number, ok: (v: number) => boolean) => {
      const step = (hi - lo) / 48;
      if (step <= 0) return at;
      let a = at, b = at;
      while (a - step >= lo && ok(a - step)) a -= step;
      while (b + step <= hi && ok(b + step)) b += step;
      return (a + b) / 2;
    };
    for (const s of tries) {
      if (!clearAt(s.x, s.y)) continue;
      const y = centre(y0, y1, s.y, (y) => clearAt(s.x, y));
      return { x: centre(x0, x1, s.x, (x) => clearAt(x, y)), y };
    }
    return null;
  };
  for (let round = 0; round < 3; round++) {
    // The nearest distance with a free slide (searched in log steps between near and far).
    let lo = Math.log(near), hi = Math.log(far);
    let best: { dist: number; slide: { x: number; y: number } } | null = null;
    const atFar = boxesAt(far);
    const farSlide = atFar && slideFor(atFar);
    if (!farSlide) return { ...shot, dist: far };
    best = { dist: far, slide: farSlide };
    for (let k = 0; k < 14; k++) {
      const mid = (lo + hi) / 2, dist = Math.exp(mid);
      const boxes = boxesAt(dist);
      const slide = boxes && slideFor(boxes);
      if (slide) {
        best = { dist, slide };
        hi = mid;
      } else lo = mid;
    }
    // Slide the focus across the view by as much (a pixel is this much galaxy at the focus).
    shot.dist = best.dist;
    orbitTo(probe, shot);
    probe.updateMatrixWorld();
    const px = (2 * shot.dist * Math.tan(MathUtils.degToRad(probe.fov / 2))) / H;
    const right = new Vector3().setFromMatrixColumn(probe.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(probe.matrixWorld, 1);
    shot.focus.addScaledVector(right, -best.slide.x * px).addScaledVector(up, best.slide.y * px);
    if (Math.hypot(best.slide.x, best.slide.y) < 1) break;
  }
  return shot;
}
