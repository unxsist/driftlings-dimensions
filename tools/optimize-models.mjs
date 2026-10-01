// Compress the game's models (apps/game/public/assets/*.glb): vertex data is quantized (positions
// 14 bits of each mesh's bounds, normals 10, colours and skin weights 8) and Meshopt-compressed,
// about 2.3× smaller. Run after the Blender scripts export (tools/blender/build_all.sh does), or
// on its own:  node tools/optimize-models.mjs [file.glb …]   (already-compressed files are skipped)
//
// Quantization normally moves each mesh's dequantization into its node's transform; the game
// treats part transforms as free to set, so here every node keeps its original transform and the
// dequantization goes in the mesh's extras (`dequant`, a column-major 4×4), which the game's
// loader (apps/game/src/v2/gfx/assets.ts) applies to the geometry right after parsing.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRONOS_EXTENSIONS } from "@gltf-transform/extensions";
import { quantize, reorder } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const DIR = "apps/game/public/assets";
const files = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(DIR).filter((f) => f.endsWith(".glb")).map((f) => join(DIR, f));

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression]).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

// Column-major 4×4 helpers.
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function invert(m) {
  // Gauss-Jordan on a row-major copy.
  const a = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => m[c * 4 + r]));
  const inv = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => (r === c ? 1 : 0)));
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    [inv[c], inv[p]] = [inv[p], inv[c]];
    const d = a[c][c];
    for (let k = 0; k < 4; k++) {
      a[c][k] /= d;
      inv[c][k] /= d;
    }
    for (let r = 0; r < 4; r++) {
      if (r === c) continue;
      const f = a[r][c];
      for (let k = 0; k < 4; k++) {
        a[r][k] -= f * a[c][k];
        inv[r][k] -= f * inv[c][k];
      }
    }
  }
  const o = new Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = inv[r][c];
  return o;
}
const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

function isCompressed(file) {
  const b = readFileSync(file);
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8"));
  return (json.extensionsUsed ?? []).includes("EXT_meshopt_compression");
}

let before = 0, after = 0;
for (const f of files) {
  const size = statSync(f).size;
  if (isCompressed(f)) {
    console.log(`${f}: already compressed (${(size / 1024).toFixed(0)} KB)`);
    continue;
  }
  const doc = await io.read(f);
  const nodes = doc.getRoot().listNodes();
  const original = new Map(nodes.map((n) => [n, [...n.getMatrix()]]));
  await doc.transform(
    reorder({ encoder: MeshoptEncoder, target: "size" }),
    quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8, quantizeWeight: 8, quantizeTexcoord: 12 }),
  );
  for (const n of doc.getRoot().listNodes()) {
    const orig = original.get(n);
    if (!orig) continue;
    const now = n.getMatrix();
    if (same(orig, now)) continue;
    const mesh = n.getMesh();
    if (mesh && !n.getSkin()) mesh.setExtras({ ...mesh.getExtras(), dequant: mul(invert(orig), now) });
    n.setMatrix(orig);
  }
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(f, doc);
  const now = statSync(f).size;
  before += size;
  after += now;
  console.log(`${f}: ${(size / 1024).toFixed(0)} KB → ${(now / 1024).toFixed(0)} KB`);
}
if (before) console.log(`total ${(before / 1048576).toFixed(2)} MB → ${(after / 1048576).toFixed(2)} MB`);
