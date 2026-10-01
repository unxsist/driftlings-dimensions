import type { PathLevel } from "./types";

/**
 * The sim's version. Bump it whenever a change could make the same level and inputs play out
 * differently (rules, speeds, the order things happen in, scoring): old replays then no longer
 * verify, and servers know to set them aside rather than call them cheats.
 */
export const SIM_VERSION = 1;

/** Fields of a level that only label it: they never change how it plays. */
const PRESENTATION = new Set(["id", "name", "hint"]);

/**
 * A level's gameplay fingerprint: 16 hex digits (two 32-bit FNV-1a passes with different seeds)
 * over a canonical serialisation of everything in the compiled level that affects the sim:
 * nodes, edges (points, lengths, kinds, flags, drops, crossings, switches, power), defaults,
 * the entrance, collectibles, counts, skills, timings, stars and the light graph. Names and
 * hints are left out, so renaming a level keeps its fingerprint; moving a path point does not.
 *
 * Keys are visited in sorted order and `undefined` fields are skipped, so the fingerprint only
 * depends on the level's content, never on how the object was built.
 */
export function fingerprint(level: PathLevel): string {
  const fp = new Fnv2();
  const top = level as unknown as Record<string, unknown>;
  for (const k of Object.keys(top).sort()) {
    if (PRESENTATION.has(k) || top[k] === undefined) continue;
    fp.str(k);
    fp.value(top[k]);
  }
  return hex(fp.h1) + hex(fp.h2);
}

const hex = (h: number) => (h >>> 0).toString(16).padStart(8, "0");

/** Two FNV-1a hashes side by side, fed one byte at a time. */
class Fnv2 {
  h1 = 0x811c9dc5;
  h2 = 0x6c62272e;
  private f64 = new DataView(new ArrayBuffer(8));
  byte(b: number) {
    this.h1 = Math.imul(this.h1 ^ (b & 0xff), 0x01000193);
    // The second pass offsets each byte and stirs after each step, so the halves differ.
    this.h2 = Math.imul(this.h2 ^ ((b + 0x5bd1) & 0xff), 0x01000193) ^ 0x2f;
  }
  u32(v: number) {
    this.byte(v);
    this.byte(v >>> 8);
    this.byte(v >>> 16);
    this.byte(v >>> 24);
  }
  /** A tag byte says what follows, so different shapes can't collide by accident. */
  num(v: number) {
    if (Number.isInteger(v) && v >= -0x80000000 && v <= 0x7fffffff) {
      this.byte(1);
      this.u32(v | 0);
    } else {
      this.byte(2);
      this.f64.setFloat64(0, v);
      for (let k = 0; k < 8; k++) this.byte(this.f64.getUint8(k));
    }
  }
  str(s: string) {
    this.byte(3);
    this.u32(s.length);
    for (let k = 0; k < s.length; k++) this.u32(s.charCodeAt(k));
  }
  value(v: unknown) {
    if (v === null || v === undefined) this.byte(0);
    else if (typeof v === "number") this.num(v);
    else if (typeof v === "string") this.str(v);
    else if (typeof v === "boolean") this.byte(v ? 5 : 4);
    else if (Array.isArray(v) || ArrayBuffer.isView(v)) {
      const a = v as ArrayLike<unknown>;
      this.byte(6);
      this.u32(a.length);
      for (let k = 0; k < a.length; k++) this.value(a[k]);
    } else if (typeof v === "object") {
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort();
      this.byte(7);
      this.u32(keys.length);
      for (const k of keys) {
        this.str(k);
        this.value(o[k]);
      }
    } else this.byte(8);
  }
}
