// Plain GLB for Godot from the game's compressed models (apps/game/public/assets/*.glb): Meshopt
// decoded, quantized attributes widened to floats, and each mesh's dequantization (the `dequant`
// extras tools/optimize-models.mjs leaves) applied to its vertices, so every part is plain float
// geometry in its own space again, as the web loader makes it (apps/game/src/v2/gfx/assets.ts).
//   node scripts/port/models.mjs [name …]   (default: the slice's models)
import { mkdirSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRONOS_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";

const SRC = "apps/game/public/assets";
const OUT = "godot/assets/models";
const names = process.argv.slice(2).length ? process.argv.slice(2) : ["driftling", "meadow", "tree", "rocks", "flowers", "home", "portal", "clutter", "items", "tools", "butterfly", "farisles", "critters", "bridge", "umbrella"];

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression]).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
mkdirSync(OUT, { recursive: true });

/** Column-major 4×4 times a point (w = 1) or a direction (w = 0). */
const apply = (m, v, w) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * w);

for (const name of names) {
  const doc = await io.read(`${SRC}/${name}.glb`);
  await doc.transform(dequantize());
  // (Meshes may share an attribute, as a kit's three floating gems do: each is moved once.)
  const done = new Set();
  for (const mesh of doc.getRoot().listMeshes()) {
    const d = mesh.getExtras()?.dequant;
    if (!d) continue;
    // Normals take the inverse transpose; the dequantization is a scale and an offset, so the
    // inverse of the scale does it (normalised after).
    const inv = [1 / Math.hypot(d[0], d[1], d[2]), 1 / Math.hypot(d[4], d[5], d[6]), 1 / Math.hypot(d[8], d[9], d[10])];
    for (const prim of mesh.listPrimitives()) {
      for (const [sem, isDir] of [["POSITION", false], ["NORMAL", true]]) {
        const a = prim.getAttribute(sem);
        if (!a || done.has(a)) continue;
        done.add(a);
        const arr = a.getArray();
        for (let i = 0; i < a.getCount(); i++) {
          const v = [arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]];
          let o;
          if (isDir) {
            const s = [v[0] * inv[0] * inv[0], v[1] * inv[1] * inv[1], v[2] * inv[2] * inv[2]];
            o = apply(d, s, 0);
            const l = Math.hypot(o[0], o[1], o[2]) || 1;
            o = o.map((x) => x / l);
          } else o = apply(d, v, 1);
          arr[i * 3] = o[0];
          arr[i * 3 + 1] = o[1];
          arr[i * 3 + 2] = o[2];
        }
        a.setArray(arr);
      }
      // Morph targets would need the same; the kits have none.
    }
    const ex = { ...mesh.getExtras() };
    delete ex.dequant;
    mesh.setExtras(ex);
  }
  for (const b of doc.getRoot().listBuffers()) b.setExtension?.("EXT_meshopt_compression", null);
  doc.getRoot().listExtensionsUsed().forEach((e) => e.dispose());
  await io.write(`${OUT}/${name}.glb`, doc);
  console.log(`${name}.glb`);
}
