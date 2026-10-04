import { PerspectiveCamera, Vector3 } from "three/webgpu";
import { CameraRig } from "../gfx/cameraRig";

/** A pose the play camera can take: where it looks, from which side, how high and how close. */
export interface ViewPose {
  focus: Vector3;
  yaw: number;
  pitchBias: number;
  zoom: number;
}

/** A box on screen (CSS px). */
export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * A point the opening view should show. Never under a piece of the HUD; `must`: on the screen
 * whatever it takes (the portal), or else (home) on it where a small change brings it in.
 */
export interface Sight {
  at: Vector3;
  must: boolean;
  /** In the open middle of the screen: below the HUD along the top, not in a gap between its pieces. */
  low?: boolean;
}

/** How much room (px) the sights keep from the HUD's pieces. */
const AIR = 24;
/** And from the window's edges (a share of its width and height, at least so many px): well in, not peeping. */
const EDGE = [0.07, 0.06], EDGE_MIN = [64, 44];
/**
 * How far the focus may move (world units, either way, across and up the screen), and in what
 * steps: a coarse look over the whole range, then a finer one round the best. (The portal is
 * often at the far end of a big island: a unit moves it only a few px.)
 */
const PAN = 30, STEP = 2, FINE = 0.5;
/** How far it may pull back (zoom), and in what steps. */
const BACK = 0.2, BACK_STEP = 0.0125;
/** What pulling back costs against moving across (a zoom step about as much as two units). */
const BACK_COST = 160;
/**
 * What each pixel of a home left off the screen costs, up to how many: a home just past the edge
 * is worth bringing in, one far off at the other end of a big island isn't chased. A home the
 * level's own view shows stays in view where it can: losing it costs KEPT more (all at once, so
 * the camera never pulls back for a home it still can't show).
 */
const OFF_HOME = 0.4, HOME_CAP = 160, KEPT = 300;
/** What anything under the HUD, or the portal off the screen, costs a pixel: far more than any move. */
const HIDDEN = 1000;

/**
 * The opening view, kept clear of the HUD. A level's opening view (its own, or the island's middle
 * from the south-east) is set by eye at one window size; at another the level sign, the button log,
 * the skill shelf or the "Let them out" button can sit right over the portal or home, or push them
 * off the screen. This finds the smallest change that shows them in the open: the focus moved a
 * little across or up the screen, and only where that isn't enough, the camera pulled back a
 * touch. The side it looks from and its tilt stay as the level set them, and so does the focus's
 * height (as in play, until the player moves it). `keepOut`: the HUD's pieces on screen.
 */
export function frameOpening(base: ViewPose, sights: Sight[], keepOut: ScreenBox[]): ViewPose {
  if (!sights.length) return base;
  const W = innerWidth, H = innerHeight;
  const ex = Math.max(EDGE_MIN[0]!, W * EDGE[0]!), ey = Math.max(EDGE_MIN[1]!, H * EDGE[1]!);
  const cam = new PerspectiveCamera(32, W / H, 0.1, 2000);
  const boxes = keepOut.map((b) => ({ l: b.left - AIR, t: b.top - AIR, r: b.right + AIR, b: b.bottom + AIR }));
  // Where the HUD along the top ends (the portal comes out below it, not squeezed into a gap
  // between the sign and the button log).
  const band = Math.max(0, ...boxes.filter((b) => b.t < H * 0.3).map((b) => b.b));
  const p = new Vector3(), focus = new Vector3();
  /** Where a sight lands on screen from the pose last placed (z > 1: behind the camera). */
  const screen = (s: Sight) => {
    p.copy(s.at).project(cam);
    return { x: (p.x + 1) * 0.5 * W, y: (1 - p.y) * 0.5 * H, behind: p.z > 1 };
  };
  const offBy = (x: number, y: number) => Math.max(0, ex - x, x - (W - ex), ey - y, y - (H - ey));
  const place = (fx: number, fz: number, zoom: number) => {
    focus.set(fx, base.focus.y, fz);
    CameraRig.place(cam, focus, base.yaw, base.pitchBias, zoom);
    cam.updateMatrixWorld();
  };
  // The homes the level's own view shows: kept in view.
  place(base.focus.x, base.focus.z, base.zoom);
  const kept = sights.map((s) => {
    const o = screen(s);
    return !s.must && !o.behind && offBy(o.x, o.y) === 0;
  });
  /** What this pose costs in sights hidden: px under the HUD or off the screen, weighed. */
  const hidden = (fx: number, fz: number, zoom: number): number => {
    place(fx, fz, zoom);
    let cost = 0;
    sights.forEach((s, k) => {
      const { x, y, behind } = screen(s);
      // Off the screen: how far in it would have to come.
      const off = behind ? 2000 : offBy(x, y);
      cost += s.must ? off * HIDDEN : Math.min(off, HOME_CAP) * OFF_HOME + (kept[k] && off > 0 ? KEPT : 0);
      if (behind) return;
      // Under a piece of the HUD (anywhere it can be seen): the shortest way out of it.
      for (const b of boxes) if (x > b.l && x < b.r && y > b.t && y < b.b) cost += Math.min(x - b.l, b.r - x, y - b.t, b.b - y) * HIDDEN;
      if (s.low && y < band) cost += (band - y) * HIDDEN;
    });
    return cost;
  };
  const x0 = base.focus.x, z0 = base.focus.z;
  const start = hidden(x0, z0, base.zoom);
  if (start === 0) return base;
  // Across the screen and up it, on the ground (the camera looks along -(sin yaw, cos yaw)).
  const rx = Math.cos(base.yaw), rz = -Math.sin(base.yaw), ux = -Math.sin(base.yaw), uz = -Math.cos(base.yaw);
  let best = { cost: start, a: 0, u: 0, zoom: base.zoom };
  const look = (a: number, u: number, back: number, zoom: number) => {
    const fee = Math.hypot(a, u) + back * BACK_COST;
    if (fee >= best.cost) return;
    const cost = hidden(x0 + rx * a + ux * u, z0 + rz * a + uz * u, zoom) + fee;
    if (cost < best.cost) best = { cost, a, u, zoom };
  };
  for (let back = 0; back <= BACK + 1e-6; back += BACK_STEP) {
    const zoom = Math.max(0.06, base.zoom - back);
    for (let a = -PAN; a <= PAN; a += STEP) for (let u = -PAN; u <= PAN; u += STEP) look(a, u, back, zoom);
    // Finer, round the best so far (at this pull-back).
    const { a: ba, u: bu } = best;
    for (let a = ba - STEP; a <= ba + STEP; a += FINE) for (let u = bu - STEP; u <= bu + STEP; u += FINE) look(a, u, back, zoom);
    // Pulling back further only costs more than what's left to gain.
    if (best.cost < (back + BACK_STEP) * BACK_COST) break;
  }
  const x = x0 + rx * best.a + ux * best.u, z = z0 + rz * best.a + uz * best.u;
  return { ...base, focus: new Vector3(x, base.focus.y, z), zoom: best.zoom };
}
