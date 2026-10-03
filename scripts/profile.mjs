// CPU profile of a running scene: where main-thread time goes, by function and by file.
//   node scripts/profile.mjs [path] [preset] [seconds] [--load]   e.g. node scripts/profile.mjs "/play.html?level=1" ultra 6
// --load profiles the page loading (from navigation to the first frame) instead of running.
// Needs the dev server on :5173. Prints the top functions (self time) and files.
import { chromium } from "playwright-core";

const argv = process.argv.slice(2).filter((a) => a !== "--load");
const loadMode = process.argv.includes("--load");
const [path = "/play.html?level=1", preset = "ultra", secs = "6"] = argv;
const PRESETS = {
  low: { renderScale: 0.7, upscaler: "fsr", antialias: "fxaa", shadows: "low", softShadows: false, ao: false, bloom: 0.55, dof: "off", dofStrength: 1, godrays: 0, vignette: 0.45, sharpen: 0.25, grass: 0.35 },
  medium: { renderScale: 0.85, upscaler: "fsr", antialias: "smaa", shadows: "medium", softShadows: false, ao: false, bloom: 0.7, dof: "tilt", dofStrength: 0.8, godrays: 0.25, vignette: 0.5, sharpen: 0.15, grass: 0.7 },
  high: { renderScale: 1, upscaler: "fsr", antialias: "smaa", shadows: "high", softShadows: true, ao: true, bloom: 0.75, dof: "tilt", dofStrength: 1, godrays: 0.35, vignette: 0.55, sharpen: 0, grass: 1 },
  ultra: { renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4 },
};
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await ctx.addInitScript((g) => localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: g, gameplay: { hints: false } })), { preset, ...PRESETS[preset], fpsCap: 0, stats: "fps" });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send("Profiler.enable");
await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
if (loadMode) await cdp.send("Profiler.start");
await page.goto(`${process.env.BASE ?? "http://localhost:5173"}${path}`);
await page.waitForFunction(() => window.__perf && window.__perf().firstFrame > 0, null, { timeout: 180000 });
if (!loadMode) {
  await page.waitForTimeout(5000);
  await cdp.send("Profiler.start");
  await page.waitForTimeout(Number(secs) * 1000);
}
const { profile } = await cdp.send("Profiler.stop");
await browser.close();

// Self time per node = samples × interval.
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const counts = new Map();
for (const s of profile.samples) counts.set(s, (counts.get(s) ?? 0) + 1);
const total = profile.samples.length;
const fn = new Map(), file = new Map();
for (const [id, c] of counts) {
  const n = byId.get(id);
  const f = n.callFrame;
  const url = f.url.replace(/^.*\/node_modules\/\.vite\/deps\//, "deps/").replace(/^https?:\/\/localhost:5173\//, "").replace(/\?.*$/, "");
  const key = `${f.functionName || "(anon)"}  ${url}:${f.lineNumber + 1}`;
  fn.set(key, (fn.get(key) ?? 0) + c);
  file.set(url || f.functionName, (file.get(url || f.functionName) ?? 0) + c);
}
const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([name, c]) => `${((c / total) * 100).toFixed(1).padStart(5)}%  ${name}`).join("\n");
console.log(`— ${path} (${preset}), ${secs}s, ${total} samples —\nTop functions (self):\n${top(fn, 40)}\n\nBy file:\n${top(file, 25)}`);
