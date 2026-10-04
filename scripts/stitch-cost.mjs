// What the path stitches (path/pathHints.ts) cost the GPU, measured within one page so the
// machine's load doesn't swamp it: the hint meshes switched on and off in turn (A B B A …), the
// game's own stats (gfx/stats.ts) reset each time, and the medians of each compared.
//   node scripts/stitch-cost.mjs [level] [preset] [rounds]   (BASE=http://localhost:5201)
// Variants: "off" (no hint meshes drawn), "on" (as the game draws them), and one per mesh alone.
import { chromium } from "playwright-core";

const [level = "geode-deeps", preset = "medium", rounds = "4"] = process.argv.slice(2);
const PRESETS = {
  medium: { renderScale: 0.85, upscaler: "fsr", antialias: "smaa", shadows: "medium", softShadows: false, ao: false, bloom: 0.7, dof: "tilt", dofStrength: 0.8, godrays: 0.25, vignette: 0.5, sharpen: 0.15, grass: 0.7 },
  ultra: { renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4 },
};
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await ctx.addInitScript((g) => localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: g, gameplay: { hints: false, pathHints: "subtle" } })),
  { preset, ...PRESETS[preset], exposure: 1.05, saturation: 0.18, contrast: 1, warmth: 0.06, haze: 1, wind: 1, grain: 0, fpsCap: 0, stats: "full" });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
await page.goto(`${process.env.BASE ?? "http://localhost:5201"}/play.html?level=${level}&perf&noauto&nointro`);
await page.waitForFunction(() => window.__v2?.sim && window.__perf && window.__perf().firstFrame > 0, null, { timeout: 180000 });
await page.waitForTimeout(6000);
// PROBE=opaque|order|front|depth|plain: change the hint meshes that way first (to find what costs).
const probe = process.env.PROBE;
if (probe) {
  await page.evaluate((probe) => {
    for (const m of window.__v2.session.debug.hints.group.children) {
      const mat = m.material;
      if (probe === "opaque") mat.transparent = false;
      if (probe === "order") m.renderOrder = 0;
      if (probe === "front") mat.side = 0;
      if (probe === "depth") mat.depthWrite = true;
      if (probe === "plain") m.count = 0;
      mat.needsUpdate = true;
    }
  }, probe);
  await page.waitForTimeout(3000);
}
const variants = process.env.VARIANTS?.split(",") ?? ["off", "on", "route", "network", "ways"];
const results = Object.fromEntries(variants.map((v) => [v, { gpu: [], fps: [] }]));
for (let r = 0; r < Number(rounds); r++) {
  for (const v of r % 2 ? [...variants].reverse() : variants) {
    await page.evaluate((v) => {
      const h = window.__v2.session.debug.hints;
      const [network, route, ways] = h.group.children;
      // (On a layer the camera doesn't see, rather than hidden: the game sets the meshes' own visibility.)
      const show = (m, on) => (on ? m.layers.set(0) : m.layers.set(31));
      show(network, v === "on" || v === "network");
      show(route, v === "on" || v === "route");
      show(ways, v === "on" || v === "ways");
      // "dummy": one tiny see-through triangle of a plain material instead (any extra mesh, for comparison).
      let d = window.__stitchDummy;
      if (!d) {
        const net = route;
        d = window.__stitchDummy = new net.constructor(net.geometry, net.material.clone(), 1);
        d.frustumCulled = false;
        d.instanceMatrix.array.set([0.001, 0, 0, 0, 0, 0.001, 0, 0, 0, 0, 0.001, 0, 0, -50, 0, 1]);
        h.group.parent.add(d);
      }
      d.visible = v === "dummy";
      // "dummy2": a tiny copy of a mesh already drawn (same material and pipeline: just one more draw).
      let d2 = window.__stitchDummy2;
      if (!d2) {
        let src = null;
        h.group.parent.traverse((o) => { if (!src && o.isMesh && !o.isInstancedMesh && o.visible && o.geometry?.index) src = o; });
        d2 = window.__stitchDummy2 = src.clone();
        d2.scale.setScalar(0.001);
        d2.position.set(0, -50, 0);
        d2.frustumCulled = false;
        h.group.parent.add(d2);
      }
      d2.visible = v === "dummy2";
    }, v);
    await page.waitForTimeout(1200);
    await page.evaluate(() => window.__perfStats?.reset?.());
    await page.waitForTimeout(3500);
    const s = await page.evaluate(() => window.__perf());
    results[v].gpu.push(s.gpu?.median ?? NaN);
    results[v].fps.push(s.fps);
  }
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const counts = await page.evaluate(() => window.__v2.session.debug.hints.group.children.map((m) => (m.visible ? m.count : 0)));
console.log(`${level} ${preset}${probe ? ` (probe: ${probe})` : ""}: instances drawn (network, route, ways) ${counts.join(", ")}`);
for (const v of variants) console.log(`  ${v.padEnd(8)} gpu ${med(results[v].gpu).toFixed(2)} ms  fps ${med(results[v].fps).toFixed(0)}   (gpu ${results[v].gpu.map((x) => x.toFixed(1)).join(" ")})`);
await browser.close();
