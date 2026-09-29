import { float, smoothstep } from "three/tsl";

type N = Parameters<typeof smoothstep>[0];

/**
 * smoothstep that also accepts reversed edges (a > b). WGSL's smoothstep is undefined
 * for reversed edges (it returns 0 on Metal), so falloffs must go through this.
 */
export function fade(from: number, to: number, x: N) {
  return from < to ? smoothstep(from, to, x) : float(1).sub(smoothstep(to, from, x));
}
