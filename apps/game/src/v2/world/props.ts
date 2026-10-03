import { cutawayOpacity } from "../gfx/cutaway";
import { cutOut } from "../gfx/tslUtil";
import { Box3, DoubleSide, Group, Mesh, MeshStandardNodeMaterial, Vector3, type Material, type Object3D } from "three/webgpu";
import { loadModel } from "../gfx/assets";
import { attribute, color, mix, mx_noise_float, positionWorld, vec3, texture, uv } from "three/tsl";


function prep(root: Object3D, shadows = true) {
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.castShadow = shadows;
    m.receiveShadow = true;
  });
}

/** A swaying tree: the whole crown drifts with the breeze, leaves are alpha cards that cast dappled shadows. */
export interface Tree {
  group: Group;
  crown: Object3D[];
  seed: number;
}

export async function loadTree(): Promise<Object3D> {
  const g = await loadModel("/assets/tree.glb");
  prep(g.scene);
  g.scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const mat = m.material as Material & { alphaTest?: number; side?: number; name: string };
    if (mat.name === "leaves") {
      const src = mat as Material & { map?: import("three/webgpu").Texture };
      const lm = new MeshStandardNodeMaterial({ roughness: 0.8, side: DoubleSide, transparent: false });
      lm.map = src.map ?? null;
      // The leaf cards' cut-out, in their shadows too.
      cutOut(lm, 0.45, src.map ? texture(src.map, uv()).a.greaterThan(0.45) : undefined);
      const vc = attribute("color", "vec3");
      const n = mx_noise_float(positionWorld.mul(2.1));
      // Treat baked vertex colours as sRGB (square them to linear), then vary the greens.
      const base = mix(color("#3d7a2e"), color("#86b84a"), n.mul(0.5).add(0.5));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      lm.colorNode = base.mul((vc as any).mul(0.5).add(0.6));
      lm.emissiveNode = color("#ffc86a").mul(0.05);
      // Keep the leaf cards' own cut-out, and let them give way to the view like the terrain.
      if (src.map) lm.opacityNode = texture(src.map, uv()).a.mul(cutawayOpacity());
      m.material = lm;
      m.castShadow = true;
    }
    if (mat.name === "canopy") {
      // Rich, dappled canopy: vertex colour (dark inside, light tips) broken up by noise.
      const cm = new MeshStandardNodeMaterial({ roughness: 0.85 });
      const srcCol = (mat as unknown as { color: import("three/webgpu").Color }).color.clone();
      const vc = attribute("color", "vec3");
      const n = mx_noise_float(positionWorld.mul(1.3));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      cm.colorNode = color(srcCol).mul((vc as any).mul(0.55).add(0.55)).mul(mix(vec3(0.8, 0.9, 0.8), vec3(1.05, 1.08, 0.95), n.mul(0.5).add(0.5)));
      // Warm light scattering through leaves on the sun side.
      cm.emissiveNode = color("#ffcf7a").mul(0.04);
      cm.opacityNode = cutawayOpacity();
      cutOut(cm, 0.5);
      m.material = cm;
    }
  });
  return g.scene;
}

export function placeTree(src: Object3D, at: Vector3, scale: number, rotY: number, seed: number): Tree {
  const group = new Group();
  const t = src.clone(true);
  t.scale.setScalar(scale);
  t.rotation.y = rotY;
  group.add(t);
  group.position.copy(at);
  const crown: Object3D[] = [];
  t.traverse((o) => {
    if (o.name.startsWith("canopy") || o.name.startsWith("leaves")) crown.push(o);
  });
  return { group, crown, seed };
}

export function swayTrees(trees: Tree[], t: number, wind: number) {
  for (const tr of trees) {
    const s = tr.seed;
    const ax = Math.sin(t * 0.9 + s) * 0.012 * wind + Math.sin(t * 2.3 + s * 2) * 0.004 * wind;
    const az = Math.cos(t * 0.7 + s * 1.3) * 0.01 * wind;
    for (const c of tr.crown) {
      c.rotation.x = ax;
      c.rotation.z = az;
    }
  }
}

export async function loadRocks(): Promise<Object3D[]> {
  const g = await loadModel("/assets/rocks.glb");
  prep(g.scene);
  const out: Object3D[] = [];
  g.scene.traverse((o) => {
    if ((o as Mesh).isMesh) out.push(o);
  });
  return out;
}

export function heightOf(o: Object3D): number {
  return new Box3().setFromObject(o).getSize(new Vector3()).y;
}
