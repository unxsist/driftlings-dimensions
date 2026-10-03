// What's in the scene: visible meshes grouped by where they come from (their path under the scene,
// two levels deep, material, instanced or not), with shadow casting and triangles (instances
// counted). node scripts/scenecensus.mjs [path] [preset]   (BASE=http://localhost:<port>)
import { chromium } from "playwright-core";
const [path = "/play.html?level=1", preset = "ultra"] = process.argv.slice(2);
const PRESETS = {
  low: { renderScale: 0.7, upscaler: "fsr", antialias: "fxaa", shadows: "low", softShadows: false, ao: false, bloom: 0.55, dof: "off", dofStrength: 1, godrays: 0, vignette: 0.45, sharpen: 0.25, grass: 0.35 },
  medium: { renderScale: 0.85, upscaler: "fsr", antialias: "smaa", shadows: "medium", softShadows: false, ao: false, bloom: 0.7, dof: "tilt", dofStrength: 0.8, godrays: 0.25, vignette: 0.5, sharpen: 0.15, grass: 0.7 },
  high: { renderScale: 1, upscaler: "fsr", antialias: "smaa", shadows: "high", softShadows: true, ao: true, bloom: 0.75, dof: "tilt", dofStrength: 1, godrays: 0.35, vignette: 0.55, sharpen: 0, grass: 1 },
  ultra: { renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4 },
};
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript((g) => localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: g, gameplay: { hints: false } })), { preset, ...PRESETS[preset], fpsCap: 0, stats: "fps" });
const page = await ctx.newPage();
await page.goto(`${process.env.BASE ?? "http://localhost:5173"}${path}`);
await page.waitForFunction(() => window.__perf && window.__perf().firstFrame > 0, null, { timeout: 180000 });
await page.waitForTimeout(4000);
const r = await page.evaluate(() => {
  const scene = (window.__v2 ?? window.__menu?.world ?? window.__galaxy ?? {}).scene;
  if (!scene) return "no scene";
  const groups = {};
  let total = 0, casters = 0, tris = 0, castTris = 0, objects = 0;
  scene.traverse(() => objects++);
  scene.traverseVisible((o) => {
    if (!o.isMesh && !o.isPoints && !o.isSprite) return;
    total++;
    if (o.castShadow) casters++;
    // The path under the scene, two levels deep (e.g. "island/homesteads").
    const chain = [];
    for (let p = o; p && p !== scene; p = p.parent) chain.unshift(p.name || p.type);
    const where = chain.slice(0, Math.min(2, chain.length - 1)).join("/") || chain[0];
    const key = `${where}${o.isInstancedMesh || o.geometry?.isInstancedBufferGeometry ? " [inst]" : ""} | ${o.material?.name || o.material?.type}`;
    const g = (groups[key] ??= { n: 0, casters: 0, tris: 0 });
    g.n++;
    if (o.castShadow) g.casters++;
    const idx = o.geometry?.index, pos = o.geometry?.attributes?.position;
    const inst = o.isInstancedMesh ? o.count : (o.geometry?.instanceCount ?? 1);
    const t = Math.round(((idx ? idx.count : pos?.count ?? 0) / 3) * (Number.isFinite(inst) ? inst : 1));
    g.tris += t;
    tris += t;
    if (o.castShadow) castTris += t;
  });
  const rows = Object.entries(groups).sort((a, b) => b[1].tris - a[1].tris).slice(0, 60).map(([k, v]) => `${String(v.n).padStart(5)} meshes  ${String(v.casters).padStart(4)} cast  ${String(Math.round(v.tris / 1000)).padStart(6)}k tris  ${k}`);
  return `${objects} objects; ${total} visible meshes (${Math.round(tris / 1000)}k tris), ${casters} cast shadows (${Math.round(castTris / 1000)}k tris)\n${rows.join("\n")}`;
});
console.log(r);
await browser.close();
