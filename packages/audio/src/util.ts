/** Small deterministic PRNG (mulberry32). */
export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 0x9e3779b9;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  /** Integer in [a, b] inclusive. */
  int(a: number, b: number): number {
    return a + Math.floor(this.next() * (b - a + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)] as T;
  }
}

export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number): number => clamp(Number.isFinite(v) ? v : 0, 0, 1);
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function hashInt(n: number): number {
  let h = (n | 0) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}

export const MAJOR = [0, 2, 4, 5, 7, 9, 11];
export const MINOR = [0, 2, 3, 5, 7, 8, 10];
export const DORIAN = [0, 2, 3, 5, 7, 9, 10];
export const LYDIAN = [0, 2, 4, 6, 7, 9, 11];
export const PENT_MAJOR = [0, 2, 4, 7, 9];
export const PENT_MINOR = [0, 3, 5, 7, 10];
export const KUMOI = [0, 2, 3, 7, 9];

/** Scale index -> midi, where index 0 is `base`. Works for negative indices. */
export function idxToMidi(i: number, scale: readonly number[], base: number): number {
  const n = scale.length;
  const o = Math.floor(i / n);
  const d = i - o * n;
  return base + 12 * o + (scale[d] ?? 0);
}

/** Snap a semitone offset to the nearest major pentatonic step. */
export function snapPentatonic(semis: number): number {
  const o = Math.floor(semis / 12);
  let best = 0;
  let bestD = Infinity;
  for (let oo = o - 1; oo <= o + 1; oo++) {
    for (const s of PENT_MAJOR) {
      const v = oo * 12 + s;
      const d = Math.abs(v - semis);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
  }
  return best;
}

/** The n-th step (0-based) of the major pentatonic scale in semitones. */
export function pentStep(n: number): number {
  return idxToMidi(n, PENT_MAJOR, 0);
}
