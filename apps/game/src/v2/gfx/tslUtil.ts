import { float, smoothstep } from "three/tsl";
import type { Node, NodeMaterial } from "three/webgpu";

type N = Parameters<typeof smoothstep>[0];

/**
 * smoothstep that also accepts reversed edges (a > b). WGSL's smoothstep is undefined
 * for reversed edges (it returns 0 on Metal), so falloffs must go through this.
 */
export function fade(from: number, to: number, x: N) {
  return from < to ? smoothstep(from, to, x) : float(1).sub(smoothstep(to, from, x));
}

/**
 * Cut a material's surface out where its opacity is `threshold` or less (as `alphaTest` does),
 * and in the shadows only where `shadowMask` (if given) is false.
 *
 * Never use `material.alphaTest` for this: three's shadow pass copies every caster's `alphaTest`
 * onto its one shared depth material, and crossing between zero and not bumps that material's
 * version, so every shadow caster drawn after it works out its whole material cache key again,
 * every frame (a millisecond or more of the CPU's frame). A threshold node leaves `alphaTest` at 0.
 */
export function cutOut(m: NodeMaterial, threshold: number, shadowMask?: Node) {
  m.alphaTestNode = float(threshold);
  if (shadowMask) m.maskShadowNode = shadowMask;
}
