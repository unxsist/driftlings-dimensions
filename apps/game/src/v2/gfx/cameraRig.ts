import { MathUtils, PerspectiveCamera, Raycaster, Vector3, type Object3D } from "three/webgpu";

/**
 * One zoom scalar (0 = overview, 1 = down among the driftlings) drives distance, pitch,
 * FOV and how strong the miniature effect is. Drag orbits; the target eases to a focus.
 */
export class CameraRig {
  readonly camera = new PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 2000);
  target = new Vector3();
  goal = new Vector3();
  yaw = 1.15;
  pitchBias = 0;
  /** Where pitchBias eases to (null: it stays where it's set). */
  pitchBiasGoal: number | null = null;
  zoom = 0.2;
  zoomGoal = 0.2;
  private overview = new Vector3();
  /** Terrain to keep the camera out of (pulled in along the view ray when occluded). */
  occluders: Object3D[] = [];
  /** Old behaviour: slide the camera in front of terrain. Off — the cutaway keeps the view clear. */
  pushOnOcclude = false;
  private ray = new Raycaster();
  private pull = 1;
  private shakeAmt = 0;
  /**
   * A scripted camera (cinema/cinema.ts, only under `?cinema`): called first thing in every
   * update, it may set the focus, yaw and zoom, and `shot`. Null in play.
   */
  director: ((rig: CameraRig, dt: number) => void) | null = null;
  /**
   * The director's framing, in place of what the zoom gives: distance, pitch (radians, the
   * pitch bias left out), field of view (degrees), and how far above the focus to look.
   */
  shot: { dist: number; pitch: number; fov: number; lift: number } | null = null;

  shake(a: number) {
    this.shakeAmt = Math.max(this.shakeAmt, a);
  }

  setOverview(p: Vector3) {
    this.overview.copy(p);
    this.goal.copy(p);
    this.target.copy(p);
  }

  focusOn(p: Vector3 | null) {
    this.goal.copy(p ?? this.overview);
  }

  update(dt: number) {
    this.director?.(this, dt);
    // Direct: the focus and zoom settle in a few frames (~60 ms), no floaty easing.
    const k = 1 - Math.exp(-dt * 28);
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-dt * 22));
    if (this.pitchBiasGoal !== null) {
      this.pitchBias += (this.pitchBiasGoal - this.pitchBias) * (1 - Math.exp(-dt * 3));
      if (Math.abs(this.pitchBiasGoal - this.pitchBias) < 1e-4) (this.pitchBias = this.pitchBiasGoal), (this.pitchBiasGoal = null);
    }
    this.target.lerp(this.goal, k);
    const z = this.zoom;
    const shot = this.shot;
    const c = this.camera;
    if (shot) {
      // A cinema shot sets its own distance, pitch and lens.
      c.fov = shot.fov;
      c.updateProjectionMatrix();
      const t = this.target;
      c.position.set(
        t.x + Math.sin(this.yaw) * Math.cos(shot.pitch) * shot.dist,
        t.y + Math.sin(shot.pitch) * shot.dist,
        t.z + Math.cos(this.yaw) * Math.cos(shot.pitch) * shot.dist,
      );
    } else CameraRig.place(c, this.target, this.yaw, this.pitchBias, z, false);
    // Occlusion: if terrain sits between the focus and the camera, slide the camera in front of it.
    if (this.pushOnOcclude && this.occluders.length && z > 0.35) {
      const dir = c.position.clone().sub(this.target);
      const len = dir.length();
      this.ray.set(this.target, dir.normalize());
      this.ray.far = len;
      const hit = this.ray.intersectObjects(this.occluders, false)[0];
      const want = hit ? Math.max(0.15, (hit.distance - 0.6) / len) : 1;
      this.pull += (want - this.pull) * (want < this.pull ? 0.5 : 1 - Math.exp(-dt * 2));
      c.position.copy(this.target).addScaledVector(dir, len * this.pull);
    } else this.pull = 1;
    if (this.shakeAmt > 0.002) {
      c.position.x += (Math.random() - 0.5) * this.shakeAmt;
      c.position.y += (Math.random() - 0.5) * this.shakeAmt;
      this.shakeAmt *= Math.exp(-dt * 9);
    }
    c.lookAt(this.target.x, this.target.y + (shot ? shot.lift : MathUtils.lerp(0, 0.5, z)), this.target.z);
  }

  /**
   * Where the rig puts a camera looking at `target` from `yaw`, tilted by `pitchBias`, at `zoom`
   * (its lens too). `aim`: turn it to look (update() aims after its occlusion and shake). For
   * working out a view without moving the camera in use (play/openingView.ts).
   */
  static place(c: PerspectiveCamera, target: Vector3, yaw: number, pitchBias: number, zoom: number, aim = true) {
    const dist = MathUtils.lerp(78, 4.2, Math.pow(zoom, 0.7));
    const pitch = MathUtils.lerp(0.62, 0.16, zoom) + pitchBias;
    c.fov = MathUtils.lerp(30, 42, zoom);
    c.updateProjectionMatrix();
    c.position.set(
      target.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      target.y + Math.sin(pitch) * dist,
      target.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    if (aim) c.lookAt(target.x, target.y + MathUtils.lerp(0, 0.5, zoom), target.z);
  }
}
