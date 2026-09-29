import { RenderPipeline, type DirectionalLight, type PerspectiveCamera, type Scene, type WebGPURenderer } from "three/webgpu";
import { abs, convertToTexture, float, length, mix, pass, screenUV, smoothstep, uniform, vec2, vec3, vec4, luminance } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { gaussianBlur } from "three/addons/tsl/display/GaussianBlurNode.js";
import { godrays } from "three/addons/tsl/display/GodraysNode.js";
import { bilateralBlur } from "three/addons/tsl/display/BilateralBlurNode.js";

/** Live-tunable look parameters (driven by the debug panel). */
export const look = {
  bloomStrength: uniform(0.75),
  bloomThreshold: uniform(0.85),
  tilt: uniform(1.0),
  tiltBand: uniform(0.13),
  focusY: uniform(0.5),
  godrays: uniform(0.35),
  vibrance: uniform(0.18),
  vignette: uniform(0.55),
  warmth: uniform(0.06),
  /** 0 at overview → 1 down among the lemmings; set by the world from the camera zoom. */
  close: uniform(0),
  /** 0 today → 1 viewing the echo: the grade turns to a cool violet watercolor. */
  echo: uniform(0),
};

// URL overrides for fast look iteration, e.g. ?godrays=0.2&bloomStrength=1.2
for (const [k, v] of new URLSearchParams(location.search)) {
  const u = (look as Record<string, { value: number }>)[k];
  if (u) u.value = Number(v);
}

/**
 * The post chain: scene → god rays (depth-aware) → heavy soft bloom → strong tilt-shift
 * (two blur levels mixed by a screen band around the focus) → grade → vignette.
 */
export function buildPipeline(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, sun: DirectionalLight, opts: { godrays: boolean }) {
  const pipeline = new RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const color = scenePass.getTextureNode("output");
  const depth = scenePass.getTextureNode("depth");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let lit: any = color;
  if (opts.godrays) {
    // Light shafts: in-scattering from the shadowed sun, added softly on top of the scene.
    const rays = godrays(depth, camera, sun);
    rays.density.value = 0.35;
    rays.maxDensity.value = 0.6;
    rays.distanceAttenuation.value = 1.2;
    const shafts = bilateralBlur(rays).getTextureNode();
    lit = color.add(vec4(vec3(1.0, 0.78, 0.5).mul(shafts.r.mul(look.godrays).mul(float(1).sub(look.close.mul(0.6))).mul(0.55)), 0));
  }

  const glow = bloom(lit, 1, 0.85, 0.6);
  // Close up, bright sky fills the frame and heavy bloom would veil everything: ease it off.
  glow.strength = look.bloomStrength.mul(float(1).sub(look.close.mul(0.7))) as never;
  glow.threshold = look.bloomThreshold.add(look.close.mul(0.2)) as never;
  const withBloom = convertToTexture(lit.add(glow));

  // Tilt-shift: sharp band around focusY, two blur levels outside it.
  const soft = gaussianBlur(withBloom, vec2(1, 1), 3);
  const heavy = gaussianBlur(withBloom, vec2(1, 1), 9);
  const dist = abs(screenUV.y.sub(look.focusY));
  const m1 = smoothstep(look.tiltBand, look.tiltBand.add(0.12), dist).mul(look.tilt);
  const m2 = smoothstep(look.tiltBand.add(0.1), look.tiltBand.add(0.38), dist).mul(look.tilt);
  const tilted = mix(mix(withBloom, soft, m1), heavy, m2);

  // Grade: gentle vibrance and warmth, then a soft vignette.
  const rgb = tilted.rgb;
  const l = luminance(rgb);
  const sat = mix(vec3(l), rgb, float(1).add(look.vibrance));
  let warm = sat.mul(vec3(float(1).add(look.warmth), 1, float(1).sub(look.warmth)));
  // The echo: desaturated, cooled toward violet, lifted like pigment on paper.
  const echoTone = mix(vec3(l), rgb, 0.72).mul(vec3(0.86, 0.88, 1.12)).add(vec3(0.03, 0.02, 0.07));
  warm = mix(warm, echoTone, look.echo) as never;
  const v = length(screenUV.sub(0.5).mul(vec2(1.2, 1)));
  const vig = smoothstep(0.35, 0.95, v).mul(look.vignette);
  const stage = new URLSearchParams(location.search).get("stage");
  pipeline.outputNode = stage === "raw" ? color : stage === "lit" ? lit : stage === "bloom" ? withBloom : stage === "tilt" ? tilted : vec4(warm.mul(float(1).sub(vig)), 1);
  return pipeline;
}
