/**
 * Deterministic maths: the same answer on every engine and machine. `+ - * /` and `Math.sqrt`
 * are correctly rounded by the standard, so they agree everywhere; `Math.sin`, `Math.cos`,
 * `Math.hypot`, `Math.pow` and `**` are only "implementation-approximated" and may differ in the
 * last bit between browsers. Anything on the way from a written level to the sim uses these.
 */

/** The length of a vector: the square root of the sum of squares, summed left to right. */
export function dhypot(...xs: number[]): number {
  let s = 0;
  for (let k = 0; k < xs.length; k++) s += xs[k]! * xs[k]!;
  return Math.sqrt(s);
}

const TAU = 2 * Math.PI;
const HALF_PI = Math.PI / 2;
// Taylor coefficients of sin up to x^15: on [-π/2, π/2] the error is below 1e-11.
const S3 = -1 / 6, S5 = 1 / 120, S7 = -1 / 5040, S9 = 1 / 362880, S11 = -1 / 39916800, S13 = 1 / 6227020800, S15 = -1 / 1307674368000;

/** Sine by a fixed polynomial after range reduction: good to about 1e-10 for |x| up to 1e4. */
export function dsin(x: number): number {
  if (!Number.isFinite(x)) return NaN;
  // Into [-π, π] …
  let r = x - TAU * Math.round(x / TAU);
  // … then into [-π/2, π/2]: sin(π - r) = sin(r).
  if (r > HALF_PI) r = Math.PI - r;
  else if (r < -HALF_PI) r = -Math.PI - r;
  const r2 = r * r;
  return r * (1 + r2 * (S3 + r2 * (S5 + r2 * (S7 + r2 * (S9 + r2 * (S11 + r2 * (S13 + r2 * S15)))))));
}

/** Cosine, as a shifted `dsin`. */
export function dcos(x: number): number {
  return dsin(x + HALF_PI);
}

/** The integer square root: the largest r with r·r ≤ n (n a non-negative safe integer). */
export function isqrt(n: number): number {
  if (!(n > 0)) return 0;
  let r = Math.floor(Math.sqrt(n));
  // Math.sqrt is correctly rounded, so r is at most one off for huge n: settle it exactly.
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}
