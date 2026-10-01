import { MathUtils, Vector3 } from "three/webgpu";
import type { CameraRig } from "./cameraRig";
import { onSettings, settings, type CamPrefs, type CamScheme } from "../ui/settings";

/**
 * The camera, in one of three control schemes (orbit is the default; Settings › Controls):
 *
 *   orbit      drag rotates/tilts round the focus · right-, middle-, Shift- or Space-drag pans
 *              · double-click the ground to re-centre there
 *   strategy   right- or middle-drag rotates/tilts · Space-drag pans · screen edges pan
 *   glade      left-drag grabs the world · right-drag rotates
 *
 * The wheel is the same for a mouse and a trackpad, so nothing has to guess which you hold:
 * scrolling up/down (a wheel, or two fingers) zooms, pinching zooms, scrolling sideways (two
 * fingers, or Shift + wheel) turns round the focus.
 * Keys everywhere: WASD / arrows pan · Q / E rotate.
 * Touch: one finger orbits (a tap clicks), two fingers pinch to zoom, drag to pan and twist to
 * turn (see TwoFinger).
 */
export type { CamScheme, CamPrefs } from "../ui/settings";

export class FreeCam {
  private drag: { x: number; y: number; moved: number; button: number; t: number; slop: number } | null = null;
  private keys = new Set<string>();
  /** Pan velocity in screen px/s, for momentum after a drag. */
  private vel = { x: 0, y: 0 };
  /** When set, the camera follows this point (e.g. a driftling) until the player pans. */
  follow: (() => Vector3 | null) | null = null;
  /** The player has moved the focus: from then on it rides the terrain height. */
  private panned = false;
  prefs: CamPrefs = settings().controls.camera;
  /** A smooth re-centre in progress (orbit scheme click). */
  private recentre: Vector3 | null = null;
  private pointer = { x: -1, y: -1, inside: false };

  constructor(
    private rig: CameraRig,
    private opts: {
      heightAt(x: number, z: number): number;
      bounds: { x0: number; x1: number; z0: number; z1: number };
      /** Islands you can walk under: the underside height, and orbiting may go below. */
      underAt?(x: number, z: number): number;
    },
  ) {
    onSettings((st) => (this.prefs = st.controls.camera));
    addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey) return;
      this.keys.add(e.key.toLowerCase());
    });
    addEventListener("keyup", (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase()));
    addEventListener("blur", () => this.keys.clear());
    addEventListener("pointermove", (e: PointerEvent) => {
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.pointer.inside = true;
    });
    document.addEventListener("pointerleave", () => (this.pointer.inside = false));
  }

  get scheme(): CamScheme {
    return this.prefs.scheme;
  }

  /** World units per screen pixel at the focus. */
  private perPixel(): number {
    const c = this.rig.camera;
    const d = c.position.distanceTo(this.rig.target);
    return (2 * d * Math.tan(MathUtils.degToRad(c.fov) / 2)) / innerHeight;
  }

  private pitch() {
    const c = this.rig.camera.position, t = this.rig.target;
    return Math.atan2(c.y - t.y, Math.hypot(c.x - t.x, c.z - t.z));
  }

  /** Drag the ground by a screen-space delta (px): it follows your finger/pointer. */
  panScreen(dx: number, dy: number) {
    const k = this.perPixel() * this.prefs.pan;
    const yaw = this.rig.yaw;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    // Looking down steeply, vertical drags cover more ground than horizontal ones.
    const pitchK = 1 / Math.max(0.35, Math.abs(Math.sin(this.pitch())));
    this.moveGoal(-dx * k * rx + dy * k * pitchK * fx, -dx * k * rz + dy * k * pitchK * fz);
  }

  private moveGoal(dx: number, dz: number) {
    this.follow = null;
    this.recentre = null;
    this.panned = true;
    const g = this.rig.goal, b = this.opts.bounds;
    g.x = MathUtils.clamp(g.x + dx, b.x0, b.x1);
    g.z = MathUtils.clamp(g.z + dz, b.z0, b.z1);
    // Direct: the view follows the goal immediately (no trailing).
    this.rig.target.x = g.x;
    this.rig.target.z = g.z;
  }

  private orbit(dx: number, dy: number) {
    const r = this.prefs.rotate;
    this.rig.yaw -= dx * 0.006 * r;
    this.rig.pitchBias = MathUtils.clamp(this.rig.pitchBias + dy * 0.004 * r * (this.prefs.invertY ? -1 : 1), this.opts.underAt ? -1.45 : -0.3, 0.75);
  }

  /** Smoothly bring a point to the middle of the view (orbit scheme: click on the ground). */
  centreOn(p: Vector3) {
    this.follow = null;
    this.panned = true;
    this.recentre = p.clone();
  }

  pointerDown(e: PointerEvent) {
    // A fingertip wobbles more than a mouse: it takes a longer move to turn a tap into a drag.
    const slop = e.pointerType === "touch" ? 12 : 5;
    this.drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button, t: performance.now(), slop };
    this.vel.x = this.vel.y = 0;
  }

  /** Returns true while this pointer gesture is a camera drag (not a click). */
  pointerMove(e: PointerEvent): boolean {
    const d = this.drag;
    if (!d) return false;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    const now = performance.now(), dtm = Math.max(1, now - d.t) / 1000;
    d.moved += Math.abs(dx) + Math.abs(dy);
    d.x = e.clientX;
    d.y = e.clientY;
    d.t = now;
    if (d.moved <= d.slop) return false;
    const s = this.scheme, space = this.keys.has(" ");
    let rotate: boolean, pan: boolean;
    if (s === "orbit") {
      rotate = d.button === 0 && !space && !e.shiftKey;
      pan = (d.button === 0 && (space || e.shiftKey)) || d.button === 2 || d.button === 1;
    } else if (s === "strategy") {
      rotate = d.button === 2 || (d.button === 1 && !e.shiftKey) || (d.button === 0 && e.altKey);
      pan = (d.button === 0 && space) || (d.button === 1 && e.shiftKey);
    } else {
      rotate = d.button === 2 || (d.button === 0 && e.altKey);
      pan = d.button === 0 && !e.altKey;
    }
    if (rotate) this.orbit(dx, dy);
    else if (pan) {
      this.panScreen(dx, dy);
      this.vel.x = this.vel.x * 0.6 + (dx / dtm) * 0.4;
      this.vel.y = this.vel.y * 0.6 + (dy / dtm) * 0.4;
    }
    return true;
  }

  /** Ends the gesture; returns it if it was a click (little movement), else null. */
  pointerUp(): { button: number } | null {
    const d = this.drag;
    this.drag = null;
    if (d && performance.now() - d.t > 80) this.vel.x = this.vel.y = 0;
    return d && d.moved <= d.slop ? { button: d.button } : null;
  }

  /** Drops the drag in progress without a click (a second finger landed). */
  cancelDrag() {
    this.drag = null;
    this.vel.x = this.vel.y = 0;
  }

  get dragging(): boolean {
    return !!this.drag && this.drag.moved > this.drag.slop;
  }

  /** Two-finger pinch: fingers spreading by k zoom in. */
  pinch(k: number) {
    this.zoomBy(Math.log(k) * 0.6, null);
  }

  /** Two-finger twist: the world turns with the fingers. */
  twist(da: number) {
    this.rig.yaw += da * this.prefs.rotate;
  }

  private zoomBy(amount: number, toward: Vector3 | null) {
    const before = this.rig.zoomGoal;
    this.rig.zoomGoal = MathUtils.clamp(before + amount * this.prefs.zoom, 0, 1);
    const dz = this.rig.zoomGoal - before;
    // Zooming in draws the view toward the cursor (orbit keeps its focus).
    if (dz > 0 && toward && this.scheme !== "orbit") {
      const g = this.rig.goal;
      const k = Math.min(0.35, dz * 2.2);
      this.moveGoal((toward.x - g.x) * k, (toward.z - g.z) * k);
    }
  }

  /** Wheel, two-finger scroll or pinch (a pinch arrives as ctrl + wheel). Up/down zooms,
   * sideways turns round the focus — for a mouse and a trackpad alike. */
  wheel(e: WheelEvent, toward: Vector3 | null) {
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    if (e.ctrlKey) {
      this.zoomBy(-e.deltaY * 0.008, toward);
      return;
    }
    const dx = e.deltaX * unit, dy = e.deltaY * unit;
    if (dy) this.zoomBy(-dy * 0.0009, toward);
    if (dx) this.rig.yaw += dx * 0.004 * this.prefs.rotate;
  }

  update(dt: number) {
    // Keyboard pan: about 40% of the view per second.
    let px = 0, py = 0;
    const K = settings().controls.keys, has = (k: string) => this.keys.has(k);
    if (has(K.panLeft) || has("arrowleft")) px += 1;
    if (has(K.panRight) || has("arrowright")) px -= 1;
    if (has(K.panUp) || has("arrowup")) py += 1;
    if (has(K.panDown) || has("arrowdown")) py -= 1;
    // Strategy: the screen's edges pan too.
    if (this.scheme === "strategy" && this.prefs.edgePan && this.pointer.inside && !this.drag && document.hasFocus()) {
      const m = 14;
      if (this.pointer.x >= 0 && this.pointer.x < m) px += 1;
      if (this.pointer.x > innerWidth - m) px -= 1;
      if (this.pointer.y >= 0 && this.pointer.y < m) py += 1;
      if (this.pointer.y > innerHeight - m) py -= 1;
    }
    if (px || py) this.panScreen(px * innerWidth * 0.4 * dt, py * innerHeight * 0.4 * dt);
    if (has(K.turnLeft)) this.rig.yaw += 1.6 * dt * this.prefs.rotate;
    if (has(K.turnRight)) this.rig.yaw -= 1.6 * dt * this.prefs.rotate;
    // Momentum after a flick.
    if (!this.drag && (Math.abs(this.vel.x) > 4 || Math.abs(this.vel.y) > 4)) {
      this.panScreen(this.vel.x * dt, this.vel.y * dt);
      const decay = Math.exp(-dt * 5);
      this.vel.x *= decay;
      this.vel.y *= decay;
    }
    if (this.recentre) {
      const g = this.rig.goal, k = 1 - Math.exp(-dt * 6);
      g.x += (this.recentre.x - g.x) * k;
      g.z += (this.recentre.z - g.z) * k;
      if (Math.hypot(this.recentre.x - g.x, this.recentre.z - g.z) < 0.05) this.recentre = null;
    }
    const f = this.follow?.();
    if (f) this.rig.goal.copy(f);
    else if (this.follow) this.follow = null;
    // Ride the terrain: ease the focus height toward the ground under it.
    const g = this.rig.goal;
    const below = this.opts.underAt && this.pitch() < -0.05;
    const h = below ? this.opts.underAt!(g.x, g.z) - 0.4 : this.opts.heightAt(g.x, g.z) + 0.4;
    if (!f && this.panned) g.y += (h - g.y) * Math.min(1, dt * 8);
  }
}
