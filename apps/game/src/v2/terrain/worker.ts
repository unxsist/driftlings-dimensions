/// <reference lib="webworker" />
import { CELLS_PER_UNIT, DensityField, SUB, bake, carveSphere, meshChunk } from "@lr/field";
import { meadowBrook } from "../scenes/meadowBrook";

/**
 * Terrain worker: owns the density field, bakes the scene, meshes chunks with surface nets,
 * and applies carve requests (so digging never stalls the render thread).
 */
let field: DensityField | null = null;

function meshAndPost(chunks: number[]) {
  const out = [];
  const transfer: Transferable[] = [];
  for (const ci of chunks) {
    const e = field!.extract(ci);
    const m = meshChunk(e.d, e.m, e.origin, e.size);
    out.push({ ci, ...m });
    transfer.push(m.positions.buffer, m.normals.buffer, m.mats.buffer, m.indices.buffer);
  }
  (self as unknown as Worker).postMessage({ type: "meshes", meshes: out }, transfer);
}

self.onmessage = (ev: MessageEvent) => {
  const msg = ev.data;
  if (msg.type === "bake") {
    const t0 = performance.now();
    field = bake(meadowBrook);
    const t1 = performance.now();
    meshAndPost(field.allChunks());
    (self as unknown as Worker).postMessage({ type: "baked", ms: [t1 - t0, performance.now() - t1] });
  } else if (msg.type === "carve" && field) {
    const s = CELLS_PER_UNIT * SUB;
    const n = carveSphere(field, Math.round(msg.x * s), Math.round(msg.y * s), Math.round(msg.z * s), Math.round(msg.r * s), 2);
    const dirty = field.takeDirty();
    (self as unknown as Worker).postMessage({ type: "carved", cells: n, chunks: dirty.length });
    meshAndPost(dirty);
  }
};
