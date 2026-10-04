import { HalfFloatType, RenderPipeline, RenderTarget, Vector2, Vector4, type DirectionalLight, type PerspectiveCamera, type Scene, type WebGPURenderer } from "three/webgpu";
import {
  abs, clamp, colorToDirection, convertToTexture, directionToColor, dot, float, length, luminance, max, min, mix, mrt, normalView, output, pass, renderOutput, sample, screenUV, smoothstep, texture, uniform, vec2, vec3, vec4, velocity,
} from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { gaussianBlur } from "three/addons/tsl/display/GaussianBlurNode.js";
import { godrays } from "three/addons/tsl/display/GodraysNode.js";
import { bilateralBlur } from "three/addons/tsl/display/BilateralBlurNode.js";
import { fxaa } from "three/addons/tsl/display/FXAANode.js";
import { smaa } from "three/addons/tsl/display/SMAANode.js";
import { traa } from "three/addons/tsl/display/TRAANode.js";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { dof } from "three/addons/tsl/display/DepthOfFieldNode.js";
import { sharpen } from "three/addons/tsl/display/SharpenNode.js";
import { fsr1 } from "three/addons/tsl/display/FSR1Node.js";
import { film } from "three/addons/tsl/display/FilmNode.js";

/** Live-tunable look parameters (settings and the world drive these). */
export const look = {
  bloomStrength: uniform(0.75),
  bloomThreshold: uniform(0.85),
  /** The world's own share of the bloom strength (theme.bloom; the player's setting is `bloomStrength`). */
  worldBloom: uniform(1),
  tilt: uniform(1.0),
  tiltBand: uniform(0.13),
  focusY: uniform(0.5),
  godrays: uniform(0.35),
  vibrance: uniform(0.18),
  vignette: uniform(0.55),
  warmth: uniform(0.06),
  contrast: uniform(1.0),
  /** Ambient occlusion strength (when AO is on). */
  aoStrength: uniform(0.75),
  /** Lens depth of field: focus distance (world units, the camera's focus) and blur size. */
  focusDistance: uniform(40),
  focalLength: uniform(18),
  bokeh: uniform(2.5),
  /** Film grain amount. */
  grain: uniform(0.0),
  /** 0 at overview → 1 down among the driftlings; set by the world from the camera zoom. */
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
 * A window onto another little scene, set into the game's picture (the teaching demos in the
 * cards, teach/demoStage.ts): whatever is drawn into `target` shows inside a rounded rectangle
 * on screen. It's mixed in after bloom and depth of field (so nothing smears or blurs into it)
 * and before the grade and tone mapping (so it's coloured exactly like the game). The window may
 * be moved, scaled and turned a little (a card swaying on its ropes): its top-left corner and the
 * inverse of its two edges, in screen UV, give `origin` and `axes`. All of it is uniforms:
 * showing, hiding and moving it never recompiles anything.
 */
export const inset = {
  /** What the window shows: linear HDR colour, as the scene pass makes it. */
  target: new RenderTarget(720, 440, { type: HalfFloatType, samples: 4 }),
  /** The window's top-left corner, in screen UV. */
  origin: uniform(new Vector2()),
  /** Screen UV (from `origin`) → the window's own 0 … 1: the inverse of its edges, by rows. */
  axes: uniform(new Vector4(1, 0, 0, 1)),
  /** The window's size in CSS pixels, and its corners' radius. */
  size: uniform(new Vector2(1, 1)),
  radius: uniform(14),
  /** The rows of the window that show, top and bottom in its own 0 … 1 (a card's fold scrolls the rest away). */
  rows: uniform(new Vector2(-1e4, 1e4)),
  /** 1 while the window shows. */
  on: uniform(0),
  /** 0 … 1: dips the window to the felt's dark between two plays of a demo. */
  fade: uniform(1),
};

export type AAMode ="off" | "fxaa" | "smaa" | "msaa" | "taa";
export interface PostConfig {
  aa: AAMode;
  ao: boolean;
  dof: "tilt" | "lens" | "off";
  godrays: boolean;
  /** 0 … 1 */
  sharpen: number;
  /** Share of the screen's resolution the scene renders at (0.5 … 1). */
  renderScale: number;
  upscaler: "bilinear" | "fsr";
}
export const DEFAULT_POST: PostConfig = { aa: "smaa", ao: false, dof: "tilt", godrays: true, sharpen: 0, renderScale: 1, upscaler: "fsr" };

/**
 * The post chain, rebuilt whenever its shape changes (anti-aliasing mode, AO, depth of field…):
 *   scene (MSAA, or MRT normals/velocity for AO and TAA) → AO → TAA → god rays → soft bloom
 *   → tilt-shift or lens depth of field → grade and vignette → tone map → FXAA/SMAA → sharpen
 *   → film grain.
 */
export class Post {
  readonly pipeline: RenderPipeline;
  private key = "";
  private cfg: PostConfig = { ...DEFAULT_POST };
  private disposables: { dispose(): void }[] = [];

  constructor(private renderer: WebGPURenderer, private scene: Scene, private camera: PerspectiveCamera, private sun: DirectionalLight, private canGodrays: boolean) {
    this.pipeline = new RenderPipeline(renderer);
    this.configure(DEFAULT_POST);
  }

  get config(): PostConfig {
    return this.cfg;
  }

  configure(c: Partial<PostConfig>) {
    this.cfg = { ...this.cfg, ...c };
    // Only the chain's shape needs a rebuild: sharpness and render scale change in place (the
    // upscaler only matters below full resolution).
    const k = JSON.stringify({ ...this.cfg, sharpen: this.cfg.sharpen > 0, renderScale: this.cfg.renderScale < 0.999, upscaler: this.cfg.renderScale < 0.999 ? this.cfg.upscaler : "" });
    if (k === this.key) {
      this.sharpness.value = this.cfg.sharpen;
      this.scenePass?.setResolutionScale(this.cfg.renderScale);
      return;
    }
    this.key = k;
    this.build();
  }

  private sharpness = uniform(0);
  private scenePass: ReturnType<typeof pass> | null = null;

  private build() {
    for (const d of this.disposables) {
      try {
        d.dispose();
      } catch {
        /* already gone */
      }
    }
    this.disposables = [];
    const c = this.cfg, keep = <T>(n: T) => (this.disposables.push(n as unknown as { dispose(): void }), n);
    const stage = new URLSearchParams(location.search).get("stage");
    const needMRT = c.ao || c.aa === "taa";
    const scenePass = keep(pass(this.scene, this.camera, c.aa === "msaa" ? { samples: 4 } : {}));
    this.scenePass = scenePass;
    scenePass.setResolutionScale(c.renderScale);
    if (needMRT) {
      scenePass.setMRT(mrt({ output, ...(c.ao ? { normal: directionToColor(normalView) } : {}), ...(c.aa === "taa" ? { velocity } : {}) }));
    }
    const color = scenePass.getTextureNode("output");
    const depth = scenePass.getTextureNode("depth");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let lit: any = color;
    if (c.ao) {
      const normalTex = scenePass.getTextureNode("normal");
      const normal = sample((uv) => colorToDirection(normalTex.sample(uv)));
      const aoPass = keep(ao(depth, normal, this.camera));
      aoPass.resolutionScale = 0.5;
      const occ = aoPass.getTextureNode().r;
      lit = vec4(color.rgb.mul(mix(float(1), occ, look.aoStrength)), color.a);
    }
    if (c.aa === "taa") lit = keep(traa(lit, depth, scenePass.getTextureNode("velocity"), this.camera));
    if (c.godrays && this.canGodrays) {
      // Light shafts: in-scattering from the shadowed sun, added softly on top of the scene.
      const rays = keep(godrays(depth, this.camera, this.sun));
      // Shafts are soft (and blurred after): march them at half the *CSS* resolution, so a
      // retina screen doesn't pay 4× for the same light.
      rays.resolutionScale = Math.max(0.25, 0.5 / this.renderer.getPixelRatio());
      rays.density.value = 0.35;
      rays.maxDensity.value = 0.6;
      rays.distanceAttenuation.value = 1.2;
      // Blur the shafts' own small texture, in steps of one screen pixel (the footprint a
      // full-resolution blur had). Handed the node itself, the blur copied it into a texture at the
      // screen's full resolution and blurred that (two full-retina passes, ~2 ms a frame), and the
      // copy can't take the blur's horizontal pass back (the console's "rtt()" error every frame),
      // so only the vertical one ever showed.
      const shafts = keep(bilateralBlur(rays.getTextureNode(), float(rays.resolutionScale))).getTextureNode();
      lit = lit.add(vec4(vec3(1.0, 0.78, 0.5).mul(shafts.r.mul(look.godrays).mul(float(1).sub(look.close.mul(0.6))).mul(0.55)), 0));
    }
    // What blooms: the scene, minus any invalid or absurd pixel. With MSAA a stray sample now and
    // then resolves to NaN/∞ or a huge value, and bloom would spread that one pixel into a big
    // blob flashing for a frame. (NaN fails every comparison, so it lands on 0 here.)
    const bloomIn = vec4(luminance(lit.rgb).lessThan(1e4).select(lit.rgb.min(vec3(32)), vec3(0)), 1);
    const glow = keep(bloom(bloomIn, 1, 0.85, 0.6));
    // Close up, bright sky fills the frame and heavy bloom would veil everything: ease it off.
    glow.strength = look.bloomStrength.mul(look.worldBloom).mul(float(1).sub(look.close.mul(0.7))) as never;
    glow.threshold = look.bloomThreshold.add(look.close.mul(0.2)) as never;
    const withBloom = convertToTexture(lit.add(glow));

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let focused: any = withBloom;
    if (c.dof === "tilt") {
      // Tilt-shift: a sharp band around focusY, two blur levels outside it (the miniature look).
      const soft = keep(gaussianBlur(withBloom, vec2(1, 1), 3));
      // The heavy one at half resolution, in half steps: the same blur on screen (41 taps a pixel
      // and pass), for a quarter of the pixels.
      const heavy = keep(gaussianBlur(withBloom, vec2(0.5, 0.5), 9, { resolutionScale: 0.5 }));
      const dist = abs(screenUV.y.sub(look.focusY));
      const m1 = smoothstep(look.tiltBand, look.tiltBand.add(0.12), dist).mul(look.tilt);
      const m2 = smoothstep(look.tiltBand.add(0.1), look.tiltBand.add(0.38), dist).mul(look.tilt);
      focused = mix(mix(withBloom, soft, m1), heavy, m2);
    } else if (c.dof === "lens") {
      focused = keep(dof(withBloom, scenePass.getViewZNode(), look.focusDistance, look.focalLength, look.bokeh.mul(look.tilt)));
    }

    // The inset window (the teaching demos), set in before the grade.
    {
      const d = screenUV.sub(inset.origin);
      const luv = vec2(dot(d, inset.axes.xy), dot(d, inset.axes.zw));
      const q = abs(luv.sub(0.5).mul(inset.size)).sub(inset.size.mul(0.5)).add(inset.radius);
      const edge = length(max(q, vec2(0))).add(min(max(q.x, q.y), 0)).sub(inset.radius);
      const rows = clamp(luv.y.sub(inset.rows.x).mul(inset.size.y).add(0.5), 0, 1).mul(clamp(inset.rows.y.sub(luv.y).mul(inset.size.y).add(0.5), 0, 1));
      const inside = clamp(float(0.5).sub(edge), 0, 1).mul(rows).mul(inset.on);
      const shown = mix(vec3(0.026, 0.016, 0.04), texture(inset.target.texture, luv).rgb, inset.fade);
      focused = vec4(mix(focused.rgb, shown, inside), 1);
    }

    // Grade: vibrance, contrast and warmth, then a soft vignette.
    const rgb = focused.rgb;
    const l = luminance(rgb);
    const sat = mix(vec3(l), rgb, float(1).add(look.vibrance));
    const contrasted = sat.sub(0.18).mul(look.contrast).add(0.18).max(0);
    let warm = contrasted.mul(vec3(float(1).add(look.warmth), 1, float(1).sub(look.warmth)));
    const echoTone = mix(vec3(l), rgb, 0.72).mul(vec3(0.86, 0.88, 1.12)).add(vec3(0.03, 0.02, 0.07));
    warm = mix(warm, echoTone, look.echo) as never;
    const v = length(screenUV.sub(0.5).mul(vec2(1.2, 1)));
    const vig = smoothstep(0.35, 0.95, v).mul(look.vignette);
    const graded = vec4(warm.mul(float(1).sub(vig)), 1);

    // Tone map here (so FXAA/SMAA/sharpening see display colours), then the finishing passes.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let out: any = renderOutput(graded);
    if (c.renderScale < 0.999 && c.upscaler === "fsr") out = keep(fsr1(out, 0.2));
    if (c.aa === "fxaa") out = keep(fxaa(out));
    if (c.aa === "smaa") out = keep(smaa(out));
    if (c.sharpen > 0) {
      this.sharpness.value = c.sharpen;
      out = keep(sharpen(out, this.sharpness));
    }
    out = film(out, look.grain);
    this.pipeline.outputColorTransform = false;
    this.pipeline.outputNode = stage === "raw" ? renderOutput(color) : stage === "lit" ? renderOutput(lit) : stage === "bloom" ? renderOutput(withBloom) : out;
    this.pipeline.needsUpdate = true;
  }

  render() {
    this.pipeline.render();
  }
}

/** The old entry point: a post chain with the default configuration. */
export function buildPipeline(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, sun: DirectionalLight, opts: { godrays: boolean }) {
  return new Post(renderer, scene, camera, sun, opts.godrays);
}
