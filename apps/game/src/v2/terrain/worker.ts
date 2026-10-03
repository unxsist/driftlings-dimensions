/// <reference lib="webworker" />
import { CELL, CELLS_PER_UNIT, CHUNK, DensityField, Mat, SUB, addPlank, carveSphere, cutPlank, deserializeField, meshChunk } from "@driftlings/field";
import { MeshoptSimplifier } from "meshoptimizer/simplifier";

/**
 * Terrain worker: owns a copy of the density field, loaded from the same baked bytes as
 * the simulation, and applies the sim's brush edits with the same integer code, so the
 * mesh always matches the terrain the driftlings walk on.
 */
let field: DensityField | null = null;
/** The other phase's terrain (echo levels): used to mark surfaces both phases share. */
let other: DensityField | null = null;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
/** World y of the rock's top under the land (the island's root rim; from the page). */
let rootTop = -Infinity;

/**
 * The root's rock, wholly under the land, is only ever seen from afar and never carved: its
 * chunks are thinned to about a quarter of their triangles (within 5 cm; their borders kept, so
 * neighbouring chunks still meet).
 */
function thin(ci: number, m: { positions: Float32Array; indices: Uint32Array }) {
  if (!MeshoptSimplifier.supported || m.indices.length < 300) return m.indices;
  const top = (field!.oy + (field!.chunkCoords(ci)[1] + 1) * CHUNK) * CELL;
  if (top > rootTop - 1) return m.indices;
  const [idx] = MeshoptSimplifier.simplify(m.indices, m.positions, 3, Math.floor(m.indices.length / 12) * 3, 0.05, ["LockBorder", "ErrorAbsolute"]);
  return idx;
}

/** Mesh these chunks and send them to the page (as part of full load `load`, if it's one). */
function meshAndPost(chunks: number[], load?: number) {
  const out = [];
  const transfer: Transferable[] = [];
  for (const ci of chunks) {
    // Chunks with no surface near them (deep in the air under the root, or solid rock) give
    // nothing: an empty mesh, without the work.
    const e = field!.quiet(ci) ? null : field!.extract(ci);
    const m = e ? meshChunk(e.d, e.m, e.origin, e.size) : { positions: new Float32Array(0), normals: new Float32Array(0), mats: new Float32Array(0), indices: new Uint32Array(0) };
    m.indices = thin(ci, m);
    // 1 where the other phase has a surface here too; the ghost only paints what differs.
    const shared = new Float32Array(m.positions.length / 3);
    if (other) {
      for (let v = 0; v < shared.length; v++) {
        // Density samples sit at cell centres; look at the 3×3×3 samples around the vertex.
        const cx = Math.floor(m.positions[v * 3]! * CELLS_PER_UNIT - 0.5), cy = Math.floor(m.positions[v * 3 + 1]! * CELLS_PER_UNIT - 0.5) - other.oy, cz = Math.floor(m.positions[v * 3 + 2]! * CELLS_PER_UNIT - 0.5);
        let lo = 127, hi = -127;
        for (let dz = 0; dz <= 2; dz++)
          for (let dy = 0; dy <= 2; dy++)
            for (let dx = 0; dx <= 2; dx++) {
              const d = other.get(cx + dx - (dx === 2 ? 0 : 0), cy + dy, cz + dz);
              if (d < lo) lo = d;
              if (d > hi) hi = d;
            }
        shared[v] = lo <= 0 && hi > 0 ? 1 : 0;
      }
    }
    out.push({ ci, ...m, shared });
    transfer.push(m.positions.buffer, m.normals.buffer, m.mats.buffer, m.indices.buffer, shared.buffer);
  }
  post({ type: "meshes", load, meshes: out, dims: [field!.cx, field!.cy, field!.cz], oy: field!.oy }, transfer);
}

type Brush =
  | { op: "sphere"; x: number; y: number; z: number; r: number; rough: number; smash?: 1 }
  | { op: "plank"; x: number; y: number; z: number; fx: number; fz: number; hl: number; hw: number; hh: number; mat?: number }
  | { op: "cut"; x: number; y: number; z: number; fx: number; fz: number; hl: number; hw: number; hh: number; smash?: 1 };

function applyAll(brushes: Brush[]) {
  applyTo(field!, brushes);
}

/** Brushes come in world cell16 units; a field that starts below y = 0 counts its rows from there. */
function applyTo(f: DensityField, brushes: Brush[]) {
  const dy = f.oy * SUB;
  for (const b of brushes) {
    if (b.op === "sphere") carveSphere(f, b.x, b.y - dy, b.z, b.r, b.rough, b.smash === 1);
    else if (b.op === "cut") cutPlank(f, b.x, b.y - dy, b.z, b.fx, b.fz, b.hl, b.hw, b.hh, b.smash === 1);
    else addPlank(f, b.x, b.y - dy, b.z, b.fx, b.fz, b.hl, b.hw, b.hh, b.mat ?? Mat.WOOD);
  }
}

/** Messages are handled in turn, once the simplifier's ready (it's quick to start). */
let queue: Promise<unknown> = MeshoptSimplifier.ready.catch(() => {});
self.onmessage = (ev: MessageEvent) => {
  queue = queue.then(() => handle(ev.data));
};

function handle(msg: { type: string; [k: string]: any }) { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (msg.type === "load" || msg.type === "meshShare") {
    const t0 = performance.now();
    rootTop = msg.rootTop ?? -Infinity;
    field = deserializeField(new Uint8Array(msg.bytes));
    other = msg.otherBytes ? deserializeField(new Uint8Array(msg.otherBytes)) : null;
    if (other && msg.otherBrushes) applyTo(other, msg.otherBrushes);
    // A rewind reloads the pristine field plus every edit up to the rewind point in one go,
    // so there's no frame of untouched terrain in between.
    if (msg.brushes) applyAll(msg.brushes);
    field.takeDirty();
    const t1 = performance.now();
    // A share of the chunks (the first load is meshed by a few workers at once: terrain.ts), or all.
    const share = msg.share as { index: number; count: number } | undefined;
    meshAndPost(share ? field.allChunks().filter((ci) => ci % share.count === share.index) : field.allChunks(), msg.load);
    // A helper is done (and dropped); the terrain's own worker keeps its field for the edits.
    if (msg.type === "meshShare") post({ type: "shareDone", load: msg.load });
    else post({ type: "baked", load: msg.load, ms: [t1 - t0, performance.now() - t1] });
  } else if (msg.type === "brushes" && field) {
    if (other && msg.otherBrushes) applyTo(other, msg.otherBrushes);
    applyAll(msg.brushes ?? []);
    meshAndPost(field.takeDirty());
  } else if (msg.type === "carve" && field) {
    const s = CELLS_PER_UNIT * SUB;
    const n = carveSphere(field, Math.round(msg.x * s), Math.round(msg.y * s) - field.oy * SUB, Math.round(msg.z * s), Math.round(msg.r * s), 2);
    const dirty = field.takeDirty();
    post({ type: "carved", cells: n, chunks: dirty.length });
    meshAndPost(dirty);
  }
}
