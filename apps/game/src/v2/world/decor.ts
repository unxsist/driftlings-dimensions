import { Color, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { color, uniform } from "three/tsl";

const loader = new GLTFLoader();

async function load(url: string) {
  const g = await loader.loadAsync(url);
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

export async function makeFlowers(spots: { p: Vector3; s: number; kind: number }[]): Promise<Group> {
  const s = await load("/assets/flowers.glb");
  const kinds = ["flower_a", "flower_b", "flower_c"].map((n) => s.getObjectByName(n)!);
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
      m.emissive = m.color.clone();
      m.emissiveIntensity = 0.12;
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
}

/** Butterflies flutter around the meadow; now and then one goes to circle a lemming's head. */
export class Butterflies {
  readonly group = new Group();
  private flies: Fly[] = [];

  static async create(homes: Vector3[]): Promise<Butterflies> {
    const s = await load("/assets/butterfly.glb");
    const b = new Butterflies();
    const tints = ["#ffb3c1", "#ffd36b", "#bfa7ff", "#9fd9ff", "#ffffff", "#ff9e7a"];
    homes.forEach((h, i) => {
      const root = s.clone(true);
      root.scale.setScalar(2.6);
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
      b.flies.push({ root, wl: root.getObjectByName("wing_l")!, wr: root.getObjectByName("wing_r")!, home: h.clone(), phase: Math.random() * 10, speed: 0.5 + Math.random() * 0.4, target: -1, until: 0 });
    });
    return b;
  }

  update(t: number, dt: number, lemmings: Vector3[]) {
    for (const f of this.flies) {
      if (f.target < 0 && Math.random() < dt * 0.04 && lemmings.length) {
        f.target = Math.floor(Math.random() * lemmings.length);
        f.until = t + 6 + Math.random() * 6;
      }
      if (f.target >= 0 && (t > f.until || f.target >= lemmings.length)) f.target = -1;
      f.phase += dt * f.speed;
      const c = f.target >= 0 ? lemmings[f.target]!.clone().setY(lemmings[f.target]!.y + 1.35) : f.home;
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
