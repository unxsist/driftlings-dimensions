import type { Level } from "./types";

/**
 * Run-length encoding for voxel arrays: "count:value" pairs joined by commas.
 * Levels are mostly air, so this keeps JSON levels and UGC uploads tiny.
 */
export function rleEncode(a: Uint8Array): string {
  const out: string[] = [];
  let i = 0;
  while (i < a.length) {
    const v = a[i]!;
    let n = 1;
    while (i + n < a.length && a[i + n] === v) n++;
    out.push(n === 1 ? `${v}` : `${n}:${v}`);
    i += n;
  }
  return out.join(",");
}

export function rleDecode(s: string, length: number): Uint8Array {
  const a = new Uint8Array(length);
  let i = 0;
  if (!s) return a;
  for (const part of s.split(",")) {
    const k = part.indexOf(":");
    const n = k < 0 ? 1 : Number(part.slice(0, k));
    const v = Number(k < 0 ? part : part.slice(k + 1));
    a.fill(v, i, i + n);
    i += n;
  }
  if (i !== length) throw new Error(`RLE length mismatch: ${i} != ${length}`);
  return a;
}

export type LevelJSON = Omit<Level, "mat" | "phase"> & { mat: string; phase?: string };

export function levelToJSON(l: Level): LevelJSON {
  const { mat, phase, ...rest } = l;
  return { ...rest, mat: rleEncode(mat), ...(phase ? { phase: rleEncode(phase) } : {}) };
}

export function levelFromJSON(j: LevelJSON): Level {
  const n = j.size[0] * j.size[1] * j.size[2];
  const { mat, phase, ...rest } = j;
  return { ...rest, mat: rleDecode(mat, n), ...(phase ? { phase: rleDecode(phase, n) } : {}) };
}
