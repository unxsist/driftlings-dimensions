import { BufferAttribute, Matrix4, type BufferGeometry, type Mesh, type Object3D } from "three/webgpu";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

/**
 * Models, fetched once each and in parallel: `preload()` starts a page's downloads as early as
 * possible, and `loadModel()` parses a fresh copy from the downloaded bytes (callers change
 * materials on what they get, so they never share one parsed scene). Byte progress feeds the
 * loading bar (ui/loading.ts). Models may be Meshopt-compressed (tools/optimize-models.mjs).
 */
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const bytes = new Map<string, Promise<ArrayBuffer>>();
const progress = new Map<string, { loaded: number; total: number }>();
const listeners = new Set<(loaded: number, total: number) => void>();

function report() {
  let loaded = 0, total = 0;
  for (const p of progress.values()) {
    loaded += p.loaded;
    total += Math.max(p.total, p.loaded);
  }
  for (const l of listeners) l(loaded, total);
}

async function download(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const total = Number(res.headers.get("content-length") ?? 0);
  const entry = { loaded: 0, total };
  progress.set(url, entry);
  if (!res.body) {
    const buf = await res.arrayBuffer();
    entry.loaded = buf.byteLength;
    report();
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    entry.loaded += value.byteLength;
    report();
  }
  const out = new Uint8Array(entry.loaded);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  entry.total = entry.loaded;
  report();
  return out.buffer;
}

/** The bytes of a model (downloaded once per page). */
export function fetchModel(url: string): Promise<ArrayBuffer> {
  let p = bytes.get(url);
  if (!p) {
    p = download(url);
    bytes.set(url, p);
  }
  return p;
}

/** Start downloading these models now (they're parsed later, when asked for). */
export function preload(urls: string[]) {
  for (const u of urls) void fetchModel(u).catch(() => {});
}

/** A freshly parsed copy of a model. */
export async function loadModel(url: string): Promise<GLTF> {
  const data = await fetchModel(url);
  const gltf = await loader.parseAsync(data, url.slice(0, url.lastIndexOf("/") + 1));
  dequantize(gltf.scene);
  return gltf;
}

/**
 * Widen quantized vertex data (positions, normals, uvs stored as normalized integers) to floats.
 */
export function floats(g: BufferGeometry): BufferGeometry {
  for (const name of ["position", "normal", "tangent", "uv"]) {
    const a = g.getAttribute(name) as (BufferAttribute & { isInterleavedBufferAttribute?: boolean; data?: { array: ArrayLike<number>; stride: number }; offset?: number }) | undefined;
    if (!a) continue;
    // Quantized attributes may be interleaved (padded to 4 components): read with stride/offset.
    const inter = a.isInterleavedBufferAttribute === true;
    const src = (inter ? a.data!.array : a.array) as ArrayLike<number>;
    if (src instanceof Float32Array && !inter) continue;
    const stride = inter ? a.data!.stride : a.itemSize, off = inter ? a.offset! : 0, size = a.itemSize, n = a.count;
    const out = new Float32Array(n * size);
    // Normalized integers: v / max, clamped at -1 (glTF's rule); floats and plain integers as they are.
    const max = !a.normalized ? 1 : src instanceof Int8Array ? 127 : src instanceof Uint8Array ? 255 : src instanceof Int16Array ? 32767 : src instanceof Uint16Array ? 65535 : 1;
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) out[i * size + k] = Math.max(-1, src[i * stride + off + k]! / max);
    g.setAttribute(name, new BufferAttribute(out, size));
  }
  return g;
}

/**
 * Models compressed by tools/optimize-models.mjs keep their nodes' transforms and carry each
 * mesh's dequantization in its extras: apply it to the geometry, so every part is plain float
 * geometry in its own space again (and code that places parts can set transforms freely).
 */
function dequantize(root: Object3D) {
  const done = new Set<BufferGeometry>();
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    // A one-primitive mesh carries the extras itself; a multi-primitive one, its group.
    const d = (m.userData.dequant ?? m.parent?.userData.dequant) as number[] | undefined;
    if (!d || done.has(m.geometry)) return;
    done.add(m.geometry);
    floats(m.geometry).applyMatrix4(new Matrix4().fromArray(d));
    m.geometry.computeBoundingSphere();
    m.geometry.computeBoundingBox();
  });
}

/** Follow the model downloads' progress (bytes loaded, bytes expected so far). */
export function onModelProgress(f: (loaded: number, total: number) => void): () => void {
  listeners.add(f);
  report();
  return () => listeners.delete(f);
}
