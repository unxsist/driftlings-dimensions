import { BufferAttribute, Color, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from "three/webgpu";
import { MeshoptSimplifier } from "meshoptimizer/simplifier";
import { floats, loadModel } from "../gfx/assets";
import { color, uniform } from "three/tsl";
import { settings } from "../ui/settings";


async function load(url: string) {
  const g = await loadModel(url);
  g.scene.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  return g.scene;
}

export async function loadBridge(): Promise<{ bridge: Object3D; plank: Object3D }> {
  const s = await load("/assets/bridge.glb");
  return { bridge: s.getObjectByName("bridge")!, plank: s.getObjectByName("plank")! };
}

/** Instance every mesh under `proto` at the given transforms (multi-material protos become several InstancedMeshes). */
function instance(proto: Object3D, mats: Matrix4[], shadows: boolean): Group {
  const g = new Group();
  proto.updateMatrixWorld(true);
  const inv = new Matrix4().copy(proto.matrixWorld).invert();
  proto.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const local = new Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const im = new InstancedMesh(m.geometry, m.material, mats.length);
    mats.forEach((M, i) => im.setMatrixAt(i, new Matrix4().multiplyMatrices(M, local)));
    im.castShadow = shadows;
    im.receiveShadow = true;
    g.add(im);
  });
  return g;
}

/** Petal colours per world, by the flower kit's material names (e.g. the Meadow's pink bells). */
export const flowerTint: Record<string, string> = {};

/** How far (a share of each part's size) the scattered flowers' lighter geometry may stray. */
const FLOWER_ERROR = 0.02;

/**
 * A flower drawn lighter: the same parts with about a third of their triangles (meshoptimizer,
 * within `FLOWER_ERROR` of each part's size; vertices, normals and colours as they are). The
 * scattered flowers are ten thousand or more a level and a few pixels each, so the kit's thousand
 * triangles a flower were most of the frame's triangles; from the game's cameras the lighter ones
 * look the same. The buds along the paths, which open up close, keep the full model.
 */
async function lighterFlower(proto: Object3D): Promise<Object3D> {
  await MeshoptSimplifier.ready;
  const out = proto.clone(true);
  out.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || !m.geometry.index || !MeshoptSimplifier.supported) return;
    const g = floats(m.geometry.clone());
    const pos = g.getAttribute("position");
    const idx = Uint32Array.from(g.index!.array as ArrayLike<number>);
    const [lean] = MeshoptSimplifier.simplify(idx, pos.array as Float32Array, 3, Math.floor(idx.length / 9) * 3, FLOWER_ERROR, []);
    if (lean.length >= idx.length) return;
    g.setIndex(new BufferAttribute(lean, 1));
    m.geometry = g;
  });
  return out;
}

export async function makeFlowers(spots: { p: Vector3; s: number; kind: number }[]): Promise<Group> {
  const s = await load("/assets/flowers.glb");
  const kinds = await Promise.all(["flower_a", "flower_b", "flower_c"].map((n) => lighterFlower(s.getObjectByName(n)!)));
  const g = new Group();
  const q = new Quaternion(), sc = new Vector3();
  kinds.forEach((k, ki) => {
    const mats = spots.filter((x) => x.kind === ki).map((x) => new Matrix4().compose(x.p, q.setFromAxisAngle(new Vector3(0, 1, 0), (x.p.x * 13.1 + x.p.z * 7.3) % 6.28), sc.setScalar(x.s)));
    if (mats.length) g.add(instance(k, mats, false));
  });
  // Petals glow faintly so they catch the bloom at golden hour.
  g.traverse((o) => {
    const m = (o as Mesh).material as MeshStandardMaterial | undefined;
    if (m && m.name !== "stem" && "emissive" in m) {
      if (flowerTint[m.name]) (o as Mesh).material = Object.assign(m.clone(), { color: m.color.clone().set(flowerTint[m.name]!) });
      const mm = (o as Mesh).material as MeshStandardMaterial;
      mm.emissive = mm.color.clone();
      mm.emissiveIntensity = 0.12;
    }
  });
  return g;
}

/** Mushroom clusters; the cream gills/caps glow warmly as dusk falls. */
export async function makeMushrooms(spots: { p: Vector3; s: number; kind: number; rot: number }[]) {
  const s = await load("/assets/mushrooms.glb");
  const kinds = ["mush_a", "mush_b", "mush_c"].map((n) => s.getObjectByName(n)!);
  const glow = uniform(0);
  const g = new Group();
  const q = new Quaternion(), sc = new Vector3();
  kinds.forEach((k, ki) => {
    const mats = spots.filter((x) => x.kind === ki).map((x) => new Matrix4().compose(x.p, q.setFromAxisAngle(new Vector3(0, 1, 0), x.rot), sc.setScalar(x.s)));
    if (mats.length) g.add(instance(k, mats, true));
  });
  const glowMats: MeshStandardMaterial[] = [];
  g.traverse((o) => {
    const m = (o as Mesh).material as MeshStandardMaterial | undefined;
    if (m && m.name === "mush_cream" && !glowMats.includes(m)) {
      m.emissive = new Color("#ffd28a");
      glowMats.push(m);
    }
  });
  void color;
  return { group: g, setGlow: (v: number) => glowMats.forEach((m) => (m.emissiveIntensity = v)) };
}

interface Fly {
  root: Object3D;
  wl: Object3D;
  wr: Object3D;
  home: Vector3;
  phase: number;
  speed: number;
  target: number;
  until: number;
  /** Seconds left sitting on its flower (wings slowly fanning), or flying about (when it's run out). */
  rest: number;
  fly: number;
}

/**
 * A few butterflies at the meadow's edges: each sits on its flower, wings slowly fanning, then
 * takes off for a flutter round about (and now and then over to circle a Driftling's head, about
 * once a minute one or other of them) before settling again. Their timing comes from the
 * island (seeded, so it's the same every visit), and they hold still while motion is reduced.
 */
export class Butterflies {
  readonly group = new Group();
  private flies: Fly[] = [];
  private seed = 1;

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  static async create(homes: Vector3[]): Promise<Butterflies> {
    const s = await load("/assets/butterfly.glb");
    const b = new Butterflies();
    b.seed = (Math.round(Math.abs((homes[0]?.x ?? 1) * 131 + (homes[0]?.z ?? 1) * 71)) % 2147483646) + 1;
    const tints = ["#ffb3c1", "#ffd36b", "#bfa7ff", "#9fd9ff", "#ffffff", "#ff9e7a"];
    homes.forEach((h, i) => {
      const root = s.clone(true);
      root.scale.setScalar(2.6);
      root.position.copy(h);
      root.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh && o.name.startsWith("wing")) {
          const mat = (m.material as MeshStandardMaterial).clone();
          mat.color = new Color(tints[i % tints.length]);
          mat.emissive = new Color(tints[i % tints.length]);
          mat.emissiveIntensity = 0.25;
          m.material = mat;
        }
      });
      b.group.add(root);
      b.flies.push({ root, wl: root.getObjectByName("wing_l")!, wr: root.getObjectByName("wing_r")!, home: h.clone(), phase: b.rnd() * 10, speed: 0.5 + b.rnd() * 0.4, target: -1, until: 0, rest: 2 + b.rnd() * 14, fly: 0 });
    });
    return b;
  }

  update(t: number, dt: number, driftlings: Vector3[]) {
    if (settings().access.reduceMotion) return;
    for (const f of this.flies) {
      if (f.rest > 0) {
        // Sitting on its flower, wings slowly opening and closing.
        f.rest -= dt;
        if (f.rest <= 0) f.fly = 6 + this.rnd() * 7;
        f.root.position.lerp(rest.copy(f.home).setY(f.home.y - 0.95), 1 - Math.exp(-dt * 3));
        const fan = 0.35 + 0.45 * Math.sin(t * 1.4 + f.phase);
        f.wl.rotation.z = fan;
        f.wr.rotation.z = -fan;
        continue;
      }
      f.fly -= dt;
      if (f.target < 0 && this.rnd() < dt * 0.012 && driftlings.length) {
        f.target = Math.floor(this.rnd() * driftlings.length);
        f.until = t + 6 + this.rnd() * 6;
        f.fly = Math.max(f.fly, 13);
      }
      if (f.target >= 0 && (t > f.until || f.target >= driftlings.length)) f.target = -1;
      // Back down on its flower for a while.
      if (f.fly <= 0 && f.target < 0) f.rest = 12 + this.rnd() * 16;
      f.phase += dt * f.speed;
      const c = f.target >= 0 ? driftlings[f.target]!.clone().setY(driftlings[f.target]!.y + 1.35) : f.home;
      const r = f.target >= 0 ? 0.45 : 2.2;
      const want = new Vector3(c.x + Math.cos(f.phase * 2.1) * r, c.y + Math.sin(f.phase * 3.3) * 0.35, c.z + Math.sin(f.phase * 1.7) * r);
      const prev = f.root.position.clone();
      f.root.position.lerp(want, 1 - Math.exp(-dt * (f.target >= 0 ? 2.5 : 1.2)));
      const vel = f.root.position.clone().sub(prev);
      if (vel.lengthSq() > 1e-8) f.root.lookAt(f.root.position.clone().add(vel.setY(0)));
      const flap = Math.sin(t * 16 + f.phase * 5) * 1.1;
      f.wl.rotation.z = flap;
      f.wr.rotation.z = -flap;
    }
  }
}

/** Where a butterfly sits (scratch). */
const rest = new Vector3();

interface Bud {
  p: Vector3;
  s: number;
  kind: number;
  idx: number;
  rot: number;
  /** 0 closed bud … 1 fully open; < 0 not yet triggered. */
  t: number;
}

const easeOutBack = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;

/**
 * Flower buds along the driftlings' way that pop open as a driftling strolls past: the meadow
 * notices them. Instanced per flower kind; only buds that are opening get re-uploaded.
 */
export class BloomFlowers {
  readonly group = new Group();
  private kinds: { im: InstancedMesh; local: Matrix4 }[][] = [];
  private buds: Bud[] = [];
  private m = new Matrix4();
  private q = new Quaternion();
  private sc = new Vector3();
  private closed = new Color(0.55, 0.75, 0.45);
  private open = new Color(1, 1, 1);
  private c = new Color();

  static async create(spots: { p: Vector3; s: number; kind: number }[]): Promise<BloomFlowers> {
    const b = new BloomFlowers();
    const s = await load("/assets/flowers.glb");
    const protos = ["flower_a", "flower_b", "flower_c"].map((n) => s.getObjectByName(n)!);
    protos.forEach((proto, ki) => {
      const mine = spots.filter((x) => x.kind === ki);
      const parts: { im: InstancedMesh; local: Matrix4 }[] = [];
      proto.updateMatrixWorld(true);
      const inv = new Matrix4().copy(proto.matrixWorld).invert();
      proto.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh || !mine.length) return;
        const mat = (mesh.material as MeshStandardMaterial).clone();
        if (flowerTint[mat.name]) mat.color.set(flowerTint[mat.name]!);
        if (mat.name !== "stem" && "emissive" in mat) {
          mat.emissive = mat.color.clone();
          mat.emissiveIntensity = 0.18;
        }
        const im = new InstancedMesh(mesh.geometry, mat, mine.length);
        im.castShadow = false;
        im.receiveShadow = true;
        parts.push({ im, local: new Matrix4().multiplyMatrices(inv, mesh.matrixWorld) });
        b.group.add(im);
      });
      mine.forEach((sp, idx) => b.buds.push({ p: sp.p, s: sp.s, kind: ki, idx, rot: (sp.p.x * 13.1 + sp.p.z * 7.3) % 6.28, t: -1 }));
      b.kinds.push(parts);
    });
    for (const bud of b.buds) b.write(bud, 0);
    for (const parts of b.kinds) for (const { im } of parts) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    return b;
  }

  private write(bud: Bud, open: number) {
    const k = easeOutBack(Math.min(1, Math.max(0, open)));
    // A closed bud is a small green nub; opening, it swells past full size and settles.
    this.q.setFromAxisAngle(new Vector3(0, 1, 0), bud.rot + (1 - open) * 1.2);
    this.sc.set(bud.s * (0.35 + 0.65 * k), bud.s * (0.55 + 0.45 * k), bud.s * (0.35 + 0.65 * k));
    const base = new Matrix4().compose(bud.p, this.q, this.sc);
    this.c.copy(this.closed).lerp(this.open, Math.min(1, open * 1.4));
    for (const { im, local } of this.kinds[bud.kind]!) {
      im.setMatrixAt(bud.idx, this.m.multiplyMatrices(base, local));
      im.setColorAt(bud.idx, this.c);
    }
  }

  /** Open buds near walkers. Returns where buds just started to open (for a puff of petals). */
  update(walkers: Vector3[], dt: number): Vector3[] {
    const popped: Vector3[] = [];
    const dirty = new Set<number>();
    for (const bud of this.buds) {
      if (bud.t < 0) {
        for (const w of walkers) {
          if ((w.x - bud.p.x) ** 2 + (w.z - bud.p.z) ** 2 < 1.6 && Math.abs(w.y - bud.p.y) < 1.5) {
            bud.t = 0;
            popped.push(bud.p);
            break;
          }
        }
        continue;
      }
      if (bud.t >= 1) continue;
      bud.t = Math.min(1, bud.t + dt / 0.8);
      this.write(bud, bud.t);
      dirty.add(bud.kind);
    }
    for (const k of dirty) for (const { im } of this.kinds[k]!) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    return popped;
  }

  /** Close every bud again (restart). */
  reset() {
    for (const bud of this.buds) {
      bud.t = -1;
      this.write(bud, 0);
    }
    for (const parts of this.kinds) for (const { im } of parts) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }
}
