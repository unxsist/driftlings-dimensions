import {
  BufferAttribute, BufferGeometry, Color, Matrix3, Matrix4, MeshPhysicalNodeMaterial, Quaternion, SkinnedMesh, Vector3,
  type Mesh, type MeshStandardMaterial, type Object3D, type Skeleton,
} from "three/webgpu";
import { attribute, dot, float, mix, mx_noise_float, normalize, normalView, positionLocal, positionViewDirection, positionWorld, pow, sin, time, uniform, vec3 } from "three/tsl";
import { loadModel } from "../gfx/assets";
import { fade } from "../gfx/tslUtil";
import { LocalLight } from "../gfx/localLights";

/**
 * What the Driftlings wear in each world (tools/blender/outfits.py → outfits.glb): the Cloud's
 * scarf and flying goggles, the Crystal miner's helmet with its glowing lamp, the Mushroom
 * forest's cap hood and back lantern. The Meadow's go without.
 *
 * Every part rides a bone of the Driftling's own rig (`hat`, `slot_neck`, `slot_back`), so a
 * world's whole outfit is one skinned mesh bound to each actor's skeleton: one draw call per
 * Driftling, no shadow pass. Its geometry is built once per world and shared by every actor, and
 * one material (felt, brass, glass and glow told apart per vertex) serves every outfit, so
 * changing worlds never compiles a shader.
 */
export type OutfitWorld = "cloud" | "crystal" | "mushroom"
  // Coral Cove (its outfit lives in outfits_cove.glb).
  | "cove";

/** The parts each world's Driftlings wear. */
const OUTFITS: Record<OutfitWorld, string[]> = {
  cloud: ["cloud_scarf", "cloud_goggles"],
  crystal: ["crystal_helmet", "crystal_helmet_lens"],
  mushroom: ["mushroom_hood", "mushroom_lantern", "mushroom_lantern_glass"],
  cove: ["cove_hat", "cove_lei"],
};

/** The glow each world's lamp spills (first few Driftlings only): colour, intensity, reach. */
const LAMPS: Partial<Record<OutfitWorld, [string, number, number]>> = {
  crystal: ["#ffd49a", 2.4, 3.2],
  mushroom: ["#ffa24a", 2.2, 3],
};

/** How each material of the kit is drawn: metalness, roughness, glow, felt (0 … 1). */
const LOOKS: Record<string, [number, number, number, number]> = {
  outfit_felt: [0, 0.92, 0, 1],
  outfit_brass: [0.75, 0.32, 0, 0],
  outfit_glass: [0, 0.06, 0.25, 0],
  outfit_lamp_glow: [0, 0.3, 3.2, 0],
  outfit_lantern_glow: [0, 0.6, 2.8, 0],
};

/** How strongly the lamps and lanterns flicker (0 with reduced motion). */
const flicker = uniform(1);

/**
 * The one outfit material: the felt look (fibre noise, sheen, a fuzzy rim; actors/felt.ts) where
 * the vertex says felt, polished brass and glass elsewhere, and glowing glass in the lamps.
 * Attribute `outfit` = (metalness, roughness, glow, felt); `color` = the part's colour.
 */
function outfitMaterial(): MeshPhysicalNodeMaterial {
  const m = new MeshPhysicalNodeMaterial({ roughness: 0.9, metalness: 0, sheen: 1, sheenRoughness: 0.55 });
  m.name = "outfit";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const look: any = attribute("outfit", "vec4");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const col: any = attribute("color", "vec3");
  const p = positionLocal.mul(90);
  const fibres = mx_noise_float(p).mul(0.5).add(mx_noise_float(p.mul(2.7)).mul(0.25));
  const felt = look.w;
  m.colorNode = col.mul(mix(float(1), float(0.9).add(fibres.mul(0.12)), felt));
  m.metalnessNode = look.x;
  m.roughnessNode = look.y;
  m.sheenNode = mix(col, vec3(1), 0.25).mul(0.6).mul(felt);
  const ndv = dot(normalize(normalView), positionViewDirection).abs();
  const rim = pow(fade(1.0, 0.0, ndv), float(2.5));
  // The lamps breathe a little, each Driftling on its own beat.
  const pulse = float(1).add(sin(time.mul(2.6).add(positionWorld.x.mul(1.7)).add(positionWorld.z.mul(1.3))).mul(0.06).mul(flicker));
  m.emissiveNode = col.mul(look.z.mul(pulse)).add(mix(col, vec3(1, 0.93, 0.85), 0.35).mul(rim.mul(0.12).mul(felt)));
  return m;
}

/** A part's place on the rig: its bone, and the turn that sets it upright in the bone's frame. */
interface Slot {
  bone: string;
  turn: Quaternion;
}

/** A Driftling dressed: its outfit mesh, and its lamp (if it has one). */
export interface Outfit {
  world: OutfitWorld;
  mesh: SkinnedMesh;
  light: LocalLight | null;
}

let wardrobeP: Promise<Wardrobe | null> | null = null;

/** The outfits kit, parsed once: each world's outfit as one geometry, built for a rig on demand. */
export class Wardrobe {
  readonly material = outfitMaterial();
  private parts = new Map<string, Object3D>();
  private built = new Map<string, BufferGeometry>();
  private lamps = new Map<OutfitWorld, { bone: string; at: Vector3 }>();

  /** The wardrobe (null if outfits.glb isn't there). Coral Cove's outfit comes from its own file. */
  static load(): Promise<Wardrobe | null> {
    return (wardrobeP ??= Promise.all([loadModel("/assets/outfits.glb"), loadModel("/assets/outfits_cove.glb").catch(() => null)]).then(
      (gs) => {
        const w = new Wardrobe();
        for (const g of gs) {
          if (!g) continue;
          g.scene.updateMatrixWorld(true);
          for (const c of g.scene.children) w.parts.set(c.name, c);
        }
        return w;
      },
      () => null,
    ));
  }

  private slotOf(part: Object3D): Slot {
    const x = part.userData as { slot?: string; attach_quaternion?: number[] };
    const q = x.attach_quaternion ?? [0, 0, 0, 1];
    return { bone: x.slot ?? "hat", turn: new Quaternion(q[0], q[1], q[2], q[3]) };
  }

  /**
   * A world's outfit as one geometry in the rig's bind space, each vertex bound fully to its
   * part's bone (shared by every actor of the same rig).
   */
  private geometry(world: OutfitWorld, skeleton: Skeleton, bindMatrix: Matrix4): BufferGeometry | null {
    const key = `${world}|${skeleton.bones.map((b) => b.name).join(",")}`;
    const had = this.built.get(key);
    if (had) return had;
    const pos: number[] = [], nor: number[] = [], col: number[] = [], look: number[] = [], bone: number[] = [], index: number[] = [];
    const bindInverse = bindMatrix.clone().invert();
    for (const name of OUTFITS[world]) {
      const part = this.parts.get(name);
      if (!part) continue;
      const slot = this.slotOf(part);
      const b = skeleton.bones.findIndex((x) => x.name === slot.bone);
      if (b < 0) continue;
      // Part space → the bone (turned upright) → the rig's bind space.
      const boneBind = skeleton.boneInverses[b]!.clone().invert();
      const partInverse = part.matrixWorld.clone().invert();
      const light = (part.userData as { light?: number[] }).light;
      if (light) {
        const at = new Vector3(light[0], light[1], light[2]).applyQuaternion(slot.turn);
        this.lamps.set(world, { bone: slot.bone, at });
      }
      part.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        const local = partInverse.clone().multiply(m.matrixWorld);
        const toBind = bindInverse.clone().multiply(boneBind).multiply(new Matrix4().makeRotationFromQuaternion(slot.turn)).multiply(local);
        const nm = new Matrix3().getNormalMatrix(toBind);
        const g = m.geometry, P = g.getAttribute("position"), N = g.getAttribute("normal"), C = g.getAttribute("color");
        const mat = m.material as MeshStandardMaterial;
        const lk = LOOKS[mat.name] ?? LOOKS.outfit_felt!;
        // The part's colour: the material's base × its vertex colour (the felt's dye lives there);
        // glowing glass takes its emissive colour.
        const base = lk[2] > 1 && mat.emissive ? mat.emissive.clone() : mat.color.clone();
        const v = new Vector3(), c = new Color();
        const start = pos.length / 3;
        for (let i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).applyMatrix4(toBind);
          pos.push(v.x, v.y, v.z);
          if (N) v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
          else v.set(0, 1, 0);
          nor.push(v.x, v.y, v.z);
          c.copy(base);
          if (C) c.multiply(new Color(C.getX(i), C.getY(i), C.getZ(i)));
          col.push(c.r, c.g, c.b);
          look.push(...lk);
          bone.push(b, 0, 0, 0);
        }
        if (g.index) for (let i = 0; i < g.index.count; i++) index.push(start + g.index.getX(i));
        else for (let i = 0; i < P.count; i++) index.push(start + i);
      });
    }
    if (!pos.length) return null;
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
    geo.setAttribute("color", new BufferAttribute(new Float32Array(col), 3));
    geo.setAttribute("outfit", new BufferAttribute(new Float32Array(look), 4));
    geo.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(bone), 4));
    geo.setAttribute("skinWeight", new BufferAttribute(new Float32Array(bone.length).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    geo.setIndex(index);
    geo.computeBoundingSphere();
    this.built.set(key, geo);
    return geo;
  }

  /**
   * Dress a Driftling (a clone of the rigged model) for a world; null for the Meadow (or a world
   * without an outfit). `light`: give its lamp a real (pooled) light too.
   */
  dress(root: Object3D, world: string | undefined, light: boolean): Outfit | null {
    if (!isOutfitWorld(world)) return null;
    let body: SkinnedMesh | null = null;
    root.traverse((o) => {
      if (!body && (o as SkinnedMesh).isSkinnedMesh) body = o as SkinnedMesh;
    });
    const b = body as SkinnedMesh | null;
    if (!b || !b.parent) return null;
    const geo = this.geometry(world, b.skeleton, b.bindMatrix);
    if (!geo) return null;
    const mesh = new SkinnedMesh(geo, this.material);
    mesh.name = `outfit:${world}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.position.copy(b.position);
    mesh.quaternion.copy(b.quaternion);
    mesh.scale.copy(b.scale);
    b.parent.add(mesh);
    mesh.bind(b.skeleton, b.bindMatrix);
    let lamp: LocalLight | null = null;
    const spot = this.lamps.get(world), look = LAMPS[world];
    if (light && spot && look) {
      const boneObj = root.getObjectByName(spot.bone);
      if (boneObj) {
        lamp = new LocalLight(look[0], look[1], look[2], 1.6);
        lamp.position.copy(spot.at);
        lamp.userData.base = look[1];
        boneObj.add(lamp);
      }
    }
    return { world, mesh, light: lamp };
  }
}

export function isOutfitWorld(world: string | undefined): world is OutfitWorld {
  return world === "cloud" || world === "crystal" || world === "mushroom" || world === "cove";
}

/** Take an outfit off again (the geometry and material stay: they're shared). */
export function undress(o: Outfit | null) {
  if (!o) return;
  o.mesh.removeFromParent();
  if (o.light) {
    o.light.removeFromParent();
    o.light.forget();
  }
}

/** The world a scene is dressed as (world/shell.ts marks its scene), from anything in it. */
export function worldOf(o: Object3D | null): string | undefined {
  let p = o;
  while (p && p.parent) p = p.parent;
  return p?.userData.world as string | undefined;
}

/**
 * A crowd of Driftling actors kept in their world's outfit: each is dressed as it's made, all are
 * re-dressed if the world changes (the editor's world choice), and the first few lamps get a real
 * light (none on the low preset).
 */
export class OutfitCrowd {
  private worn: { root: Object3D; outfit: Outfit | null }[] = [];
  private world: string | undefined;
  constructor(private wardrobe: Wardrobe, private lights: number) {}

  static async create(lights: number): Promise<OutfitCrowd | null> {
    const w = await Wardrobe.load();
    return w ? new OutfitCrowd(w, lights) : null;
  }

  /** Dress the next actor for this world. */
  dress(root: Object3D, world: string | undefined) {
    this.world = world;
    const k = this.worn.length;
    this.worn.push({ root, outfit: this.wardrobe.dress(root, world, k < this.lights) });
  }

  /** Each frame: follow the world, let the lamps breathe (still with reduced motion). */
  update(world: string | undefined, now: number, still: boolean) {
    if (world !== this.world) {
      this.world = world;
      this.worn.forEach((w, k) => {
        undress(w.outfit);
        w.outfit = this.wardrobe.dress(w.root, world, k < this.lights);
      });
    }
    flicker.value = still ? 0 : 1;
    for (let k = 0; k < this.worn.length && k < this.lights; k++) {
      const l = this.worn[k]!.outfit?.light;
      if (l) l.intensity = (l.userData.base as number) * (still ? 1 : 1 + Math.sin(now * 2.6 + k * 1.7) * 0.08);
    }
  }

  dispose() {
    for (const w of this.worn) undress(w.outfit);
    this.worn = [];
  }
}
