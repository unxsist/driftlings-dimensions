import {
  AnimationMixer, Group, LoopOnce, Mesh, MeshBasicNodeMaterial, Quaternion, RingGeometry, Vector3, type AnimationAction, type AnimationClip, type Object3D,
} from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { FLAG_FLOATER, LState, SIGNPOST, type Sim2 } from "@lr/sim2";
import { LemmingParade } from "./lemmings";

interface Actor {
  root: Group;
  mixer: AnimationMixer;
  actions: Record<string, AnimationAction>;
  clip: string;
  shovel: Object3D;
  mallet: Object3D;
  umbrella: Object3D;
  yaw: number;
  pos: Vector3;
  shown: boolean;
  scale: number;
  landUntil: number;
}

const Q = 1024;
/**
 * Half the distance each model's feet cover per walk cycle. Tying the clip rate to this keeps
 * the feet planted instead of sliding (the "clumsy" look at Gate 1).
 */
export const STRIDE_BY_MODEL: Record<string, number> = { lemming: 0.1, lemming_v1: 0.21, lemming_v2: 0.14, lemming_v3: 0.2, lemming_v4: 0.21 };

/**
 * Draws the simulation's lemmings as felt plush characters: positions interpolated between
 * sim ticks, yaw eased toward the sim heading, and an animation per sim state.
 */
export class SimLemmings {
  readonly group = new Group();
  private actors: Actor[] = [];
  private model!: { scene: Object3D; clips: AnimationClip[] };
  private tools!: { shovel: Object3D; mallet: Object3D; umbrella: Object3D };
  private prevX = new Int32Array(0);
  private prevY = new Int32Array(0);
  private prevZ = new Int32Array(0);
  readonly ring: Mesh;
  hovered = -1;
  private stride = 0.1;

  static async create(modelUrl: string): Promise<SimLemmings> {
    const s = new SimLemmings();
    s.model = await LemmingParade.load(modelUrl);
    s.stride = STRIDE_BY_MODEL[modelUrl.split("/").pop()!.replace(".glb", "")] ?? 0.1;
    const loader = new GLTFLoader();
    const tools = await loader.loadAsync("/assets/tools.glb");
    const umb = await loader.loadAsync("/assets/umbrella.glb");
    for (const g of [tools.scene, umb.scene]) g.traverse((o) => ((o as Mesh).isMesh ? ((o as Mesh).castShadow = true) : null));
    s.tools = { shovel: tools.scene.getObjectByName("shovel")!, mallet: tools.scene.getObjectByName("mallet")!, umbrella: umb.scene.getObjectByName("umbrella")! };
    return s;
  }

  private constructor() {
    const mat = new MeshBasicNodeMaterial({ color: "#fff4c8", transparent: true, opacity: 0.85, depthWrite: false });
    this.ring = new Mesh(new RingGeometry(0.34, 0.44, 40), mat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.ring.renderOrder = 6;
    this.group.add(this.ring);
  }

  private actor(i: number): Actor {
    while (this.actors.length <= i) {
      const root = SkeletonUtils.clone(this.model.scene) as Group;
      const mixer = new AnimationMixer(root);
      const actions: Record<string, AnimationAction> = {};
      for (const c of this.model.clips) actions[c.name] = mixer.clipAction(c);
      for (const n of ["land", "cheer", "poof", "shrug"]) {
        actions[n]?.setLoop(LoopOnce, 1);
        if (actions[n]) actions[n]!.clampWhenFinished = true;
      }
      const prop = root.getObjectByName("prop") ?? root;
      const shovel = this.tools.shovel.clone(), mallet = this.tools.mallet.clone(), umbrella = this.tools.umbrella.clone();
      for (const t of [shovel, mallet, umbrella]) {
        t.visible = false;
        prop.add(t);
      }
      root.visible = false;
      this.group.add(root);
      actions.walk!.play();
      this.actors.push({ root, mixer, actions, clip: "walk", shovel, mallet, umbrella, yaw: 0, pos: new Vector3(), shown: false, scale: 1, landUntil: 0 });
    }
    return this.actors[i]!;
  }

  private play(a: Actor, name: string, fade = 0.25) {
    if (a.clip === name || !a.actions[name]) return;
    const next = a.actions[name]!;
    next.reset().play();
    a.actions[a.clip]!.crossFadeTo(next, fade, false);
    a.clip = name;
  }

  /** Hide everyone (restart / rewind); update() shows whoever the sim has spawned. */
  reset() {
    for (const a of this.actors) {
      a.root.visible = a.shown = false;
      a.scale = 1;
      a.landUntil = 0;
    }
    this.prevX = new Int32Array(0);
    this.prevY = new Int32Array(0);
    this.prevZ = new Int32Array(0);
  }

  /** Call right before each sim.step() so rendering can interpolate from the previous tick. */
  beforeStep(sim: Sim2) {
    const n = sim.lem.n;
    if (this.prevX.length !== n) {
      this.prevX = new Int32Array(n);
      this.prevY = new Int32Array(n);
      this.prevZ = new Int32Array(n);
    }
    this.prevX.set(sim.lem.x);
    this.prevY.set(sim.lem.y);
    this.prevZ.set(sim.lem.z);
  }

  onLand(i: number, height: number, now: number) {
    const a = this.actor(i);
    if (height > 600) {
      this.play(a, "land", 0.08);
      a.landUntil = now + 0.45;
    }
  }

  /** World position (feet) of lemming i, or null when not visible. */
  positionOf(i: number): Vector3 | null {
    const a = this.actors[i];
    return a && a.shown ? a.pos : null;
  }

  positions(): Vector3[] {
    return this.actors.filter((a) => a.shown).map((a) => a.pos);
  }

  update(sim: Sim2, alpha: number, now: number, dt: number, speedMul: number) {
    const L = sim.lem;
    const q = new Quaternion();
    for (let i = 0; i < sim.stats.spawned; i++) {
      const a = this.actor(i);
      const s = L.state[i]! as LState;
      if (s === LState.DEAD || s === LState.SAVED) {
        a.root.visible = a.shown = false;
        continue;
      }
      const px = i < this.prevX.length ? this.prevX[i]! : L.x[i]!;
      const py = i < this.prevY.length ? this.prevY[i]! : L.y[i]!;
      const pz = i < this.prevZ.length ? this.prevZ[i]! : L.z[i]!;
      a.pos.set((px + (L.x[i]! - px) * alpha) / Q, (py + (L.y[i]! - py) * alpha) / Q, (pz + (L.z[i]! - pz) * alpha) / Q);
      a.root.position.copy(a.pos);
      if (!a.shown) a.yaw = (L.heading[i]! / 4096) * Math.PI * 2;
      a.shown = a.root.visible = true;
      // Ease the yaw toward the sim heading along the short way round.
      const target = (L.heading[i]! / 4096) * Math.PI * 2;
      let d = target - a.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      a.yaw += d * (1 - Math.exp(-dt * 10));
      q.setFromAxisAngle(new Vector3(0, 1, 0), a.yaw);
      a.root.quaternion.copy(q);

      const floater = (L.flags[i]! & FLAG_FLOATER) !== 0;
      let clip = "walk";
      switch (s) {
        case LState.FALL: clip = floater && L.fallStart[i]! - L.y[i]! > 600 ? "float" : "fall"; break;
        case LState.CLIMB: clip = "climb"; break;
        case LState.BLOCK: clip = L.count[i] === SIGNPOST ? "wave" : "block"; break;
        case LState.BUILD: clip = "build"; break;
        case LState.BASH: clip = "bash"; break;
        case LState.DIG: clip = "dig"; break;
        case LState.SHRUG: clip = "shrug"; break;
        case LState.EXITING: clip = "cheer"; break;
      }
      if (clip === "walk" && now < a.landUntil) clip = "land";
      if (clip === "wave" && a.clip === "wave" && !a.actions.wave!.isRunning()) a.actions.wave!.reset().play();
      this.play(a, clip, clip === "fall" ? 0.12 : 0.25);
      a.actions.walk!.timeScale = ((L.speed[i]! * 60) / Q / this.stride) * 0.5 * speedMul;
      for (const k of ["build", "dig", "bash", "climb", "block", "fall", "float"]) if (a.actions[k]) a.actions[k]!.timeScale = speedMul;

      a.shovel.visible = s === LState.DIG;
      a.mallet.visible = s === LState.BASH;
      a.umbrella.visible = clip === "float";
      // Home: shrink into the door.
      const target2 = s === LState.EXITING ? Math.max(0, L.timer[i]! / 30) : 1;
      a.scale += (target2 - a.scale) * Math.min(1, dt * 12);
      a.root.scale.setScalar(Math.max(0.001, a.scale));
      a.mixer.update(dt);
    }
    const hp = this.hovered >= 0 ? this.positionOf(this.hovered) : null;
    this.ring.visible = !!hp;
    if (hp) {
      this.ring.position.set(hp.x, hp.y + 0.04, hp.z);
      this.ring.scale.setScalar(1 + Math.sin(now * 6) * 0.08);
    }
  }
}
