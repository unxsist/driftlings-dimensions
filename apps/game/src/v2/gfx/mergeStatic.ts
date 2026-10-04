import { BufferAttribute, Mesh, type BufferGeometry, type Material, type Object3D } from "three/webgpu";
import { floats } from "./assets";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Merge a group's static meshes into one mesh per material (with world transforms baked in),
 * so a field of props costs a handful of draw calls instead of hundreds, in both the main and
 * the shadow pass. The picture is identical: same geometry, same materials, same shadows.
 *
 * Left alone: anything under an object marked `userData.dynamic = true` (it moves), skinned and
 * instanced meshes (and instanced geometry, like particles), hidden meshes (raycast targets),
 * multi-material meshes, mirrored transforms, and non-mesh objects (lights, points and sprites
 * stay where they are).
 */
export interface MergeOptions {
  /** Only merge the meshes this accepts. */
  filter?: (m: Mesh) => boolean;
  /** Constant per-vertex attributes from each source mesh (e.g. which island it stands on). */
  perVertex?: Record<string, (m: Mesh) => number>;
  /** The material a merged mesh gets, from its parts' shared one (e.g. one that animates them). */
  material?: (m: Material) => Material;
}

export function mergeStatic(root: Object3D, opts: MergeOptions = {}): { before: number; after: number } {
  root.updateMatrixWorld(true);
  const rootInverse = root.matrixWorld.clone().invert();
  const buckets = new Map<string, { material: Material; cast: boolean; receive: boolean; geos: BufferGeometry[]; meshes: Mesh[] }>();
  const visit = (o: Object3D) => {
    if (o.userData.dynamic) return;
    const m = o as Mesh;
    const flags = m as unknown as { isSkinnedMesh?: boolean; isInstancedMesh?: boolean };
    const instancedGeo = (m.geometry as unknown as { isInstancedBufferGeometry?: boolean } | undefined)?.isInstancedBufferGeometry;
    if (m.isMesh && m.visible && !flags.isSkinnedMesh && !flags.isInstancedMesh && !instancedGeo && !Array.isArray(m.material) && !m.geometry.morphAttributes.position && (!opts.filter || opts.filter(m))) {
      const local = rootInverse.clone().multiply(m.matrixWorld);
      if (local.determinant() > 0) {
        const g = floats(m.geometry.clone());
        for (const [name, f] of Object.entries(opts.perVertex ?? {})) g.setAttribute(name, new BufferAttribute(new Float32Array(g.getAttribute("position").count).fill(f(m)), 1));
        const attrs = Object.keys(g.attributes).sort().map((k) => {
          const a = g.getAttribute(k) as unknown as { itemSize: number; normalized: boolean; array: ArrayLike<number> };
          return `${k}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`;
        });
        const key = `${(m.material as Material).uuid}|${m.castShadow}|${m.receiveShadow}|${g.index ? "i" : "n"}|${attrs.join(",")}|${m.renderOrder}`;
        let b = buckets.get(key);
        if (!b) buckets.set(key, (b = { material: m.material as Material, cast: m.castShadow, receive: m.receiveShadow, geos: [], meshes: [] }));
        b.geos.push(g.applyMatrix4(local));
        b.meshes.push(m);
      }
    }
    for (const c of [...o.children]) visit(c);
  };
  visit(root);
  let before = 0, after = 0;
  for (const b of buckets.values()) {
    before += b.meshes.length;
    // A lone mesh stays as it is, unless it needs a per-vertex attribute (its material reads it) or a new material.
    if (b.meshes.length < 2 && !opts.material && !opts.perVertex) {
      after += b.meshes.length;
      continue;
    }
    const merged = mergeGeometries(b.geos, false);
    if (!merged) {
      after += b.meshes.length;
      continue;
    }
    merged.computeBoundingSphere();
    const mesh = new Mesh(merged, opts.material ? opts.material(b.material) : b.material);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.renderOrder = b.meshes[0]!.renderOrder;
    mesh.name = `merged:${b.material.name || b.material.type}`;
    for (const m of b.meshes) m.removeFromParent();
    root.add(mesh);
    after++;
  }
  for (const b of buckets.values()) for (const g of b.geos) g.dispose();
  return { before, after };
}
