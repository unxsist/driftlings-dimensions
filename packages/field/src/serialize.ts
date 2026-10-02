import { gunzipSync, gzipSync } from "fflate";
import { CHUNK, DensityField } from "./field";

/**
 * Baked level terrain as bytes. Levels are authored as float SDFs but shipped as these
 * bytes, so the browser and the server's replay verifier start from identical terrain
 * (float math is not guaranteed identical across JS engines; bytes are).
 *
 * Layout (before gzip): "LRF1", nx, ny, nz (u16 each), then per chunk:
 * tag u8 (0 = uniform: fill i8 + mat u8, 1 = dense: 32768 i8 densities + 32768 u8 materials).
 * A field that starts below y = 0 (a deep island root) is "LRF2": the same, with its first
 * cell row (`oy`, i16) after nz.
 */
export function serializeField(f: DensityField, compress = true): Uint8Array {
  const chunks = f.rawChunks();
  const N = CHUNK * CHUNK * CHUNK;
  const head = f.oy ? 12 : 10;
  let size = head;
  for (const c of chunks) size += c.d ? 1 + N * 2 : 3;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  out.set([76, 82, 70, f.oy ? 50 : 49], 0);
  dv.setUint16(4, f.nx, true);
  dv.setUint16(6, f.ny, true);
  dv.setUint16(8, f.nz, true);
  if (f.oy) dv.setInt16(10, f.oy, true);
  let p = head;
  for (const c of chunks) {
    if (!c.d) {
      out[p++] = 0;
      dv.setInt8(p++, c.fill);
      out[p++] = c.fillMat;
    } else {
      out[p++] = 1;
      out.set(new Uint8Array(c.d.buffer, c.d.byteOffset, N), p);
      p += N;
      out.set(c.m!, p);
      p += N;
    }
  }
  // Gzip for files and the wire; in-memory hand-offs (a worker to the page) skip it.
  return compress ? gzipSync(out, { level: 9 }) : out;
}

export function deserializeField(bytes: Uint8Array): DensityField {
  // Gzipped (files) or raw (from the bake worker).
  const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (raw[0] !== 76 || raw[1] !== 82 || raw[2] !== 70 || (raw[3] !== 49 && raw[3] !== 50)) throw new Error("Not a baked field (bad magic)");
  const v2 = raw[3] === 50;
  const f = new DensityField(dv.getUint16(4, true), dv.getUint16(6, true), dv.getUint16(8, true), v2 ? dv.getInt16(10, true) : 0);
  const N = CHUNK * CHUNK * CHUNK;
  let p = v2 ? 12 : 10;
  const n = f.rawChunks().length;
  for (let i = 0; i < n; i++) {
    const tag = raw[p++];
    if (tag === 0) {
      const fill = dv.getInt8(p++);
      const mat = raw[p++]!;
      f.setRawChunk(i, null, null, fill, mat);
    } else {
      const d = new Int8Array(raw.buffer.slice(raw.byteOffset + p, raw.byteOffset + p + N));
      p += N;
      const m = raw.slice(p, p + N);
      p += N;
      f.setRawChunk(i, d, m, 0, 0);
    }
  }
  f.takeDirty();
  return f;
}
