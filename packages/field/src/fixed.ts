import { SIN_Q14 } from "./trigTable";

/** Fixed point: 1 world unit (one driftling height) = 1024. */
export const Q = 10;
export const ONE = 1 << Q;
export const ANGLES = 4096;

export function isin(a: number): number {
  return SIN_Q14[a & (ANGLES - 1)]!;
}

export function icos(a: number): number {
  return SIN_Q14[(a + 1024) & (ANGLES - 1)]!;
}

/** Integer square root (floor). Deterministic on every engine. */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  let x = n;
  let y = (x + 1) >> 1;
  // Newton iterations on integers; values stay < 2^31 for our ranges.
  if (n > 0x3fffffff) {
    x = Math.floor(n);
    y = Math.floor((x + 1) / 2);
    while (y < x) {
      x = y;
      y = Math.floor((x + Math.floor(n / x)) / 2);
    }
    return x;
  }
  while (y < x) {
    x = y;
    y = (x + ((n / x) | 0)) >> 1;
  }
  return x;
}

/** Q10 multiply. */
export function qmul(a: number, b: number): number {
  return Math.trunc((a * b) / ONE);
}

export function toQ(v: number): number {
  return Math.round(v * ONE);
}

export function fromQ(v: number): number {
  return v / ONE;
}
