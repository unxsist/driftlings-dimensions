// Counts WebGPU calls per frame (writeBuffer calls/bytes by size, encoders, passes, draws) in a running scene.
//   node scripts/gpucalls.mjs [path] [preset]
import { chromium } from "playwright-core";
const [path = "/play.html?level=1", preset = "ultra"] = process.argv.slice(2);
const PRESETS = {
  low: { renderScale: 0.7, upscaler: "fsr", antialias: "fxaa", shadows: "low", softShadows: false, ao: false, bloom: 0.55, dof: "off", dofStrength: 1, godrays: 0, vignette: 0.45, sharpen: 0.25, grass: 0.35 },
  medium: { renderScale: 0.85, upscaler: "fsr", antialias: "smaa", shadows: "medium", softShadows: false, ao: false, bloom: 0.7, dof: "tilt", dofStrength: 0.8, godrays: 0.25, vignette: 0.5, sharpen: 0.15, grass: 0.7 },
  high: { renderScale: 1, upscaler: "fsr", antialias: "smaa", shadows: "high", softShadows: true, ao: true, bloom: 0.75, dof: "tilt", dofStrength: 1, godrays: 0.35, vignette: 0.55, sharpen: 0, grass: 1 },
  ultra: { renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4 },
};
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await ctx.addInitScript((g) => {
  localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: g, gameplay: { hints: false } }));
  const C = (window.__gpuc = { wb: 0, wbBytes: 0, sizes: {}, enc: 0, rpass: 0, cpass: 0, draw: 0, drawIdx: 0, setBG: 0, setVB: 0, setPipe: 0, submit: 0, stacks: {} });
  const wrap = (proto, name, f) => { const o = proto[name]; proto[name] = function (...a) { f(a); return o.apply(this, a); }; };
  wrap(GPUQueue.prototype, "writeBuffer", (a) => {
    C.wb++; const n = a[4] ?? (a[2]?.byteLength ?? 0); C.wbBytes += n;
    const b = n < 256 ? "<256" : n < 4096 ? "<4K" : n < 65536 ? "<64K" : n < 1048576 ? "<1M" : ">=1M"; C.sizes[b] = (C.sizes[b] ?? 0) + 1;
    if (C.sample && Math.random() < 0.02) { const s = new Error().stack.split("\n").slice(2, 7).map((l) => l.trim().replace(/\(.*deps\//, "(").replace(/\?v=\w+/, "")).join(" < "); C.stacks[s] = (C.stacks[s] ?? 0) + 1; }
  });
  wrap(GPUDevice.prototype, "createCommandEncoder", () => C.enc++);
  wrap(GPUCommandEncoder.prototype, "beginRenderPass", () => C.rpass++);
  wrap(GPUCommandEncoder.prototype, "beginComputePass", () => C.cpass++);
  wrap(GPURenderPassEncoder.prototype, "draw", () => C.draw++);
  wrap(GPURenderPassEncoder.prototype, "drawIndexed", () => C.drawIdx++);
  wrap(GPURenderPassEncoder.prototype, "setBindGroup", () => C.setBG++);
  wrap(GPURenderPassEncoder.prototype, "setVertexBuffer", () => C.setVB++);
  wrap(GPURenderPassEncoder.prototype, "setPipeline", () => C.setPipe++);
  wrap(GPUQueue.prototype, "submit", () => C.submit++);
}, { preset, ...PRESETS[preset], fpsCap: 0, stats: "fps" });
const page = await ctx.newPage();
await page.goto(`${process.env.BASE ?? "http://localhost:5173"}${path}`);
await page.waitForFunction(() => window.__perf && window.__perf().firstFrame > 0, null, { timeout: 180000 });
await page.waitForTimeout(5000);
const r = await page.evaluate(async () => {
  const C = window.__gpuc;
  for (const k of Object.keys(C)) if (typeof C[k] === "number") C[k] = 0;
  C.sizes = {}; C.stacks = {}; C.sample = true;
  // Count frames with rAF (the stats' history is a ring that fills up, so its size stops growing).
  let n = 0, on = true;
  const tick = () => { n++; if (on) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const t0 = performance.now();
  await new Promise((r) => setTimeout(r, 3000));
  on = false;
  const frames = Math.max(1, n);
  const out = { frames, ms: performance.now() - t0 };
  for (const k of Object.keys(C)) if (typeof C[k] === "number") out[k] = +(C[k] / frames).toFixed(1);
  out.sizes = Object.fromEntries(Object.entries(C.sizes).map(([k, v]) => [k, +(v / frames).toFixed(1)]));
  out.stacks = Object.entries(C.stacks).sort((a, b) => b[1] - a[1]).slice(0, 12);
  return out;
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
