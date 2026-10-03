import { Box3, Color, Mesh, MeshStandardMaterial, Vector3, type Object3D } from "three/webgpu";
import { loadModel } from "../gfx/assets";
import { livenKitMaterial } from "./kitLife";
import { bakeCavernMesh } from "./cavernGlow";

/**
 * The Blender prop kits (tools/blender/props_<kit>.py → /assets/<kit>.glb; the Crystal Caverns'
 * living cave and camp, "caverns", come out of props_crystal.py too): named parts, each
 * with its pivot at the base centre. Loaded once, cloned per use. A kit that isn't there (yet)
 * just yields nothing, and callers fall back to their own simple shapes.
 */
export type KitName = "meadow" | "crystal" | "caverns" | "cloud" | "mushroom" | "items" | "galaxy" | "clutter"
  // Coral Cove: the world kit, and the raft gear (small, so any level can carry rafts).
  | "cove" | "raft";

const cache = new Map<KitName, Promise<Map<string, Object3D>>>();

/**
 * The kits' geometries, materials and textures: every clone of a part shares them, so they
 * outlive any one island or level (world/dispose.ts leaves them alone).
 */
export const kitShared = new WeakSet<object>();

function prepare(root: Object3D, kit: KitName) {
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    kitShared.add(m.geometry);
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats as MeshStandardMaterial[]) {
      kitShared.add(mat);
      for (const v of Object.values(mat)) if (v && (v as { isTexture?: boolean }).isTexture) kitShared.add(v as object);
      // The kits bake ambient occlusion into COLOR_0: multiply it in.
      if (m.geometry.getAttribute("color")) mat.vertexColors = true;
      // Glowing bits: let them bloom a little.
      if (mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b) > 0.05) mat.emissiveIntensity = Math.max(mat.emissiveIntensity ?? 1, 2.2);
    }
    // Vertex-coloured felt and glow (they breathe and sway): world/kitLife.ts.
    const live = (mt: MeshStandardMaterial) => {
      const l = livenKitMaterial(mt);
      if (l) kitShared.add(l);
      return l ?? mt;
    };
    m.material = Array.isArray(m.material) ? (m.material as MeshStandardMaterial[]).map(live) : live(m.material as MeshStandardMaterial);
    // The Crystal Caverns' kits: colours into the vertex colours, a few shared live materials (world/cavernGlow.ts).
    if ((kit === "crystal" || kit === "caverns") && bakeCavernMesh(m)) kitShared.add(m.material as object);
  });
}

export function loadKit(kit: KitName): Promise<Map<string, Object3D>> {
  let p = cache.get(kit);
  if (!p) {
    p = loadModel(`/assets/${kit}.glb`).then(
      (g) => {
        const parts = new Map<string, Object3D>();
        for (const c of g.scene.children) {
          prepare(c, kit);
          // Parts pivot at the origin; marker empties (a windmill's hub) keep where they are.
          if (!c.name.endsWith("_hub")) c.position.set(0, 0, 0);
          parts.set(c.name, c);
        }
        return parts;
      },
      () => new Map<string, Object3D>(),
    );
    cache.set(kit, p);
  }
  return p;
}

/** A fresh copy of a kit part (or null if the kit or part isn't there). */
export async function part(kit: KitName, name: string): Promise<Object3D | null> {
  const parts = await loadKit(kit);
  const src = parts.get(name);
  return src ? src.clone(true) : null;
}

/** Sync access once a kit has loaded (null otherwise). */
export function partNow(parts: Map<string, Object3D> | undefined, name: string): Object3D | null {
  const src = parts?.get(name);
  return src ? src.clone(true) : null;
}

export function sizeOf(o: Object3D): Vector3 {
  return new Box3().setFromObject(o).getSize(new Vector3());
}

/** Tint every mesh of a part (used to vary crystal colours and the like). */
export function tint(o: Object3D, hex: string, k = 0.5) {
  const c = new Color(hex);
  o.traverse((x) => {
    const m = x as Mesh;
    if (!m.isMesh) return;
    const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((mt) => {
      const n = (mt as MeshStandardMaterial).clone();
      n.color.lerp(c, k);
      return n;
    });
    m.material = Array.isArray(m.material) ? mats : mats[0]!;
  });
}
