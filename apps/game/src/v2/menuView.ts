import { Box3, MathUtils, Vector3, type InstancedMesh, type Material, type Mesh, type Object3D } from "three/webgpu";
import type { CameraRig } from "./gfx/cameraRig";

/** A rectangle on the screen, in px. */
export interface Room {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How the menu's camera looks at the island. */
export interface ViewAngle {
  /**
   * Round the island (radians; 0 looks from the south), best first: the first one that frames
   * the subjects whole on this screen is used.
   */
  yaws: number[];
  /** How far it sways to and fro, each way (radians), the mouse's nudge included. */
  sway: number;
  /** How high it looks down from (radians above level), at any zoom. */
  pitch: number;
}

// The rig's own curves (gfx/cameraRig.ts): how far back it stands, its field of view and its pitch at a zoom.
const distAt = (z: number) => MathUtils.lerp(78, 4.2, Math.pow(z, 0.7));
const fovAt = (z: number) => MathUtils.degToRad(MathUtils.lerp(30, 42, z));
const basePitchAt = (z: number) => MathUtils.lerp(0.62, 0.16, z);
/** Half the view's height at the focus (world units) at a zoom. */
const halfHeightAt = (z: number) => distAt(z) * Math.tan(fovAt(z) / 2);
/** The zooms the menu uses: from as far back as the rig goes to a close look. */
const ZOOM = [0.01, 0.75] as const;
/** The zoom that shows `half` world units above and below the focus. */
function zoomFor(half: number) {
  let lo: number = ZOOM[0], hi: number = ZOOM[1];
  for (let i = 0; i < 24; i++) {
    const z = (lo + hi) / 2;
    if (halfHeightAt(z) > half) lo = z;
    else hi = z;
  }
  return lo;
}
const emptyRoom = (): Room => ({ left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });

/**
 * Points on an object's solid surfaces, in world space (a few hundred at most): its meshes, not
 * its glows and particles, so a home tree is measured by its crown and trunk, not by its smoke.
 */
function surfaceOf(obj: Object3D, most = 400) {
  obj.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  obj.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && !(m as InstancedMesh).isInstancedMesh && m.visible && !(m.material as Material).transparent) meshes.push(m);
  });
  const total = meshes.reduce((n, m) => n + m.geometry.attributes.position!.count, 0);
  const step = Math.max(1, Math.floor(total / most));
  const pts: Vector3[] = [];
  let k = 0;
  for (const m of meshes) {
    const pos = m.geometry.attributes.position!;
    for (let i = 0; i < pos.count; i++, k++) if (k % step === 0) pts.push(new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m.matrixWorld));
  }
  return pts;
}

/** One way of framing: the yaw, the zoom, and how far the aim sits off the subjects' middle. */
interface Shot {
  yaw: number;
  zoom: number;
  across: number;
  up: number;
  /** Whether the subjects fit the room whole (or only as near as the rig can step back). */
  whole: boolean;
}

/**
 * The main menu's camera. It looks at the island's subjects (the lantern-tree home, the portal,
 * the friends round the campfire) and frames them, whole, in the room the menu leaves free: as big
 * as that room allows, in its middle, all through the camera's sway. `fit` measures it with the
 * camera set where it will look, so it holds on any screen. The camera turns round the subjects'
 * middle, so the sway never carries them out of their room.
 */
export class MenuView {
  /** The yaw in use (from `ViewAngle.yaws`), set by `fit`. */
  yaw: number;
  /** How far the aim is moved off the subjects' middle: along the view's right, and up. */
  private across = 0;
  private up = 0;
  private readonly heart = new Vector3();
  private readonly points: Vector3[] = [];
  private readonly aim = new Vector3();
  private readonly seen = new Vector3();

  /** `subjects`: objects (measured by their surfaces) or boxes (by their corners). */
  constructor(private readonly rig: CameraRig, subjects: (Object3D | Box3)[], private readonly angle: ViewAngle) {
    for (const s of subjects) {
      if (s instanceof Box3) for (let i = 0; i < 8; i++) this.points.push(new Vector3(i & 1 ? s.max.x : s.min.x, i & 2 ? s.max.y : s.min.y, i & 4 ? s.max.z : s.min.z));
      else this.points.push(...surfaceOf(s));
    }
    new Box3().setFromPoints(this.points).getCenter(this.heart);
    this.yaw = angle.yaws[0]!;
  }

  /** Where the camera aims at a yaw: off the subjects' middle, so that middle holds its place on the screen. */
  focus(yaw: number) {
    return this.aim.set(this.heart.x + Math.cos(yaw) * this.across, this.heart.y + this.up, this.heart.z - Math.sin(yaw) * this.across);
  }

  /** The pitch bias that gives the rig this view's pitch at its zoom. */
  pitchBias(zoom = this.rig.zoomGoal) {
    return this.angle.pitch - basePitchAt(zoom);
  }

  /** The subjects' extent on the screen now (px), grown into `into` if given. */
  extent(into: Room = emptyRoom()) {
    const cam = this.rig.camera;
    for (const c of this.points) {
      const p = this.seen.copy(c).project(cam);
      const x = (p.x * 0.5 + 0.5) * innerWidth, y = (0.5 - p.y * 0.5) * innerHeight;
      into.left = Math.min(into.left, x);
      into.right = Math.max(into.right, x);
      into.top = Math.min(into.top, y);
      into.bottom = Math.max(into.bottom, y);
    }
    return into;
  }

  /**
   * Frame the subjects in the roomiest of `rooms` (px), from the first yaw that shows them whole
   * (or failing that, the one that shows them biggest).
   */
  fit(...rooms: Room[]) {
    let best: Shot | null = null;
    for (const yaw of this.angle.yaws) {
      for (const room of rooms) {
        if (room.right - room.left < 40 || room.bottom - room.top < 40) continue;
        const shot = this.shoot(room, yaw);
        if (!best || (shot.whole && !best.whole) || (shot.whole === best.whole && shot.zoom > best.zoom)) best = shot;
      }
      if (best?.whole) break;
    }
    best ??= { yaw: this.angle.yaws[0]!, zoom: 0.2, across: 0, up: 0, whole: false };
    ({ yaw: this.yaw, across: this.across, up: this.up } = best);
    this.place(this.yaw, best.zoom);
  }

  /** Set the rig to look from a yaw at a zoom, at once (no easing). */
  private place(yaw: number, zoom: number) {
    const r = this.rig;
    r.yaw = yaw;
    r.zoom = r.zoomGoal = zoom;
    r.pitchBias = this.pitchBias(zoom);
    r.goal.copy(this.focus(yaw));
    r.target.copy(r.goal);
    r.update(10);
    r.camera.updateMatrixWorld();
  }

  /** Frame the subjects in one room from one yaw: zoom them as big as it allows, then into its middle. */
  private shoot(room: Room, yaw: number): Shot {
    const { sway } = this.angle;
    let zoom = 0.3, k = 1;
    this.across = this.up = 0;
    for (let i = 0; i < 14; i++) {
      const box = emptyRoom();
      for (const y of [yaw - sway, yaw, yaw + sway]) {
        this.place(y, zoom);
        this.extent(box);
      }
      // px per world unit at the focus, and how much bigger the subjects could be.
      const ppu = innerHeight / 2 / halfHeightAt(zoom);
      k = Math.min((room.right - room.left) / (box.right - box.left), (room.bottom - room.top) / (box.bottom - box.top));
      this.across -= ((room.left + room.right) / 2 - (box.left + box.right) / 2) / ppu;
      this.up += ((room.top + room.bottom) / 2 - (box.top + box.bottom) / 2) / ppu / Math.cos(this.angle.pitch);
      zoom = MathUtils.clamp(zoomFor(halfHeightAt(zoom) / k), ZOOM[0], ZOOM[1]);
    }
    return { yaw, zoom, across: this.across, up: this.up, whole: k > 0.97 };
  }
}
