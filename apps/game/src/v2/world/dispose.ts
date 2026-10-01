import type { BufferGeometry, Material, Mesh, Object3D, Texture } from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import { kitShared } from "./kits";

/**
 * Freeing what a dressed island or a play session put in the scene, so the editor can re-dress
 * and switch between editing and playing without leaking GPU memory.
 *
 * Kit parts (world/kits.ts) are loaded once and cloned per use: the clones share the kit's
 * geometry, materials and textures, which outlive any one island, so those are never freed here.
 * Everything else under the object (models parsed for it, merged statics, generated meshes)
 * belongs to whoever placed it.
 */
export function disposeObject(root: Object3D) {
  root.removeFromParent();
  const done = new Set<object>();
  const free = (r: BufferGeometry | Material | Texture) => {
    if (kitShared.has(r) || done.has(r)) return;
    done.add(r);
    r.dispose();
  };
  root.traverse((o) => {
    if (o instanceof LocalLight) o.forget();
    const m = o as Mesh & { dispose?: () => void; skeleton?: { dispose(): void } };
    // Instanced meshes free their instance buffers; skinned ones their bone texture.
    if (typeof m.dispose === "function") m.dispose();
    m.skeleton?.dispose();
    if (m.geometry) free(m.geometry);
    for (const mat of materialsOf(m)) {
      for (const t of texturesOf(mat)) free(t);
      free(mat);
    }
  });
}

function materialsOf(m: Mesh): Material[] {
  if (!m.material) return [];
  return Array.isArray(m.material) ? m.material : [m.material];
}

function texturesOf(mat: Material): Texture[] {
  const out: Texture[] = [];
  for (const v of Object.values(mat)) if (v && (v as Texture).isTexture) out.push(v as Texture);
  return out;
}
