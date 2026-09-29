import { MathUtils, PerspectiveCamera, Vector3 } from "three";

const TAU = Math.PI * 2;
export const snapAzimuth = (snap: number) => Math.PI / 4 + snap * (Math.PI / 2);

function angleDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/**
 * Hybrid diorama camera: isometric-feeling views with eased 90° snaps (Q/E),
 * free orbit while the right mouse is held (gliding back to the nearest snap on
 * release), scroll zoom, and pan. The snap index feeds perspective-link puzzles.
 */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  target = new Vector3();
  private goalTarget = new Vector3();
  snap = 0;
  azimuth = snapAzimuth(0);
  elevation = 0.62;
  distance = 30;
  private goalDistance = 30;
  private orbitAz = 0;
  private orbitEl = 0;
  orbiting = false;
  free = false;
  bounds = { min: new Vector3(), max: new Vector3() };
  minDist = 6;
  maxDist = 70;
  onSnap: (snap: number) => void = () => {};
  private shake = 0;

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(28, aspect, 0.1, 1200);
  }

  frame(size: [number, number, number]) {
    const [sx, sy, sz] = size;
    this.goalTarget.set(sx / 2, sy * 0.3, sz / 2);
    this.target.copy(this.goalTarget);
    const r = Math.max(sx, sz, sy * 1.3);
    const portrait = Math.max(1, 1 / Math.max(0.3, this.camera.aspect)) ** 0.8;
    this.goalDistance = this.distance = (r * 1.55 + 6) * portrait;
    this.maxDist = this.goalDistance * 2.2;
    this.minDist = 5;
    this.bounds.min.set(-2, -2, -2);
    this.bounds.max.set(sx + 2, sy + 2, sz + 2);
  }

  rotate(dir: 1 | -1) {
    this.snap = (((this.snap + dir) % 4) + 4) % 4;
    this.onSnap(this.snap);
  }

  setSnap(s: number) {
    this.snap = ((s % 4) + 4) % 4;
    this.onSnap(this.snap);
  }

  orbitBy(dx: number, dy: number) {
    this.orbitAz -= dx * 0.008;
    this.orbitEl = MathUtils.clamp(this.orbitEl + dy * 0.006, -0.5, 0.75);
  }

  endOrbit() {
    this.orbiting = false;
    if (this.free) return;
    // Releasing far enough from the current snap commits to the nearest one.
    const current = this.azimuth + this.orbitAz;
    let best = this.snap, bestD = Infinity;
    for (let s = 0; s < 4; s++) {
      const d = Math.abs(angleDiff(current, snapAzimuth(s)));
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best !== this.snap) {
      this.azimuth = current;
      this.orbitAz = 0;
      this.setSnap(best);
    }
  }

  zoom(delta: number) {
    this.goalDistance = MathUtils.clamp(this.goalDistance * Math.exp(delta * 0.0012), this.minDist, this.maxDist);
  }

  pan(dx: number, dy: number) {
    const az = this.azimuth + this.orbitAz;
    const scale = this.distance * 0.0016;
    const right = new Vector3(Math.cos(az), 0, -Math.sin(az));
    const fwd = new Vector3(-Math.sin(az), 0, -Math.cos(az));
    this.goalTarget.addScaledVector(right, -dx * scale).addScaledVector(fwd, dy * scale);
    this.goalTarget.clamp(this.bounds.min, this.bounds.max);
  }

  focusOn(p: Vector3) {
    this.goalTarget.copy(p);
  }

  /** Cinematic entrance: start far away and slightly rotated, then ease into the diorama. */
  flyIn() {
    this.distance = this.goalDistance * 2.4;
    this.azimuth -= 0.9;
    this.orbitEl = 0.35;
  }

  kick(amount: number) {
    this.shake = Math.max(this.shake, amount);
  }

  /** 0..1: how precisely the view lines up with a snap angle (drives illusion shimmer). */
  alignment(snap: number): number {
    const d = Math.abs(angleDiff(this.azimuth + this.orbitAz, snapAzimuth(snap)));
    return MathUtils.clamp(1 - d / (Math.PI / 4), 0, 1) ** 2;
  }

  get settled(): boolean {
    return Math.abs(angleDiff(this.azimuth, snapAzimuth(this.snap))) < 0.02 && Math.abs(this.orbitAz) < 0.02;
  }

  update(dt: number) {
    const k = 1 - Math.exp(-dt * 7);
    if (!this.free) this.azimuth += angleDiff(snapAzimuth(this.snap), this.azimuth) * k;
    if (!this.orbiting && !this.free) {
      this.orbitAz *= 1 - k;
      this.orbitEl *= 1 - k;
    }
    this.distance += (this.goalDistance - this.distance) * k;
    this.target.lerp(this.goalTarget, k);
    const az = this.azimuth + this.orbitAz;
    const el = MathUtils.clamp(this.elevation + this.orbitEl, 0.08, 1.45);
    const c = this.camera;
    c.position.set(
      this.target.x + Math.sin(az) * Math.cos(el) * this.distance,
      this.target.y + Math.sin(el) * this.distance,
      this.target.z + Math.cos(az) * Math.cos(el) * this.distance,
    );
    if (this.shake > 0.001) {
      c.position.x += (Math.random() - 0.5) * this.shake;
      c.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 10);
    }
    c.lookAt(this.target);
  }
}
