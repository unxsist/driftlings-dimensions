import { Box3, CylinderGeometry, Euler, Group, Mesh, MeshStandardNodeMaterial, Quaternion, Vector3, type Object3D } from "three/webgpu";
import { loadKit, partNow } from "../world/kits";
import { ACTOR_KITE, ACTOR_PRISM, ACTOR_RAFT, ActorState } from "./actorView";

/** Share of a warp spent sinking into the near rune, and where it starts rising from the far one (path/runes.ts). */
const SINK = 0.32, RISE = 0.68;
/** A warp's length in sim ticks (pathsim WARP_TICKS). */
const WARP_TICKS = 48;
const UP = new Vector3(0, 1, 0);
const SPIN = new Quaternion();
const REACH = new Vector3(), BEND = new Vector3(1, 0, 0);
const HAND_AT = new Vector3(), HAND_SCALE = new Vector3(), HAND_TURN = new Quaternion(), WANT = new Quaternion(), TILT = new Quaternion(), EULER = new Euler();
/** The flown kite's size in the world (the kit's is 1.36 tall, string and winder included). */
const KITE_SIZE = 1.5;

/** One Driftling's Gate E gear. */
export interface GearSet {
  /** The kite strapped on the back (carrying a kite, not flying it). */
  kiteBack: Object3D | null;
  /** The kite flown on its string while soaring an updraft. */
  kiteHand: Object3D | null;
  /** A little prism bobbing over the head of one carrying it to a prism spot. */
  prism: Object3D | null;
  arms: [Object3D | null, Object3D | null];
  /** Coral Cove: the raft rolled up on the back, the raft under its feet on the water, and the paddle in hand. */
  raftBack: Object3D | null;
  raft: Object3D | null;
  paddle: Object3D | null;
}

/** The raft gear (raft.glb), or plain stand-ins if it isn't there. */
interface RaftKit {
  raft: Object3D;
  raftBack: Object3D;
  paddle: Object3D;
}

/**
 * The gear of the newer skills: the kite on a Driftling's back, held aloft on its string while it
 * soars an updraft (the float clip with both arms reaching up), a prism carried over its head on
 * the way to a prism spot, and the sink-and-rise of a rune warp. SimDriftlings dresses each actor
 * once (`dress`) and calls `show` and `pose` every frame.
 */
export class Gear {
  private constructor(private kite: Object3D | null, private kiteBack: Object3D | null, private prism: Object3D | null, private rafts: RaftKit) {}

  static async load(): Promise<Gear> {
    const [items, crystal, raft] = await Promise.all([loadKit("items"), loadKit("crystal"), loadKit("raft")]);
    const prism = partNow(crystal, "prism");
    if (prism) {
      const h = new Box3().setFromObject(prism).getSize(new Vector3()).y;
      prism.scale.setScalar(0.3 / Math.max(0.01, h));
      prism.traverse((o) => ((o as Mesh).isMesh ? ((o as Mesh).castShadow = false) : null));
    }
    const stand = standInRaft();
    const rafts: RaftKit = { raft: partNow(raft, "raft") ?? stand.raft, raftBack: partNow(raft, "raft_back") ?? stand.raftBack, paddle: partNow(raft, "paddle") ?? stand.paddle };
    return new Gear(partNow(items, "kite"), partNow(items, "kite_back"), prism, rafts);
  }

  /** Hang this actor's gear on its bones (all hidden until it's carried). */
  dress(root: Object3D): GearSet {
    const chest = root.getObjectByName("chest") ?? root, prop = root.getObjectByName("prop") ?? root;
    const add = (src: Object3D | null, parent: Object3D, at?: [number, number, number]) => {
      if (!src) return null;
      const o = src.clone(true);
      if (at) o.position.set(...at);
      o.visible = false;
      parent.add(o);
      return o;
    };
    return {
      // On the back: the kit's convention is the chest bone, 0.1 behind it (outfits.py, slot_back).
      kiteBack: add(this.kiteBack, chest, [0, -0.005, -0.1]),
      kiteHand: add(this.kite, prop),
      prism: add(this.prism, root, [0, 1.24, 0]),
      arms: [root.getObjectByName("upperarm_L") ?? null, root.getObjectByName("upperarm_R") ?? null],
      raftBack: add(this.rafts.raftBack, chest, [0, -0.005, -0.1]),
      // The raft's deck is its origin: the Driftling's feet stand on it.
      raft: add(this.rafts.raft, root),
      paddle: add(this.rafts.paddle, prop),
    };
  }

  /**
   * Show what it carries and does this frame. Returns how big it should be (a warp shrinks it
   * into the rune and grows it out of the far one), and spins the root while it does.
   */
  show(g: GearSet, root: Object3D, state: number, flags: number, timer: number, now: number, i: number, still: boolean): number {
    const soaring = state === ActorState.SOAR;
    if (g.kiteBack) g.kiteBack.visible = (flags & ACTOR_KITE) !== 0 && !soaring;
    if (g.kiteHand) g.kiteHand.visible = soaring;
    const paddling = state === ActorState.PADDLE;
    if (g.raftBack) g.raftBack.visible = (flags & ACTOR_RAFT) !== 0 && !paddling;
    if (g.raft) {
      g.raft.visible = paddling;
      // A gentle rock on the swell.
      if (paddling) g.raft.rotation.set(still ? 0 : Math.sin(now * 2.1 + i) * 0.05, 0, still ? 0 : Math.sin(now * 1.6 + i * 2) * 0.06);
    }
    if (g.paddle) g.paddle.visible = paddling;
    if (g.prism) {
      g.prism.visible = (flags & ACTOR_PRISM) !== 0;
      if (g.prism.visible) {
        g.prism.position.y = 1.24 + (still ? 0 : Math.sin(now * 2.6 + i) * 0.04);
        g.prism.rotation.y = still ? 0.4 : now * 1.4 + i;
      }
    }
    if (state !== ActorState.WARP) return 1;
    const p = 1 - timer / WARP_TICKS;
    let s = 0;
    if (p < SINK) s = 1 - smooth(p / SINK);
    else if (p > RISE) s = smooth((p - RISE) / (1 - RISE));
    if (!still && s > 0) root.quaternion.multiply(SPIN.setFromAxisAngle(UP, (1 - s) * (1 - s) * 9));
    return s;
  }

  /**
   * After the clip has posed it: a soaring Driftling reaches up with both arms for the string, and
   * its kite flies upright above its hand, leaning back into the wind, whatever the arm is doing.
   */
  pose(g: GearSet, root: Object3D, state: number, now: number, i: number, still: boolean, eye: Vector3 | null) {
    if (state !== ActorState.SOAR) return;
    for (const [k, arm] of g.arms.entries()) {
      if (!arm) continue;
      // Bones run along their +Y: point each upper arm up and a little out, beside the head.
      arm.quaternion.setFromUnitVectors(UP, REACH.set(k === 0 ? 0.42 : -0.42, 0.9, 0.12).normalize());
      const fore = arm.children.find((c) => c.name.startsWith("forearm"));
      fore?.quaternion.setFromAxisAngle(BEND, 0.35);
    }
    const kite = g.kiteHand, hand = kite?.parent;
    if (!kite || !hand) return;
    hand.updateWorldMatrix(true, false);
    hand.matrixWorld.decompose(HAND_AT, HAND_TURN, HAND_SCALE);
    // It turns to face whoever's watching (a kite seen edge-on is just a stick).
    const yaw = eye ? Math.atan2(eye.x - HAND_AT.x, eye.z - HAND_AT.z) : root.rotation.y;
    WANT.setFromAxisAngle(UP, yaw);
    const sway = still ? 0 : 1;
    WANT.multiply(TILT.setFromEuler(EULER.set(-0.42 + Math.sin(now * 2.3 + i) * 0.1 * sway, 0, Math.sin(now * 1.7 + i * 2) * 0.12 * sway)));
    kite.quaternion.copy(HAND_TURN.invert()).multiply(WANT);
    kite.scale.setScalar((KITE_SIZE * root.scale.x) / Math.max(1e-4, HAND_SCALE.x));
  }
}

/** Plain raft gear for when raft.glb isn't there: lashed logs, a bundle for the back, a paddle. */
function standInRaft(): RaftKit {
  const wood = new MeshStandardNodeMaterial({ color: "#c08a52", roughness: 0.9 });
  const log = (len: number, r: number) => new Mesh(new CylinderGeometry(r, r, len, 7), wood);
  const raft = new Group();
  for (let k = -2; k <= 2; k++) {
    const m = log(0.95, 0.075);
    m.rotation.x = Math.PI / 2;
    m.position.set(k * 0.15, -0.075, 0);
    raft.add(m);
  }
  const raftBack = new Group();
  for (let k = -1; k <= 1; k++) {
    const m = log(0.42, 0.045);
    m.rotation.z = Math.PI / 2;
    m.position.set(0, k * 0.085, -0.04);
    raftBack.add(m);
  }
  const paddle = new Group();
  const shaft = log(0.85, 0.02);
  shaft.position.y = 0.2;
  const blade = new Mesh(new CylinderGeometry(0.09, 0.09, 0.02, 10), wood);
  blade.scale.set(1, 1, 2.2);
  blade.rotation.x = Math.PI / 2;
  blade.position.y = 0.62;
  paddle.add(shaft, blade);
  for (const g of [raft, raftBack, paddle]) g.traverse((o) => ((o as Mesh).isMesh ? ((o as Mesh).castShadow = true) : null));
  return { raft, raftBack, paddle };
}

function smooth(x: number) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}
