import { MathUtils, Vector3 } from "three/webgpu";
import type { CameraRig } from "./cameraRig";

/**
 * Free camera controls over the rig:
 * - left-drag (or middle-drag): pan — the ground under the cursor follows the pointer
 * - right-drag: orbit (yaw) and tilt
 * - wheel / pinch: zoom, drifting toward what's under the cursor
 * - WASD / arrows: pan; Q / E: rotate
 * The focus point rides the terrain so panning over banks keeps a sensible view.
 */
export class FreeCam {
  private drag: { x: number; y: number; moved: number; button: number } | null = null;
  private keys = new Set<string>();
  /** When set, the camera follows this point (e.g. a lemming) until the player pans. */
  follow: (() => Vector3 | null) | null = null;
  /** The player has moved the focus: from then on it rides the terrain height. */
  private panned = false;

  constructor(
    private rig: CameraRig,
    private opts: { heightAt(x: number, z: number): number; bounds: { x0: number; x1: number; z0: number; z1: number } },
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

  /** Move the focus by a screen-space delta (pixels), keeping it on the island. */
  panScreen(dx: number, dy: number) {
    const k = this.perPixel();
    const yaw = this.rig.yaw;
    // Camera right and "into the screen" along the ground.
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    // Looking down steeply, vertical drags cover more ground than horizontal ones.
    const pitchK = 1 / Math.max(0.35, Math.sin(this.pitch()));
    this.moveGoal(-dx * k * rx + dy * k * pitchK * fx, -dx * k * rz + dy * k * pitchK * fz);
  }

  private pitch() {
    const c = this.rig.camera.position, t = this.rig.target;
    return Math.atan2(c.y - t.y, Math.hypot(c.x - t.x, c.z - t.z));
  }

  private moveGoal(dx: number, dz: number) {
    this.follow = null;
    this.panned = true;
    const g = this.rig.goal, b = this.opts.bounds;
    g.x = MathUtils.clamp(g.x + dx, b.x0, b.x1);
    g.z = MathUtils.clamp(g.z + dz, b.z0, b.z1);
  }

  pointerDown(e: PointerEvent) {
    this.drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button };
  }

  /** Returns true while this pointer gesture is a camera drag (not a click). */
  pointerMove(e: PointerEvent): boolean {
    const d = this.drag;
    if (!d) return false;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.moved += Math.abs(dx) + Math.abs(dy);
    d.x = e.clientX;
    d.y = e.clientY;
    if (d.moved <= 6) return false;
    if (d.button === 2) {
      this.rig.yaw -= dx * 0.005;
      this.rig.pitchBias = MathUtils.clamp(this.rig.pitchBias + dy * 0.003, -0.3, 0.75);
    } else this.panScreen(dx, dy);
    return true;
  }

  /** Ends the gesture; returns it if it was a click (little movement), else null. */
  pointerUp(): { button: number } | null {
    const d = this.drag;
    this.drag = null;
    return d && d.moved <= 6 ? { button: d.button } : null;
  }

  get dragging(): boolean {
    return !!this.drag && this.drag.moved > 6;
  }

  /** Zoom by wheel delta, drifting the focus toward `toward` (ground under the cursor) when zooming in. */
  wheel(deltaY: number, toward: Vector3 | null) {
    const before = this.rig.zoomGoal;
    this.rig.zoomGoal = MathUtils.clamp(before - deltaY * 0.0008, 0, 1);
    const dz = this.rig.zoomGoal - before;
    if (dz > 0 && toward) {
      const g = this.rig.goal;
      const k = Math.min(0.35, dz * 2.2);
      this.moveGoal((toward.x - g.x) * k, (toward.z - g.z) * k);
    }
  }

  update(dt: number) {
    // Keyboard pan: roughly a third of the view width per second.
    let px = 0, py = 0;
    if (this.keys.has("a") || this.keys.has("arrowleft")) px += 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) px -= 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) py += 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) py -= 1;
    if (px || py) this.panScreen(px * innerWidth * 0.35 * dt, py * innerHeight * 0.35 * dt);
    if (this.keys.has("q")) this.rig.yaw += 1.4 * dt;
    if (this.keys.has("e")) this.rig.yaw -= 1.4 * dt;
    const f = this.follow?.();
    if (f) this.rig.goal.copy(f);
    else if (this.follow) this.follow = null;
    // Ride the terrain: ease the focus height toward the ground under it.
    const g = this.rig.goal;
    const h = this.opts.heightAt(g.x, g.z) + 0.4;
    if (!f && this.panned) g.y += (h - g.y) * Math.min(1, dt * 3);
  }
}

