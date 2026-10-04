import {
  AnimationMixer, Box3, BoxGeometry, CylinderGeometry, Group, LoopOnce, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Quaternion, RingGeometry, SphereGeometry, TorusGeometry, Vector3,
  type AnimationAction, type AnimationClip, type Camera, type Object3D,
} from "three/webgpu";
import { loadModel } from "../gfx/assets";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { ACTOR_BUBBLE as FLAG_BUBBLE, ACTOR_CLIMBER as FLAG_CLIMBER, ACTOR_FLOATER as FLAG_FLOATER, ACTOR_LANTERN as FLAG_LANTERN, ActorState as LState, SIGNPOST, type ActorView } from "./actorView";
import { bubbleMaterial } from "../world/portals";
import { DriftlingParade } from "./driftlings";
import { OutfitCrowd, worldOf } from "./outfits";
import { Gear, type GearSet } from "./gear";
import { settings } from "../ui/settings";
import { Footing, Footings, type Fit } from "./footing";
import { ContactShadows } from "./contactShadows";
import { Ripples } from "./ripples";

interface Actor {
  root: Group;
  mixer: AnimationMixer;
  actions: Record<string, AnimationAction>;
  clip: string;
  shovel: Object3D;
  mallet: Object3D;
  umbrella: Object3D;
  /** Kit that shows a driftling's skills at a glance. */
  kit: { umbrellaBack: Object3D; rope: Object3D; planks: Object3D[]; sign: Object3D; spark: Mesh; lantern: Object3D };
  bubble: Mesh;
  /** Kite, carried prism (actors/gear.ts). */
  gear: GearSet;
  /** This actor's own materials (so it can go ghostly on its own). */
  mats: { transparent: boolean; opacity: number; depthWrite: boolean }[];
  ghosted: boolean;
  /** Where it stood when it reached the exit (the whisk-up starts there). */
  exitFrom: Vector3 | null;
  yaw: number;
  pos: Vector3;
  shown: boolean;
  scale: number;
  landUntil: number;
  /** A short wave when it's given a skill (until this time). */
  pickedUntil: number;
  /** How scared it is right now (eases 0 … 1): the wobble at a cliff edge. */
  fear: number;
  /** When it last landed off a fall (seconds: the squash), and how squashed it is this frame. */
  landAt: number;
  squash: number;
  /** Falling where the ground fell away under it (a digger breaking into the cave below). */
  dropping: boolean;
}

const Q = 1024;
/**
 * Half the distance each model's feet cover per walk cycle. Tying the clip rate to this keeps
 * the feet planted instead of sliding (the "clumsy" look at Gate 1).
 */
export const STRIDE_BY_MODEL: Record<string, number> = { lemming: 0.1, lemming_v1: 0.21, lemming_v2: 0.14, lemming_v3: 0.2, lemming_v4: 0.21, driftling: 0.21 };

const WOBBLE = new Quaternion(), FORWARD = new Vector3(0, 0, 1), SIDE = new Vector3(1, 0, 0), UP = new Vector3(0, 1, 0);
const FIT: Fit = { pitch: 0, duck: 1 };
/** How fast a climber goes (pathsim's CLIMB_SPEED, Q a tick): its steps over flat ground keep pace. */
const CLIMB_SPEED = 9;

/**
 * Draws the simulation's driftlings as felt plush characters: positions interpolated between
 * sim ticks, yaw eased toward the sim heading, and an animation per sim state.
 */
export class SimDriftlings {
  /** Reduced motion: no wobbling. */
  still = false;
  readonly group = new Group();
  private actors: Actor[] = [];
  private model!: { scene: Object3D; clips: AnimationClip[] };
  private tools!: { shovel: Object3D; mallet: Object3D; umbrella: Object3D };
  private prevX = new Int32Array(0);
  private prevY = new Int32Array(0);
  private prevZ = new Int32Array(0);
  readonly ring: Mesh;
  hovered = -1;
  /** The exit whirligig's hub: driftlings that make it are whisked up into it. */
  exitHub: Vector3 | null = null;
  private bubbleMat = bubbleMaterial();
  private stride = 0.1;
  private ropeCoil: Object3D | null = null;
  private handLantern: Object3D | null = null;
  /** The world's outfit on every actor (actors/outfits.ts); lamps light on the first four. */
  private outfits: OutfitCrowd | null = null;
  private gear!: Gear;
  /** Where the camera is (a flown kite turns to face it). */
  eye: Vector3 | null = null;
  /** Where their feet meet the island (the play session gives it the island's probe). */
  readonly footing = new Footings();
  /** A touch bigger when the camera is far out, so they stay easy to spot (set each frame). */
  zoomScale = 1;
  /** The soft shade under each one (actors/contactShadows.ts). */
  readonly shadows = new ContactShadows(160);
  /** Rings on the water round those in it (actors/ripples.ts). */
  readonly ripples = new Ripples(64);

  static async create(modelUrl: string): Promise<SimDriftlings> {
    const s = new SimDriftlings();
    s.model = await DriftlingParade.load(modelUrl);
    s.gear = await Gear.load();
    s.outfits = await OutfitCrowd.create(settings().graphics.preset === "low" ? 0 : 4);
    s.stride = STRIDE_BY_MODEL[modelUrl.split("/").pop()!.replace(".glb", "")] ?? 0.1;
    const tools = await loadModel("/assets/tools.glb");
    const umb = await loadModel("/assets/umbrella.glb");
    for (const g of [tools.scene, umb.scene]) g.traverse((o) => ((o as Mesh).isMesh ? ((o as Mesh).castShadow = true) : null));
    s.tools = { shovel: tools.scene.getObjectByName("shovel")!, mallet: tools.scene.getObjectByName("mallet")!, umbrella: umb.scene.getObjectByName("umbrella")! };
    // The Blender items kit (props_items.py): the ribboned pickaxe, the shovel, the patched
    // umbrella and a rope coil, each sized to the tool it replaces (same grip conventions).
    try {
      const items = await loadModel("/assets/items.glb");
      items.scene.traverse((o) => ((o as Mesh).isMesh ? ((o as Mesh).castShadow = true) : null));
      const fit = (next: Object3D | undefined, old: Object3D): Object3D => {
        if (!next) return old;
        const a = new Box3().setFromObject(old).getSize(new Vector3()), b = new Box3().setFromObject(next).getSize(new Vector3());
        next.scale.multiplyScalar(Math.max(a.x, a.y, a.z) / Math.max(b.x, b.y, b.z, 1e-3));
        next.position.set(0, 0, 0);
        return next;
      };
      s.tools = {
        shovel: fit(items.scene.getObjectByName("shovel"), s.tools.shovel),
        mallet: fit(items.scene.getObjectByName("pickaxe"), s.tools.mallet),
        // (The patched umbrella's crook handle makes it long for its canopy: a touch bigger.)
        umbrella: (() => {
          const u = fit(items.scene.getObjectByName("umbrella"), s.tools.umbrella);
          u.scale.multiplyScalar(1.3);
          return u;
        })(),
      };
      s.ropeCoil = items.scene.getObjectByName("rope_coil") ?? null;
      s.handLantern = items.scene.getObjectByName("hand_lantern") ?? null;
    } catch {
      /* no items kit: keep the old tools */
    }
    return s;
  }

  private constructor() {
    const mat = new MeshBasicNodeMaterial({ color: "#fff4c8", transparent: true, opacity: 0.85, depthWrite: false });
    this.ring = new Mesh(new RingGeometry(0.34, 0.44, 40), mat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.ring.renderOrder = 6;
    this.group.add(this.ring, this.shadows.mesh, this.ripples.mesh);
  }

  /** Make the actors for this many driftlings now (cloning one mid-game stutters). */
  prepare(n: number) {
    if (n > 0) this.actor(n - 1);
  }

  /**
   * Every prepared driftling with everything it can carry, and its bubble, to draw once while
   * loading (see gfx/warmUp.ts): each has its own materials (tints, ghosting), so each one's
   * shaders compile on its first frame.
   */
  specimens(): Object3D[] {
    if (!this.actors.length) this.actor(0);
    return this.actors.flatMap((a) => [a.root, a.bubble]);
  }

  private actor(i: number): Actor {
    while (this.actors.length <= i) {
      const root = SkeletonUtils.clone(this.model.scene) as Group;
      const mats: Actor["mats"] = [];
      root.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        m.material = (m.material as { clone(): Mesh["material"] }).clone();
        mats.push(m.material as unknown as Actor["mats"][number]);
      });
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
      const kit = this.makeKit(umbrella);
      root.add(kit.umbrellaBack, kit.rope, kit.spark, kit.lantern, ...kit.planks);
      prop.add(kit.sign);
      root.visible = false;
      this.outfits?.dress(root, worldOf(this.group));
      const gear = this.gear.dress(root);
      // (Out of the scene until it's shown: see show().)
      const bubble = new Mesh(new SphereGeometry(0.62, 24, 16), this.bubbleMat);
      bubble.visible = false;
      bubble.renderOrder = 6;
      this.group.add(bubble);
      actions.walk!.play();
      this.actors.push({ root, mixer, actions, clip: "walk", shovel, mallet, umbrella, kit, bubble, gear, mats, ghosted: false, exitFrom: null, yaw: 0, pos: new Vector3(), shown: false, scale: 1, landUntil: 0, pickedUntil: 0, fear: 0, landAt: -9, squash: 1, dropping: false });
    }
    return this.actors[i]!;
  }

  /** Back-mounted kit (on the root, behind the chest) and a hand-held signpost. */
  private makeKit(umbrella: Object3D) {
    const felt = (hex: string) => new MeshStandardNodeMaterial({ color: hex, roughness: 0.95 });
    // Floater: the umbrella, furled and strapped across the back.
    const umbrellaBack = umbrella.clone();
    umbrellaBack.scale.set(0.32, 0.62, 0.32);
    umbrellaBack.position.set(0.05, 0.36, -0.2);
    umbrellaBack.rotation.set(0, 0, 0.55);
    // Climber: a coil of rope (with its hook) over the shoulder.
    let rope: Object3D;
    if (this.ropeCoil) {
      rope = this.ropeCoil.clone();
      rope.scale.setScalar(0.55);
      rope.position.set(-0.1, 0.72, -0.12);
      rope.rotation.set(0.25, 0.9, 0.35);
    } else {
      rope = new Mesh(new TorusGeometry(0.11, 0.03, 8, 20), felt("#c9a36b"));
      rope.position.set(-0.08, 0.62, -0.13);
      rope.rotation.set(0.3, 0.9, 0.2);
    }
    // Builder: a stack of planks on the back that shrinks as they're laid.
    const planks = Array.from({ length: 5 }, (_, k) => {
      const m = new Mesh(new BoxGeometry(0.34, 0.035, 0.12), felt(k % 2 ? "#b07c48" : "#9c6a3e"));
      m.position.set(0, 0.44 + k * 0.04, -0.22);
      m.rotation.y = (k % 2 ? 0.08 : -0.06);
      return m;
    });
    // Signpost: a little arrow board on a pole, held up.
    const sign = new Group();
    const pole = new Mesh(new CylinderGeometry(0.012, 0.012, 0.5, 6), felt("#6b4526"));
    pole.position.y = 0.2;
    const board = new Mesh(new BoxGeometry(0.26, 0.1, 0.02), felt("#f3e6cf"));
    board.position.set(0.06, 0.42, 0);
    const tip = new Mesh(new CylinderGeometry(0, 0.07, 0.08, 3), felt("#b58be0"));
    tip.rotation.z = -Math.PI / 2;
    tip.position.set(0.22, 0.42, 0);
    sign.add(pole, board, tip);
    // Bomber: a sparking fuse on the head.
    const spark = new Mesh(new SphereGeometry(0.05, 10, 8), new MeshBasicNodeMaterial({ color: "#ffd27a" }));
    spark.position.set(0, 1.06, 0);
    // Lantern bearer: a glowing paper lantern hung from a crook over the shoulder.
    const lantern = new Group();
    if (this.handLantern) {
      // The kit's hand lantern: a ribbed paper lantern on a crooked stick, over the shoulder.
      const hl = this.handLantern.clone();
      hl.scale.setScalar(1.25);
      hl.position.set(0.16, 0.62, -0.05);
      hl.rotation.set(0, Math.PI / 2, -0.28);
      const glow = new Mesh(new SphereGeometry(0.07, 10, 8), new MeshBasicNodeMaterial({ color: "#ffd48a" }));
      glow.position.set(0.3, 1.3, -0.05);
      glow.visible = false;
      lantern.add(hl, glow);
      for (const o of [umbrellaBack, rope, sign, spark, lantern, ...planks]) o.visible = false;
      return { umbrellaBack, rope, planks, sign, spark, lantern };
    }
    const crook = new Mesh(new CylinderGeometry(0.014, 0.018, 0.9, 6), felt("#6b4526"));
    crook.position.set(0.16, 0.95, -0.05);
    crook.rotation.z = -0.25;
    const glowMat = new MeshBasicNodeMaterial({ color: "#ffd48a" });
    const body = new Mesh(new SphereGeometry(0.1, 14, 10), glowMat);
    body.scale.set(1, 1.25, 1);
    body.position.set(0.3, 1.3, -0.05);
    const cap = new Mesh(new CylinderGeometry(0.05, 0.07, 0.04, 10), felt("#8a5a33"));
    cap.position.set(0.3, 1.43, -0.05);
    lantern.add(crook, body, cap);
    for (const o of [umbrellaBack, rope, sign, spark, lantern, ...planks]) o.visible = false;
    return { umbrellaBack, rope, planks, sign, spark, lantern };
  }

  /**
   * Screen-space markers for the HUD: a countdown over bombers and small badges for the
   * lasting skills (climber, floater), so they're readable at any zoom.
   */
  markers(sim: ActorView, camera: Camera): { id: number; x: number; y: number; fuse: number; badges: ("climber" | "floater")[] }[] {
    const out: { id: number; x: number; y: number; fuse: number; badges: ("climber" | "floater")[] }[] = [];
    const L = sim.lem, v = new Vector3();
    for (let i = 0; i < this.actors.length && i < sim.stats.spawned; i++) {
      const a = this.actors[i]!;
      if (!a.shown || L.state[i] === LState.EXITING) continue;
      const badges: ("climber" | "floater")[] = [];
      if (L.flags[i]! & FLAG_CLIMBER) badges.push("climber");
      if (L.flags[i]! & FLAG_FLOATER) badges.push("floater");
      const fuse = L.fuse[i]! >= 0 ? Math.ceil(L.fuse[i]! / 60) : 0;
      if (!badges.length && !fuse) continue;
      v.copy(a.pos).setY(a.pos.y + 1.25).project(camera);
      if (v.z > 1) continue;
      out.push({ id: i, x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, fuse, badges });
    }
    return out;
  }

  private play(a: Actor, name: string, fade = 0.25) {
    if (a.clip === name || !a.actions[name]) return;
    const next = a.actions[name]!;
    next.reset().play();
    a.actions[a.clip]!.crossFadeTo(next, fade, false);
    a.clip = name;
  }

  /**
   * Show or hide a Driftling. A hidden one is out of the scene altogether: a level makes all its
   * Driftlings at the start (a hundred on the main menu's island, fifty-odd parts each, bones and
   * all), and three works out every object's matrices in the scene each frame, shown or not.
   */
  private show(a: Actor, on: boolean) {
    a.root.visible = a.shown = on;
    if (on && a.root.parent !== this.group) this.group.add(a.root);
    else if (!on && a.root.parent === this.group) this.group.remove(a.root);
  }

  /** Whether feet drawn at `p` are on the ground (a climber on its way to the face, or over its top). */
  private onFoot(p: Vector3): boolean {
    const f = this.footing.probe?.floor(p.x, p.y, p.z, 0.12, 0.12);
    return f !== null && f !== undefined && Math.abs(f - p.y) < 0.08;
  }

  /** Hide everyone (restart / rewind); update() shows whoever the sim has spawned. */
  reset() {
    for (const a of this.actors) {
      this.show(a, false);
      a.bubble.visible = false;
      a.exitFrom = null;
      a.scale = 1;
      a.landUntil = 0;
      a.landAt = -9;
      a.dropping = false;
    }
    this.prevX = new Int32Array(0);
    this.prevY = new Int32Array(0);
    this.prevZ = new Int32Array(0);
    this.footing.reset();
  }

  /** Call right before each sim.step() so rendering can interpolate from the previous tick. */
  beforeStep(sim: ActorView) {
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
      a.landAt = now;
    }
  }

  /** It was just given a skill: a quick happy wave (only while it's walking along). */
  onPicked(i: number, now: number) {
    const a = this.actor(i);
    a.pickedUntil = now + 0.7;
    this.play(a, "wave", 0.1);
    a.actions.wave?.reset().play();
  }

  /** World position (feet) of driftling i, or null when not visible. */
  positionOf(i: number): Vector3 | null {
    const a = this.actors[i];
    return a && a.shown ? a.pos : null;
  }

  /** Where lanterns glow this frame: above each bearer's shoulder. */
  lanternSpots(sim: ActorView): Vector3[] {
    const out: Vector3[] = [];
    for (let i = 0; i < this.actors.length && i < sim.stats.spawned; i++) {
      const a = this.actors[i]!;
      if (a.shown && (sim.lem.flags[i]! & FLAG_LANTERN) !== 0) out.push(a.pos.clone().setY(a.pos.y + 1.2));
    }
    return out;
  }

  positions(): Vector3[] {
    return this.actors.filter((a) => a.shown).map((a) => a.pos);
  }

  update(sim: ActorView, alpha: number, now: number, dt: number, speedMul: number) {
    const L = sim.lem;
    const q = new Quaternion();
    this.outfits?.update(worldOf(this.group), now, this.still);
    this.shadows.begin();
    this.ripples.begin(this.still);
    for (let i = 0; i < sim.stats.spawned; i++) {
      const a = this.actor(i);
      const s = L.state[i]! as LState;
      if (s === LState.DEAD || s === LState.SAVED) {
        this.show(a, false);
        this.footing.lift(i);
        a.bubble.visible = false;
        continue;
      }
      const px = i < this.prevX.length ? this.prevX[i]! : L.x[i]!;
      const py = i < this.prevY.length ? this.prevY[i]! : L.y[i]!;
      const pz = i < this.prevZ.length ? this.prevZ[i]! : L.z[i]!;
      a.pos.set((px + (L.x[i]! - px) * alpha) / Q, (py + (L.y[i]! - py) * alpha) / Q, (pz + (L.z[i]! - pz) * alpha) / Q);
      if (!a.shown) a.yaw = (L.heading[i]! / 4096) * Math.PI * 2;
      this.show(a, true);
      // Ease the yaw toward the sim heading along the short way round.
      // Walkers face where they're actually going (heading plus their meander).
      const target = ((s === LState.WALK ? L.face[i]! : L.heading[i]!) / 4096) * Math.PI * 2;
      let d = target - a.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      a.yaw += d * (1 - Math.exp(-dt * 10));
      // Feet on the ground drawn under it, body out of the rock (actors/footing.ts).
      this.footing.fit(i, a.pos, a.yaw, (L.ground?.[i] ?? Footing.AIR) as Footing, dt, this.still, FIT);
      // Where the ground fell away under it (a digger breaking through into the cave below): it
      // falls, shovel away, and lands with a squash.
      const dropping = this.footing.dropping(i);
      if (a.dropping && !dropping) a.landAt = now;
      a.dropping = dropping;
      a.root.position.copy(a.pos);
      q.setFromAxisAngle(UP, a.yaw);
      a.root.quaternion.copy(q);
      // A little lean toward the slope's own upright.
      if (FIT.pitch) a.root.quaternion.multiply(WOBBLE.setFromAxisAngle(SIDE, -FIT.pitch));
      // Off a fall: a quick squash on landing, and back (none with reduced motion).
      let squash = FIT.duck;
      const since = now - a.landAt;
      if (!this.still && since >= 0 && since < 0.4) {
        const k = since / 0.4;
        squash *= 1 - 0.2 * Math.cos(k * Math.PI * 1.5) * (1 - k) * (1 - k);
      }
      a.squash = squash;
      // Under an umbrella or a kite: a gentle swing on the way.
      if (!this.still && (s === LState.FALL || s === LState.SOAR) && L.ground?.[i] === Footing.AIR && (L.flags[i]! & FLAG_FLOATER || s === LState.SOAR) && L.fallStart[i]! - L.y[i]! > 600) {
        const sw = Math.sin(now * 1.7 + i * 2.1);
        a.root.position.x += Math.cos(a.yaw) * sw * 0.07;
        a.root.position.z -= Math.sin(a.yaw) * sw * 0.07;
        a.root.quaternion.multiply(WOBBLE.setFromAxisAngle(FORWARD, -sw * 0.09));
      }
      // At the lip of a deadly drop: a nervous side-to-side wobble (none with reduced motion).
      a.fear += ((L.fear[i] ? 1 : 0) - a.fear) * Math.min(1, dt * 6);
      if (a.fear > 0.01 && !this.still) a.root.quaternion.multiply(WOBBLE.setFromAxisAngle(FORWARD, Math.sin(now * 19 + i) * 0.14 * a.fear));
      // On the water: bobbing on the swell (a raft rocks itself: gear.ts).
      if ((s === LState.WASH || s === LState.PADDLE) && !this.still) {
        a.root.position.y += Math.sin(now * 2.4 + i * 1.3) * (s === LState.WASH ? 0.05 : 0.025);
        if (s === LState.WASH) a.root.quaternion.multiply(WOBBLE.setFromAxisAngle(FORWARD, Math.sin(now * 1.9 + i) * 0.18));
      }

      const floater = (L.flags[i]! & FLAG_FLOATER) !== 0;
      let clip = "walk";
      switch (s) {
        case LState.FALL: clip = floater && L.fallStart[i]! - L.y[i]! > 600 ? "float" : "fall"; break;
        // Over the ground to the foot of the face (and on from its top): walking, not climbing.
        case LState.CLIMB: clip = this.onFoot(a.pos) ? "walk" : "climb"; break;
        case LState.BLOCK: clip = L.count[i] === SIGNPOST ? "wave" : "block"; break;
        case LState.BUILD: clip = "build"; break;
        case LState.BASH: clip = "bash"; break;
        case LState.DIG: clip = "dig"; break;
        case LState.SHRUG: clip = "shrug"; break;
        case LState.EXITING: clip = "cheer"; break;
        case LState.SOAR: clip = "float"; break;
        // Coral Cove: waiting for the tide (looking about, the odd yawn), bobbing back on the
        // water with its arms up, and paddling a raft.
        case LState.WAIT: clip = (i + Math.floor(sim.tick / 240)) % 4 === 0 ? "idle_look" : (i + Math.floor(sim.tick / 420)) % 7 === 3 ? "idle_yawn" : "idle"; break;
        case LState.WASH: clip = "float"; break;
        case LState.PADDLE: clip = "dig"; break;
      }
      if (a.dropping) clip = "fall";
      if (clip === "walk" && now < a.landUntil) clip = "land";
      if (clip === "walk" && now < a.pickedUntil) clip = "wave";
      // Standing still a moment: looking about (dawdlers) or sniffing something (curious ones).
      if (clip === "walk" && L.pause[i]! > 0) clip = (i + Math.floor(sim.tick / 200)) % 3 === 0 ? "idle_look" : "idle";
      if (clip === "wave" && a.clip === "wave" && !a.actions.wave!.isRunning()) a.actions.wave!.reset().play();
      this.play(a, clip, clip === "fall" ? 0.12 : 0.25);
      a.actions.walk!.timeScale = (((s === LState.CLIMB ? CLIMB_SPEED : L.speed[i]!) * 60) / Q / this.stride) * 0.5 * speedMul;
      for (const k of ["build", "dig", "bash", "climb", "block", "fall", "float"]) if (a.actions[k]) a.actions[k]!.timeScale = speedMul;

      a.shovel.visible = s === LState.DIG && !a.dropping;
      a.mallet.visible = s === LState.BASH;
      a.umbrella.visible = clip === "float" && s !== LState.SOAR && s !== LState.WASH;
      // Skill kit: what this driftling is carrying says what it can do.
      const k = a.kit;
      k.umbrellaBack.visible = floater && !a.umbrella.visible;
      k.rope.visible = (L.flags[i]! & FLAG_CLIMBER) !== 0;
      k.lantern.visible = (L.flags[i]! & FLAG_LANTERN) !== 0;
      if (k.lantern.visible) k.lantern.children[1]!.scale.setScalar(1 + Math.sin(now * 7 + i) * 0.06);
      const planksLeft = s === LState.BUILD ? Math.ceil(L.count[i]! / 3) : 0;
      k.planks.forEach((p, n) => (p.visible = n < planksLeft));
      k.sign.visible = s === LState.BLOCK && L.count[i] === SIGNPOST;
      const fuse = L.fuse[i]!;
      k.spark.visible = fuse >= 0;
      if (fuse >= 0) {
        // The spark flickers faster as the fuse burns down.
        const rate = 10 + (1 - fuse / 300) * 30;
        k.spark.scale.setScalar(0.8 + 0.5 * Math.abs(Math.sin(now * rate)) + (fuse < 60 ? 0.5 : 0));
      }
      // Arriving: a soap bubble around it until it touches down (the sim pops it).
      const inBubble = (L.flags[i]! & FLAG_BUBBLE) !== 0;
      a.bubble.visible = inBubble;
      if (inBubble) {
        a.bubble.position.set(a.pos.x, a.pos.y + 0.5, a.pos.z);
        const wob = 1 + Math.sin(now * 5 + i) * 0.03;
        a.bubble.scale.set(wob, 2 - wob, wob);
      }
      // Home: whisked up in a spiral into the whirligig's hub, shrinking as it goes.
      let target2 = this.gear.show(a.gear, a.root, s, L.flags[i]!, L.timer[i]!, now, i, this.still);
      if (s === LState.EXITING && this.exitHub) {
        if (!a.exitFrom) a.exitFrom = a.pos.clone();
        const p = 1 - Math.max(0, L.timer[i]! / 30);
        const e = p * p * (3 - 2 * p);
        const swirl = (1 - e) * 0.45, ang = p * Math.PI * 5 + i;
        a.root.position.copy(a.exitFrom).lerp(this.exitHub, e).add(new Vector3(Math.cos(ang) * swirl, Math.sin(p * Math.PI) * 0.6, Math.sin(ang) * swirl));
        a.root.rotation.y += dt * 14;
        target2 = Math.max(0.05, 1 - e * 0.95);
      } else if (s === LState.EXITING) target2 = Math.max(0, L.timer[i]! / 30);
      else a.exitFrom = null;
      a.scale += (target2 - a.scale) * Math.min(1, dt * 12);
      // A bomber in its last second swells and trembles.
      const swell = fuse >= 0 && fuse < 60 ? 1 + 0.07 * Math.abs(Math.sin(now * 28)) : 1;
      const size = Math.max(0.001, a.scale * swell * this.zoomScale);
      // Squashed (landing, ducking under rock): shorter and a little wider, its volume kept.
      a.root.scale.set(size / Math.sqrt(a.squash), size * a.squash, size / Math.sqrt(a.squash));
      a.mixer.update(dt);
      this.gear.pose(a.gear, a.root, s, now, i, this.still, this.eye);
      // In the water: rings where it meets the body.
      const water = L.water?.[i] ?? NaN;
      if (!Number.isNaN(water)) this.ripples.put(i, a.pos.x, water, a.pos.z);
      // A pool of shade under it: at its feet on the ground, or on the ground below it in the air.
      else if (s !== LState.EXITING && a.scale > 0.3) {
        const onFoot = L.ground?.[i] !== Footing.AIR && L.ground?.[i] !== Footing.SHAFT;
        const below = onFoot ? a.pos.y : this.footing.probe?.floor(a.pos.x, a.pos.y, a.pos.z, 0.1, 7) ?? null;
        if (below !== null) this.shadows.put(a.pos.x, below, a.pos.z, a.pos.y - below, size);
      }
    }
    this.shadows.end();
    this.ripples.end();
    const hp = this.hovered >= 0 ? this.positionOf(this.hovered) : null;
    this.ring.visible = !!hp;
    if (hp) {
      this.ring.position.set(hp.x, hp.y + 0.04, hp.z);
      this.ring.scale.setScalar(1 + Math.sin(now * 6) * 0.08);
    }
  }
}
