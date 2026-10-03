// Which uniforms are uploaded each frame, and for which objects: wraps the renderer's binding
// updates in a running scene and tallies, per frame, the uniform buffers written (by bind group
// name), which uniforms in them changed, and the objects whose uniforms were written.
//   node scripts/uniforms.mjs [path] [preset]   (BASE=http://localhost:<port>)
import { chromium } from "playwright-core";
const [path = "/play.html?level=1", preset = "ultra"] = process.argv.slice(2);
const PRESETS = {
  medium: { renderScale: 0.85, upscaler: "fsr", antialias: "smaa", shadows: "medium", softShadows: false, ao: false, bloom: 0.7, dof: "tilt", dofStrength: 0.8, godrays: 0.25, vignette: 0.5, sharpen: 0.15, grass: 0.7 },
  high: { renderScale: 1, upscaler: "fsr", antialias: "smaa", shadows: "high", softShadows: true, ao: true, bloom: 0.75, dof: "tilt", dofStrength: 1, godrays: 0.35, vignette: 0.55, sharpen: 0, grass: 1 },
  ultra: { renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4 },
};
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await ctx.addInitScript((g) => localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: g, gameplay: { hints: false } })), { preset, ...PRESETS[preset], fpsCap: 0, stats: "fps" });
const page = await ctx.newPage();
await page.goto(`${process.env.BASE ?? "http://localhost:5173"}${path}`);
await page.waitForFunction(() => window.__perf && window.__perf().firstFrame > 0, null, { timeout: 180000 });
await page.waitForTimeout(5000);
const r = await page.evaluate(async () => {
  const w = window.__v2?.world?.shell ?? window.__menu?.world?.shell ?? window.__menu?.world ?? window.__galaxy;
  const renderer = w?.renderer ?? window.__v2?.world?.shell?.renderer;
  if (!renderer) return "no renderer (expose it on the page's debug handle)";
  const backend = renderer.backend;
  const groups = {}, names = {}, objects = {};
  let writes = 0;
  const orig = backend.updateBinding.bind(backend);
  backend.updateBinding = (binding) => {
    writes++;
    const g = binding.name || "?";
    const gk = `${g.replace(/_\d+$/, "_*")} (${binding.buffer?.byteLength ?? "?"} B)`;
    groups[gk] = (groups[gk] ?? 0) + 1;
    for (const rg of binding.updateRanges ?? []) {
      const u = binding.uniforms?.find((u) => u.offset === rg.start);
      const v = u?.getValue?.();
      const n = `${g}:${u?.name ?? "?"} = ${typeof v === "number" ? v.toFixed(3) : v?.isMatrix4 ? "mat4" : v?.isMatrix3 ? "mat3" : v ? JSON.stringify(v).slice(0, 60) : "?"}`;
      names[n] = (names[n] ?? 0) + 1;
    }
    if (!binding.updateRanges?.length) names[`${gk}:(whole)`] = (names[`${gk}:(whole)`] ?? 0) + 1;
    return orig(binding);
  };
  // Which objects: wrap renderObject (the main and shadow passes).
  const ro = renderer._renderObjectDirect.bind(renderer);
  let draws = 0;
  renderer._renderObjectDirect = (object, material, scene, camera, lightsNode, group, clippingContext, passId) => {
    draws++;
    const chain = [];
    for (let p = object; p && p.type !== "Scene"; p = p.parent) chain.unshift(p.name || p.type);
    const k = `${camera.isOrthographicCamera ? "ortho" : "persp"} ${chain.slice(0, 2).join("/")}${chain.length > 2 ? "/…/" + chain[chain.length - 1] : ""} [${material.name || material.type}]`;
    objects[k] = (objects[k] ?? 0) + 1;
    return ro(object, material, scene, camera, lightsNode, group, clippingContext, passId);
  };
  let frames = 0, on = true;
  const tick = () => { frames++; if (on) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  await new Promise((r) => setTimeout(r, 2000));
  on = false;
  backend.updateBinding = orig;
  renderer._renderObjectDirect = ro;
  const per = (o, n = 40) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / frames).toFixed(1).padStart(7)}  ${k}`).join("\n");
  return `frames ${frames}; buffer writes/frame ${(writes / frames).toFixed(0)}; draws/frame ${(draws / frames).toFixed(0)}\n\nBy group:\n${per(groups)}\n\nBy uniform (first in each range):\n${per(names)}\n\nDraws by object:\n${per(objects, 50)}`;
});
console.log(r);
await browser.close();
