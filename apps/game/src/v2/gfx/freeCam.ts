import { MathUtils, Vector3 } from "three/webgpu";
import type { CameraRig } from "./cameraRig";

/**
 * The camera, in one of three control schemes (the player picks on the camera test page):
 *
 *   strategy   mouse: wheel zooms · right- or middle-drag rotates/tilts · edges and WASD pan
 *              trackpad: pinch zooms · two-finger scroll rotates/tilts · hold Space and drag to pan
 *   orbit      drag rotates/tilts round the focus · wheel or pinch zooms · click ground to re-centre
 *              (WASD pans; trackpad two-finger scroll rotates too)
 *   glade      left-drag grabs the world · right-drag rotates · wheel zooms toward the cursor
 *              trackpad: two-finger scroll pans · pinch zooms · ⌥ + two-finger rotates
 *
 * Mouse or trackpad? A mouse wheel always zooms — until the pad gives itself away with a pinch
 * or a sideways scroll, and from then on scrolling is a gesture. `input` can pin it.
 * Keys everywhere: WASD / arrows pan · Q / E rotate.
 */
export type CamScheme = "strategy" | "orbit" | "glade";
export type CamInput = "auto" | "mouse" | "trackpad";

export interface CamPrefs {
  scheme: CamScheme;
  input: CamInput;
  pan: number;
  rotate: number;
  zoom: number;
  edgePan: boolean;
}
const PREFS_KEY = "lr.camera";
export const DEFAULT_PREFS: CamPrefs = { scheme: "glade", input: "auto", pan: 1, rotate: 1, zoom: 1, edgePan: true };
export function loadCamPrefs(): CamPrefs {
  try {
    return { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<CamPrefs>) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}
export function saveCamPrefs(p: CamPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* private mode */
  }
}

export class FreeCam {
  private drag: { x: number; y: number; moved: number; button: number; t: number } | null = null;
  private keys = new Set<string>();
  /** Pan velocity in screen px/s, for momentum after a drag. */
  private vel = { x: 0, y: 0 };
  /** When set, the camera follows this point (e.g. a lemming) until the player pans. */
  follow: (() => Vector3 | null) | null = null;
  /** The player has moved the focus: from then on it rides the terrain height. */
  private panned = false;
  /** Seen a pinch or a sideways scroll: this is a trackpad. */
  trackpadSeen = false;
  prefs: CamPrefs = loadCamPrefs();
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
    addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.key.toLowerCase());
    });
    addEventListener("keyup", (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase()));
    addEventListener("blur", () => this.keys.clear());
    addEventListener("pointermove", (e) => {
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.pointer.inside = true;
    });
    document.addEventListener("pointerleave", () => (this.pointer.inside = false));
  }

  get scheme(): CamScheme {
    return this.prefs.scheme;
  }
  /** Scrolling is a trackpad gesture (rather than a mouse wheel). */
  get trackpad(): boolean {
    return this.prefs.input === "trackpad" || (this.prefs.input === "auto" && this.trackpadSeen);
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
    this.rig.pitchBias = MathUtils.clamp(this.rig.pitchBias + dy * 0.004 * r, this.opts.underAt ? -1.45 : -0.3, 0.75);
  }

  /** Smoothly bring a point to the middle of the view (orbit scheme: click on the ground). */
  centreOn(p: Vector3) {
    this.follow = null;
    this.panned = true;
    this.recentre = p.clone();
  }

  pointerDown(e: PointerEvent) {
    this.drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button, t: performance.now() };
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
    if (d.moved <= 5) return false;
    const s = this.scheme, space = this.keys.has(" ");
    let rotate: boolean, pan: boolean;
    if (s === "orbit") {
      rotate = d.button === 0 && !space;
      pan = (d.button === 0 && space) || d.button === 2 || d.button === 1;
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
    return d && d.moved <= 5 ? { button: d.button } : null;
  }

  get dragging(): boolean {
    return !!this.drag && this.drag.moved > 5;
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

  /** Wheel / trackpad scroll / pinch (pinch arrives as ctrl+wheel). */
  wheel(e: WheelEvent, toward: Vector3 | null) {
    if (e.ctrlKey) {
      this.trackpadSeen = true;
      this.zoomBy(-e.deltaY * 0.008, toward);
      return;
    }
    // A sideways scroll without Shift comes from a trackpad (tilt wheels are rare).
    if (e.deltaX !== 0 && !e.shiftKey && e.deltaMode === 0) this.trackpadSeen = true;
    if (!this.trackpad) {
      this.zoomBy(-e.deltaY * 0.0009 * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1), toward);
      return;
    }
    if (this.scheme === "glade") {
      if (e.altKey) this.orbit(-e.deltaX, -e.deltaY);
      else this.panScreen(-e.deltaX, -e.deltaY);
    } else this.orbit(-e.deltaX, -e.deltaY);
  }

  update(dt: number) {
    // Keyboard pan: about 40% of the view per second.
    let px = 0, py = 0;
    if (this.keys.has("a") || this.keys.has("arrowleft")) px += 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) px -= 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) py += 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) py -= 1;
    // Strategy: the screen's edges pan too.
    if (this.scheme === "strategy" && this.prefs.edgePan && this.pointer.inside && !this.drag && document.hasFocus()) {
      const m = 14;
      if (this.pointer.x >= 0 && this.pointer.x < m) px += 1;
      if (this.pointer.x > innerWidth - m) px -= 1;
      if (this.pointer.y >= 0 && this.pointer.y < m) py += 1;
      if (this.pointer.y > innerHeight - m) py -= 1;
    }
    if (px || py) this.panScreen(px * innerWidth * 0.4 * dt, py * innerHeight * 0.4 * dt);
    if (this.keys.has("q")) this.rig.yaw += 1.6 * dt * this.prefs.rotate;
    if (this.keys.has("e")) this.rig.yaw -= 1.6 * dt * this.prefs.rotate;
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
