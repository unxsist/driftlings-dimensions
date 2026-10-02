// What the intro card's live demo costs: GPU and CPU time per frame, and draw calls, with the card
// (and its demo) open, then closed over the same paused island. Ultra settings, retina.
//   node scripts/teach-perf.mjs [level=2]   (BASE=http://localhost:5173)
import { chromium } from "playwright-core";

const [level = "2"] = process.argv.slice(2);
const base = process.env.BASE ?? "http://localhost:5173";
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await page.addInitScript(() => {
  localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "ultra", renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4, fpsCap: 0, stats: "off" }, gameplay: { hints: false } }));
});
await page.goto(`${base}/play.html?level=${level}&intro&perf`);
await page.waitForFunction(() => window.__v2?.session?.debug?.teacher?.player?.drawn && window.__perf, null, { timeout: 180000 });
await page.waitForTimeout(4000);

const measure = async (label) => {
  await page.evaluate(() => window.__perfStats.reset());
  await page.waitForTimeout(6000);
  const s = await page.evaluate(() => window.__perf());
  const f = (v) => (v == null ? "  n/a" : v.toFixed(2).padStart(6));
  console.log(`${label.padEnd(22)} gpu ${f(s.gpu?.median)} ms (p95 ${f(s.gpu?.p95)})   cpu ${f(s.cpu.median)} ms   frame ${f(s.frame.median)} ms   draws ${s.drawCalls}`);
  return s;
};
const open = await measure("card open, demo live");
await page.evaluate(() => {
  document.querySelector(".c-go")?.click();
  window.__v2.setSpeed(0.0001);
});
await page.waitForTimeout(1500);
const closed = await measure("card closed");
if (open.gpu && closed.gpu) console.log(`demo window costs ${(open.gpu.median - closed.gpu.median).toFixed(2)} ms of GPU time per frame (median)`);
await browser.close();
