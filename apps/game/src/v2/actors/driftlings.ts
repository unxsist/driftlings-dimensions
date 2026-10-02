import {
  AnimationMixer, CatmullRomCurve3, Group, Mesh, Raycaster, Vector3, Quaternion, type AnimationAction, type AnimationClip, type Object3D,
} from "three/webgpu";
import { loadModel } from "../gfx/assets";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { feltMaterial } from "./felt";
import { Wardrobe } from "./outfits";

interface Walker {
  root: Group;
  mixer: AnimationMixer;
  actions: Record<string, AnimationAction>;
  current: string;
  s: number;
  speed: number;
  pauseUntil: number;
  nextPause: number;
  pos: Vector3;
  seed: number;
}


/**
 * Gate 1 stand-in for the sim: felt driftlings strolling a ground-snapped loop with a
 * render-only personality layer (pauses, glances, yawns, per-driftling speed).
 */
export class DriftlingParade {
  readonly group = new Group();
  private walkers: Walker[] = [];
  private samples: Vector3[] = [];
  private length = 0;
  speedScale = 1;
  stride = 0.1;
  frozen = false;

  static async load(url: string): Promise<{ scene: Object3D; clips: AnimationClip[] }> {
    const gltf = await loadModel(url);
    gltf.scene.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const conv = mats.map((mm) => (mm.name.startsWith("felt") || mm.name === "thread" ? feltMaterial(mm as never) : mm));
      mesh.material = Array.isArray(mesh.material) ? conv : conv[0]!;
    });
    return { scene: gltf.scene, clips: gltf.animations };
  }

  /** `samples`: how finely the loop is ground-snapped (two raycasts each; fewer for small loops). */
  constructor(model: { scene: Object3D; clips: AnimationClip[] }, path: Vector3[], ground: Object3D[], count: number, groundGuess: (x: number, z: number) => number, samples = 1200) {
    // Ground-snap the loop once.
    const curve = new CatmullRomCurve3(path, true, "centripetal", 0.5);
    const rc = new Raycaster();
    const N = samples;
    for (let i = 0; i < N; i++) {
      const p = curve.getPointAt(i / N);
      // Cast from just above the true ground so overhangs (the arch) don't catch the ray;
      // extra walkables (the bridge deck) are cast from higher up so they always win over the brook.
      rc.set(new Vector3(p.x, groundGuess(p.x, p.z) + 1.2, p.z), new Vector3(0, -1, 0));
      const terrainHit = rc.intersectObjects(ground.slice(0, -1), false)[0];
      rc.set(new Vector3(p.x, groundGuess(p.x, p.z) + 3, p.z), new Vector3(0, -1, 0));
      const deckHit = rc.intersectObjects(ground.slice(-1), true)[0];
      const hit = deckHit && (!terrainHit || deckHit.point.y > terrainHit.point.y) ? deckHit : terrainHit;
      this.samples.push(new Vector3(p.x, hit ? hit.point.y : p.y, p.z));
    }
    for (let i = 0; i < N; i++) this.length += this.samples[i]!.distanceTo(this.samples[(i + 1) % N]!);

    for (let k = 0; k < count; k++) {
      const root = SkeletonUtils.clone(model.scene) as Group;
      const mixer = new AnimationMixer(root);
      const actions: Record<string, AnimationAction> = {};
      for (const c of model.clips) actions[c.name] = mixer.clipAction(c);
      actions.walk!.play();
      const w: Walker = {
        root, mixer, actions, current: "walk",
        s: (k / count) * this.length * 0.55,
        speed: 0.85 + ((k * 7919) % 100) / 100 * 0.3,
        pauseUntil: 0, nextPause: 4 + ((k * 31) % 9), pos: new Vector3(), seed: k,
      };
      w.actions.walk!.time = (k * 0.37) % 1;
      this.walkers.push(w);
      this.group.add(root);
    }
  }

  private play(w: Walker, name: string, fade = 0.35) {
    if (w.current === name || !w.actions[name]) return;
    const next = w.actions[name]!;
    next.reset().play();
    w.actions[w.current]!.crossFadeTo(next, fade, false);
    w.current = name;
  }

  private at(s: number, out: Vector3): Vector3 {
    const N = this.samples.length;
    const f = ((s % this.length) + this.length) % this.length / this.length * N;
    const i = Math.floor(f), t = f - i;
    return out.lerpVectors(this.samples[i % N]!, this.samples[(i + 1) % N]!, t);
  }

  update(t: number, dt: number) {
    const ahead = new Vector3(), q = new Quaternion(), up = new Vector3(0, 1, 0);
    for (const w of this.walkers) {
      const walking = t >= w.pauseUntil && !this.frozen;
      if (walking) {
        if (t > w.nextPause) {
          // Personality: stop to look around, yawn, or wave.
          const r = (w.seed * 13 + Math.floor(t)) % 3;
          this.play(w, r === 0 ? "idle_look" : r === 1 ? "idle_yawn" : "idle");
          w.pauseUntil = t + 2.2 + (w.seed % 3);
          w.nextPause = w.pauseUntil + 6 + ((w.seed * 17 + Math.floor(t)) % 10);
        } else {
          this.play(w, "walk");
          const v = w.speed * this.speedScale;
          w.s += v * dt;
          w.actions.walk!.timeScale = (v / this.stride) * 0.5;
        }
      }
      this.at(w.s, w.pos);
      this.at(w.s + 0.35, ahead);
      w.root.position.copy(w.pos);
      const dir = ahead.sub(w.pos).setY(0);
      if (dir.lengthSq() > 1e-6) {
        q.setFromUnitVectors(new Vector3(0, 0, 1), dir.normalize());
        w.root.quaternion.slerp(q, 1 - Math.exp(-dt * 8));
      }
      w.mixer.update(dt);
      void up;
    }
  }

  /** Dress the strollers in a world's outfit (actors/outfits.ts; no lamps' lights). */
  async wear(world: string) {
    const w = await Wardrobe.load();
    if (w) for (const k of this.walkers) w.dress(k.root, world, false);
  }

  /** The ground-snapped loop, for mowing a footpath through the grass. */
  get pathSamples(): Vector3[] {
    return this.samples;
  }

  /** World yaw the driftling faces (radians, 0 = +Z). */
  yawOf(i: number): number {
    const w = this.walkers[i]!;
    const d = new Vector3(0, 0, 1).applyQuaternion(w.root.quaternion);
    return Math.atan2(d.x, d.z);
  }

  positions(): Vector3[] {
    return this.walkers.map((w) => w.pos);
  }
}
