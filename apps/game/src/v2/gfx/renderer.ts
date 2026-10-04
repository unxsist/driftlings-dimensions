import { settings } from "../ui/settings";
import { autoQuality } from "./autoQuality";
import { telemetryRenderer } from "../net/telemetry";
import { ACESFilmicToneMapping, AgXToneMapping, PCFShadowMap, SRGBColorSpace, WebGPURenderer } from "three/webgpu";

export interface RendererInfo {
  renderer: WebGPURenderer;
  webgpu: boolean;
}

/** WebGPU first; `?renderer=webgl` forces the WebGL2 fallback (reduced preset). */
export async function createRenderer(canvas: HTMLCanvasElement): Promise<RendererInfo> {
  const forceWebGL = new URLSearchParams(location.search).get("renderer") === "webgl";
  // GPU timestamps for the performance stats (Full, or ?stats / ?perf); off otherwise, as they cost a little.
  const q = new URLSearchParams(location.search);
  const trackTimestamp = settings().graphics.stats === "full" || q.has("stats") || q.has("perf");
  const renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL, powerPreference: "high-performance", trackTimestamp });
  await renderer.init();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = new URLSearchParams(location.search).get("tone") === "aces" ? ACESFilmicToneMapping : AgXToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const webgpu = (renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  (window as unknown as { __backend: string }).__backend = webgpu ? "webgpu" : "webgl";
  autoQuality(webgpu);
  telemetryRenderer(webgpu);
  return { renderer, webgpu };
}
