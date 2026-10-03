import { AnimationMixer, Group, Vector3, type AnimationAction, type AnimationClip, type Object3D } from "three/webgpu";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";

interface Friend {
  root: Group;
  mixer: AnimationMixer;
  actions: Record<string, AnimationAction>;
  current: string;
  /** When this one next does something other than idling. */
  next: number;
  until: number;
  seed: number;
}

/** What friends do round a fire now and then, and for how long (seconds). */
const MOODS: [string, number][] = [["idle_look", 3.2], ["wave", 2.4], ["idle_yawn", 3], ["cheer", 2.2], ["shrug", 1.8]];

/**
 * Driftlings gathered round a campfire (the title island): a little circle facing the flames, each
 * idling at its own pace and now and then looking round, waving, yawning or cheering. `open` is the
 * side left free (toward the camera, in radians round the fire), so nobody hides the fire.
 */
export class CampfireFriends {
  readonly group = new Group();
  private friends: Friend[] = [];

  constructor(model: { scene: Object3D; clips: AnimationClip[] }, fire: Vector3, ground: (x: number, z: number) => number, o: { count?: number; radius?: number; open?: number } = {}) {
    const count = o.count ?? 4, r = o.radius ?? 1.5, open = o.open ?? 0;
    for (let k = 0; k < count; k++) {
      // Spread over the far three-quarters of the circle, leaving the camera's side open.
      const a = open + Math.PI * 0.42 + (k / Math.max(1, count - 1)) * Math.PI * 1.16;
      const x = fire.x + Math.sin(a) * r, z = fire.z + Math.cos(a) * r;
      const root = SkeletonUtils.clone(model.scene) as Group;
      root.position.set(x, ground(x, z), z);
      root.lookAt(fire.x, root.position.y, fire.z);
      const mixer = new AnimationMixer(root);
      const actions: Record<string, AnimationAction> = {};
      for (const c of model.clips) actions[c.name] = mixer.clipAction(c);
      actions.idle?.play();
      if (actions.idle) actions.idle.time = k * 0.83;
      this.friends.push({ root, mixer, actions, current: "idle", next: 2 + k * 2.7, until: 0, seed: k });
      this.group.add(root);
    }
  }

  private play(f: Friend, name: string, fade = 0.4) {
    const next = f.actions[name];
    if (f.current === name || !next) return;
    next.reset().play();
    f.actions[f.current]?.crossFadeTo(next, fade, false);
    f.current = name;
  }

  /** `still`: reduced motion — they stand quietly, no waving or cheering. */
  update(t: number, dt: number, still = false) {
    for (const f of this.friends) {
      if (!still && f.current === "idle" && t > f.next) {
        const [mood, len] = MOODS[(f.seed * 3 + Math.floor(t / 5)) % MOODS.length]!;
        this.play(f, mood);
        f.until = t + len;
      } else if (f.current !== "idle" && t > f.until) {
        this.play(f, "idle");
        f.next = t + 5 + ((f.seed * 7 + Math.floor(t)) % 8);
      }
      if (!still) f.mixer.update(dt);
    }
  }
}
