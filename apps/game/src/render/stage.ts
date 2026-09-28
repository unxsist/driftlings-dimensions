import { HalfFloatType, NoToneMapping, PCFShadowMap, PMREMGenerator, SRGBColorSpace, WebGLRenderer, type Camera, type Scene, type Texture } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  BloomEffect, BrightnessContrastEffect, EffectComposer, EffectPass, HueSaturationEffect, KernelSize, NoiseEffect, RenderPass,
  SMAAEffect, TiltShiftEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect, BlendFunction,
} from "postprocessing";
import { N8AOPostPass } from "n8ao";

export type Quality = "high" | "medium" | "low";

export interface PostLook {
  saturation: number;
  contrast: number;
  vignette: number;
  bloom: number;
  grain: number;
}

/** A thing the stage can render: the level diorama, the constellation, the title. */
export interface View {
  scene: Scene;
  camera: Camera;
  look: PostLook;
  update(dt: number, t: number): void;
  /** Where the tilt-shift band should sit (−0.5..0.5 screen offset) and how wide (0..1). */
  focus?(): { offset: number; area: number };
  dispose?(): void;
}

export class Stage {
  readonly renderer: WebGLRenderer;
  private composer: EffectComposer;
  private view: View | null = null;
  private tilt: TiltShiftEffect | null = null;
  private ao: N8AOPostPass | null = null;
  private last = performance.now();
  private t = 0;
  quality: Quality = "high";
  dof = 0.6;
  private maxRatio = Math.min(window.devicePixelRatio, 2);
  private ratio = this.maxRatio;
  private frameAvg = 16;
  private slowFor = 0;
  onFrame: (dt: number) => void = () => {};
  fps = 60;
  private env: Texture | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setPixelRatio(this.ratio);
    this.composer = new EffectComposer(this.renderer, { frameBufferType: HalfFloatType });
    window.addEventListener("resize", () => this.resize());
    this.resize();
    const loop = () => {
      requestAnimationFrame(loop);
      this.frame();
    };
    requestAnimationFrame(loop);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.maxRatio = Math.min(window.devicePixelRatio, q === "high" ? 2 : q === "medium" ? 1.5 : 1);
    this.ratio = this.maxRatio;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.shadowMap.enabled = q !== "low";
    if (this.view) this.setView(this.view);
  }

  setView(v: View) {
    if (this.view && this.view !== v) this.view.dispose?.();
    this.view = v;
    // A soft studio environment so metals and glossy toys have something to reflect.
    if (!v.scene.environment) {
      if (!this.env) this.env = new PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
      v.scene.environment = this.env;
      v.scene.environmentIntensity = 0.35;
    }
    this.composer.removeAllPasses();
    const { scene, camera, look } = v;
    this.composer.addPass(new RenderPass(scene, camera));
    const w = this.renderer.domElement.width, h = this.renderer.domElement.height;
    this.ao = null;
    if (this.quality !== "low") {
      const ao = new N8AOPostPass(scene, camera, w, h);
      ao.configuration.aoRadius = 1.6;
      ao.configuration.distanceFalloff = 0.8;
      ao.configuration.intensity = 2.2;
      ao.configuration.color.set("#5a4a7a");
      ao.configuration.halfRes = this.quality === "medium";
      ao.configuration.gammaCorrection = false;
      this.composer.addPass(ao);
      this.ao = ao;
    }
    this.tilt = null;
    if (this.quality !== "low" && this.dof > 0.02) {
      this.tilt = new TiltShiftEffect({ focusArea: 0.6, feather: 0.5, kernelSize: KernelSize.SMALL, resolutionScale: 0.5 });
      this.composer.addPass(new EffectPass(camera, this.tilt));
    }
    const bloom = new BloomEffect({ intensity: look.bloom, luminanceThreshold: 0.72, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.7 });
    this.composer.addPass(new EffectPass(camera, bloom));
    const grade = [
      new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }),
      new HueSaturationEffect({ saturation: look.saturation }),
      new BrightnessContrastEffect({ contrast: look.contrast }),
      new VignetteEffect({ darkness: look.vignette, offset: 0.32 }),
      new NoiseEffect({ blendFunction: BlendFunction.SOFT_LIGHT, premultiply: false }),
    ];
    (grade[4] as NoiseEffect).blendMode.opacity.value = look.grain;
    this.composer.addPass(new EffectPass(camera, ...grade));
    if (this.quality !== "low") this.composer.addPass(new EffectPass(camera, new SMAAEffect()));
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    const cam = this.view?.camera as { aspect?: number; updateProjectionMatrix?: () => void } | undefined;
    if (cam?.aspect !== undefined) {
      cam.aspect = w / h;
      cam.updateProjectionMatrix?.();
    }
  }

  private frame() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.t += dt;
    this.onFrame(dt);
    if (!this.view) return;
    this.view.update(dt, this.t);
    if (this.tilt && this.view.focus) {
      const f = this.view.focus();
      const k = 1 - Math.exp(-dt * 4);
      this.tilt.offset += (f.offset - this.tilt.offset) * k;
      const area = 0.45 + (1 - this.dof) * 0.9 + f.area * 0.3;
      this.tilt.focusArea += (area - this.tilt.focusArea) * k;
    }
    this.composer.render(dt);
    this.adapt(dt);
  }

  /** Dynamic resolution: keep ~60 fps on integrated GPUs by trading pixels, never effects mid-play. */
  private adapt(dt: number) {
    this.frameAvg = this.frameAvg * 0.95 + dt * 1000 * 0.05;
    this.fps = Math.round(1000 / this.frameAvg);
    if (this.frameAvg > 20) this.slowFor += dt;
    else if (this.frameAvg < 13) this.slowFor -= dt;
    else this.slowFor *= 0.98;
    if (this.slowFor > 1.5 && this.ratio > 0.6) {
      this.ratio = Math.max(0.6, this.ratio - 0.15);
      this.slowFor = 0;
      this.renderer.setPixelRatio(this.ratio);
      this.resize();
    } else if (this.slowFor < -4 && this.ratio < this.maxRatio) {
      this.ratio = Math.min(this.maxRatio, this.ratio + 0.1);
      this.slowFor = 0;
      this.renderer.setPixelRatio(this.ratio);
      this.resize();
    }
  }

  /** Photo mode export: render a frame and grab it as a PNG blob before the buffer is cleared. */
  capture(): Promise<Blob | null> {
    if (this.view) this.composer.render(0);
    return new Promise((res) => this.renderer.domElement.toBlob((b) => res(b), "image/png"));
  }
}

export type { Scene };
