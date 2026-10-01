// What's in the scene: visible meshes grouped by where they come from (top-level parent name/type,
// material, instanced or not), with shadow casting. node scripts/scenecensus.mjs [path]
import { chromium } from "playwright-core";
const [path = "/play.html?level=1"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`http://localhost:5173${path}`);
await page.waitForFunction(() => window.__perf && window.__perf().firstFrame > 0, null, { timeout: 180000 });
await page.waitForTimeout(4000);
const r = await page.evaluate(() => {
  const scene = (window.__v2 ?? window.__menu?.world ?? window.__galaxy ?? {}).scene;
  if (!scene) return "no scene";
  const groups = {};
  let total = 0, casters = 0;
  scene.traverseVisible((o) => {
    if (!o.isMesh && !o.isPoints && !o.isSprite) return;
    total++;
    if (o.castShadow) casters++;
    // Top-level ancestor under the scene.
    let top = o;
    while (top.parent && top.parent !== scene) top = top.parent;
    const key = `${top.name || top.type}${o.isInstancedMesh ? " [inst]" : ""} | ${o.material?.name || o.material?.type}`;
    const g = (groups[key] ??= { n: 0, casters: 0, tris: 0 });
    g.n++;
    if (o.castShadow) g.casters++;
    const idx = o.geometry?.index, pos = o.geometry?.attributes?.position;
    g.tris += Math.round(((idx ? idx.count : pos?.count ?? 0) / 3) * (o.isInstancedMesh ? o.count : (o.geometry?.instanceCount ?? 1)));
  });
  const rows = Object.entries(groups).sort((a, b) => b[1].n - a[1].n).slice(0, 45).map(([k, v]) => `${String(v.n).padStart(5)} meshes  ${String(v.casters).padStart(4)} cast  ${String(Math.round(v.tris / 1000)).padStart(6)}k tris  ${k}`);
  return `total ${total} meshes, ${casters} cast shadows\n${rows.join("\n")}`;
});
console.log(r);
await browser.close();
