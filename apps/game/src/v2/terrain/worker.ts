/// <reference lib="webworker" />
import { CELLS_PER_UNIT, DensityField, Mat, SUB, addPlank, carveSphere, cutPlank, deserializeField, meshChunk } from "@lr/field";

/**
 * Terrain worker: owns a copy of the density field, loaded from the same baked bytes as
 * the simulation, and applies the sim's brush edits with the same integer code, so the
 * mesh always matches the terrain the lemmings walk on.
 */
let field: DensityField | null = null;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

function meshAndPost(chunks: number[]) {
  const out = [];
  const transfer: Transferable[] = [];
  for (const ci of chunks) {
    const e = field!.extract(ci);
    const m = meshChunk(e.d, e.m, e.origin, e.size);
    out.push({ ci, ...m });
    transfer.push(m.positions.buffer, m.normals.buffer, m.mats.buffer, m.indices.buffer);
  }
  post({ type: "meshes", meshes: out }, transfer);
}

type Brush =
  | { op: "sphere"; x: number; y: number; z: number; r: number; rough: number; smash?: 1 }
  | { op: "plank"; x: number; y: number; z: number; fx: number; fz: number; hl: number; hw: number; hh: number; mat?: number }
  | { op: "cut"; x: number; y: number; z: number; fx: number; fz: number; hl: number; hw: number; hh: number; smash?: 1 };

function applyAll(brushes: Brush[]) {
  for (const b of brushes) {
    if (b.op === "sphere") carveSphere(field!, b.x, b.y, b.z, b.r, b.rough, b.smash === 1);
    else if (b.op === "cut") cutPlank(field!, b.x, b.y, b.z, b.fx, b.fz, b.hl, b.hw, b.hh, b.smash === 1);
    else addPlank(field!, b.x, b.y, b.z, b.fx, b.fz, b.hl, b.hw, b.hh, b.mat ?? Mat.WOOD);
  }
}

self.onmessage = (ev: MessageEvent) => {
  const msg = ev.data;
  if (msg.type === "load") {
    const t0 = performance.now();
    field = deserializeField(new Uint8Array(msg.bytes));
    // A rewind reloads the pristine field plus every edit up to the rewind point in one go,
    // so there's no frame of untouched terrain in between.
    if (msg.brushes) applyAll(msg.brushes);
    field.takeDirty();
    const t1 = performance.now();
    meshAndPost(field.allChunks());
    post({ type: "baked", ms: [t1 - t0, performance.now() - t1] });
  } else if (msg.type === "brushes" && field) {
    applyAll(msg.brushes);
    meshAndPost(field.takeDirty());
  } else if (msg.type === "carve" && field) {
    const s = CELLS_PER_UNIT * SUB;
    const n = carveSphere(field, Math.round(msg.x * s), Math.round(msg.y * s), Math.round(msg.z * s), Math.round(msg.r * s), 2);
    const dirty = field.takeDirty();
    post({ type: "carved", cells: n, chunks: dirty.length });
    meshAndPost(dirty);
  }
};
