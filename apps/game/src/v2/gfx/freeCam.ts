import { MathUtils, Vector3 } from "three/webgpu";
import type { CameraRig } from "./cameraRig";

/**
 * Maps-style camera, same model on trackpad and mouse:
 *
 *   trackpad: two-finger scroll = pan · pinch = zoom · ⌥ + two-finger = orbit/tilt
 *   mouse:    left-drag = pan · wheel = zoom toward the cursor · right-drag = orbit/tilt
 *   keys:     WASD / arrows = pan · Q / E = rotate
 *
 * Input moves the camera directly (the rig settles in a few frames); a flick when you let go
 * of a drag carries on as gentle momentum. The focus rides the terrain once you've moved it.
 */
export class FreeCam {
  private drag: { x: number; y: number; moved: number; button: number; t: number } | null = null;
  private keys = new Set<string>();
  /** Pan velocity in screen px/s, for momentum after a drag. */
  private vel = { x: 0, y: 0 };
  /** Last wheel classification, held briefly so a trackpad's momentum tail stays a pan. */
  private wheelKind: { trackpad: boolean; until: number } = { trackpad: false, until: 0 };
  /** When set, the camera follows this point (e.g. a lemming) until the player pans. */
  follow: (() => Vector3 | null) | null = null;
  /** The player has moved the focus: from then on it rides the terrain height. */
  private panned = false;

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
    const k = this.perPixel();
    const yaw = this.rig.yaw;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    // Looking down steeply, vertical drags cover more ground than horizontal ones.
    const pitchK = 1 / Math.max(0.35, Math.abs(Math.sin(this.pitch())));
    this.moveGoal(-dx * k * rx + dy * k * pitchK * fx, -dx * k * rz + dy * k * pitchK * fz);
  }

  private moveGoal(dx: number, dz: number) {
    this.follow = null;
    this.panned = true;
    const g = this.rig.goal, b = this.opts.bounds;
    g.x = MathUtils.clamp(g.x + dx, b.x0, b.x1);
    g.z = MathUtils.clamp(g.z + dz, b.z0, b.z1);
    // Direct: the view follows the goal immediately (no trailing).
    this.rig.target.x = g.x;
    this.rig.target.z = g.z;
  }

  private orbit(dx: number, dy: number) {
    this.rig.yaw -= dx * 0.006;
    this.rig.pitchBias = MathUtils.clamp(this.rig.pitchBias + dy * 0.004, this.opts.underAt ? -1.45 : -0.3, 0.75);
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
    if (d.button === 2 || e.altKey) this.orbit(dx, dy);
    else {
      this.panScreen(dx, dy);
      // Smoothed release velocity for the momentum flick.
      this.vel.x = this.vel.x * 0.6 + (dx / dtm) * 0.4;
      this.vel.y = this.vel.y * 0.6 + (dy / dtm) * 0.4;
    }
    return true;
  }

  /** Ends the gesture; returns it if it was a click (little movement), else null. */
  pointerUp(): { button: number } | null {
    const d = this.drag;
    this.drag = null;
    // A drag that stopped before release shouldn't coast.
    if (d && performance.now() - d.t > 80) this.vel.x = this.vel.y = 0;
    return d && d.moved <= 5 ? { button: d.button } : null;
  }

  get dragging(): boolean {
    return !!this.drag && this.drag.moved > 5;
  }

  private zoomBy(amount: number, toward: Vector3 | null) {
    const before = this.rig.zoomGoal;
    this.rig.zoomGoal = MathUtils.clamp(before + amount, 0, 1);
    const dz = this.rig.zoomGoal - before;
    if (dz > 0 && toward) {
      const g = this.rig.goal;
      const k = Math.min(0.35, dz * 2.2);
      this.moveGoal((toward.x - g.x) * k, (toward.z - g.z) * k);
    }
  }

  /**
   * Wheel / trackpad. Pinch arrives as ctrl+wheel; a trackpad's two-finger scroll has small,
   * fractional or sideways deltas; a mouse wheel has big whole notches and no sideways part.
   */
  wheel(e: WheelEvent, toward: Vector3 | null) {
    if (e.ctrlKey) {
      this.zoomBy(-e.deltaY * 0.008, toward);
      return;
    }
    const now = performance.now();
    const looksTrackpad = e.deltaMode === 0 && (e.deltaX !== 0 || !Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 30);
    if (now > this.wheelKind.until) this.wheelKind.trackpad = looksTrackpad;
    else if (looksTrackpad) this.wheelKind.trackpad = true;
    this.wheelKind.until = now + 250;
    if (this.wheelKind.trackpad) {
      if (e.altKey) this.orbit(-e.deltaX, -e.deltaY);
      else this.panScreen(-e.deltaX, -e.deltaY);
    } else this.zoomBy(-e.deltaY * 0.0009 * (e.deltaMode === 1 ? 33 : 1), toward);
  }

  update(dt: number) {
    // Keyboard pan: about 40% of the view per second.
    let px = 0, py = 0;
    if (this.keys.has("a") || this.keys.has("arrowleft")) px += 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) px -= 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) py += 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) py -= 1;
    if (px || py) this.panScreen(px * innerWidth * 0.4 * dt, py * innerHeight * 0.4 * dt);
    if (this.keys.has("q")) this.rig.yaw += 1.6 * dt;
    if (this.keys.has("e")) this.rig.yaw -= 1.6 * dt;
    // Momentum after a flick.
    if (!this.drag && (Math.abs(this.vel.x) > 4 || Math.abs(this.vel.y) > 4)) {
      this.panScreen(this.vel.x * dt, this.vel.y * dt);
      const decay = Math.exp(-dt * 5);
      this.vel.x *= decay;
      this.vel.y *= decay;
    }
    const f = this.follow?.();
    if (f) this.rig.goal.copy(f);
    else if (this.follow) this.follow = null;
    // Ride the terrain: ease the focus height toward the ground under it.
    const g = this.rig.goal;
    // Looking up from below an island you can walk under: ride its underside instead.
    const below = this.opts.underAt && this.pitch() < -0.05;
    const h = below ? this.opts.underAt!(g.x, g.z) - 0.4 : this.opts.heightAt(g.x, g.z) + 0.4;
    if (!f && this.panned) g.y += (h - g.y) * Math.min(1, dt * 8);
  }
}
