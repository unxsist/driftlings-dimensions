import { CELL, CHUNK, Mat } from "./field";

export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  /** Per-vertex material weights: soil, stone, wood, sand. */
  mats: Float32Array;
  indices: Uint32Array;
}

/**
 * Surface nets over one extracted chunk (see DensityField.extract): one smooth vertex per
 * surface-crossing cube, quads across every sign-changing edge. Produces soft organic
 * terrain with no blocky artifacts, and shares edges seamlessly with neighbour chunks.
 */
export function meshChunk(d: Int8Array, m: Uint8Array, origin: [number, number, number], S: number): MeshData {
  const idx = (x: number, y: number, z: number) => x + S * (z + S * y);
  const vertAt = new Int32Array(S * S * S).fill(-1);
  const pos: number[] = [], nor: number[] = [], mat: number[] = [], ind: number[] = [];
  const C = S - 1;

  // 1. One vertex per cube with a sign change (cube min corner in [0, CHUNK + 2)).
  for (let y = 0; y < Math.min(CHUNK + 2, C); y++)
    for (let z = 0; z < Math.min(CHUNK + 2, C); z++)
      for (let x = 0; x < Math.min(CHUNK + 2, C); x++) {
        let mask = 0;
        const v: number[] = [];
        for (let k = 0; k < 8; k++) {
          const dx = k & 1, dy = (k >> 2) & 1, dz = (k >> 1) & 1;
          const val = d[idx(x + dx, y + dy, z + dz)]!;
          v.push(val);
          if (val > 0) mask |= 1 << k;
        }
        if (mask === 0 || mask === 255) continue;
        // Average of edge crossings.
        let sx = 0, sy = 0, sz = 0, n = 0;
        const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
        for (const [a, b] of edges) {
          const va = v[a!]!, vb = v[b!]!;
          if ((va > 0) === (vb > 0)) continue;
          const t = va / (va - vb);
          const ax = a! & 1, ay = (a! >> 2) & 1, az = (a! >> 1) & 1;
          const bx = b! & 1, by = (b! >> 2) & 1, bz = (b! >> 1) & 1;
          sx += ax + (bx - ax) * t;
          sy += ay + (by - ay) * t;
          sz += az + (bz - az) * t;
          n++;
        }
        const px = x + sx / n, py = y + sy / n, pz = z + sz / n;
        // Gradient from the cube corners (density rises into solid; the normal points out).
        const gx = v[1]! - v[0]! + v[3]! - v[2]! + v[5]! - v[4]! + v[7]! - v[6]!;
        const gy = v[4]! - v[0]! + v[5]! - v[1]! + v[6]! - v[2]! + v[7]! - v[3]!;
        const gz = v[2]! - v[0]! + v[3]! - v[1]! + v[6]! - v[4]! + v[7]! - v[5]!;
        const gl = Math.hypot(gx, gy, gz) || 1;
        // Material weights from solid corners.
        const w = [0, 0, 0, 0];
        for (let k = 0; k < 8; k++) {
          if (v[k]! <= 0) continue;
          const dx = k & 1, dy = (k >> 2) & 1, dz = (k >> 1) & 1;
          const mm = m[idx(x + dx, y + dy, z + dz)]!;
          // Crumble reads as half stone, half sand: pale cracked sandstone in the shader.
          if (mm === Mat.CRUMBLE) {
            w[1]! += 0.5;
            w[3]! += 0.5;
            continue;
          }
          const ch = mm === Mat.STONE ? 1 : mm === Mat.WOOD ? 2 : mm === Mat.SAND ? 3 : 0;
          w[ch]! += 1;
        }
        const ws = w[0]! + w[1]! + w[2]! + w[3]! || 1;
        vertAt[idx(x, y, z)] = pos.length / 3;
        pos.push((origin[0] + px + 0.5) * CELL, (origin[1] + py + 0.5) * CELL, (origin[2] + pz + 0.5) * CELL);
        nor.push(-gx / gl, -gy / gl, -gz / gl);
        mat.push(w[0]! / ws, w[1]! / ws, w[2]! / ws, w[3]! / ws);
      }

  // 2. Quads across sign-changing edges whose base point belongs to this chunk.
  const quad = (a: number, b: number, c: number, e: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || e < 0) return;
    if (flip) ind.push(a, c, b, b, c, e);
    else ind.push(a, b, c, b, e, c);
  };
  for (let y = 1; y <= CHUNK; y++)
    for (let z = 1; z <= CHUNK; z++)
      for (let x = 1; x <= CHUNK; x++) {
        const p = d[idx(x, y, z)]! > 0;
        if (x + 1 < S && p !== d[idx(x + 1, y, z)]! > 0)
          quad(vertAt[idx(x, y - 1, z - 1)]!, vertAt[idx(x, y, z - 1)]!, vertAt[idx(x, y - 1, z)]!, vertAt[idx(x, y, z)]!, !p);
        if (y + 1 < S && p !== d[idx(x, y + 1, z)]! > 0)
          quad(vertAt[idx(x - 1, y, z - 1)]!, vertAt[idx(x - 1, y, z)]!, vertAt[idx(x, y, z - 1)]!, vertAt[idx(x, y, z)]!, !p);
        if (z + 1 < S && p !== d[idx(x, y, z + 1)]! > 0)
          quad(vertAt[idx(x - 1, y - 1, z)]!, vertAt[idx(x, y - 1, z)]!, vertAt[idx(x - 1, y, z)]!, vertAt[idx(x, y, z)]!, !p);
      }

  return { positions: Float32Array.from(pos), normals: Float32Array.from(nor), mats: Float32Array.from(mat), indices: Uint32Array.from(ind) };
}
