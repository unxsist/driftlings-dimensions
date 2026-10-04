// Performance harness: load time and frame times (CPU and GPU, uncapped) for the menu, the galaxy
// and three levels, per graphics preset, read from the game's stats (window.__perf, gfx/stats.ts).
//   node scripts/perf.mjs <label> [--presets ultra,high,medium,low] [--scenes menu,galaxy,l1,l5,l8,cloud,village,cove,title][--shots] [--set key=value,…] [--eval "js run once the scene is ready"] [--query "a=1&b"] [--settings '{"privacy":{"shareStats":false}}']
//   node scripts/perf.mjs --compare <before> <after>
// Results go to docs/perf/<label>.json (and docs/perf/shots/<label>/ with --shots).
// Needs the dev server on :5173 (or BASE=http://localhost:<port>). Don't edit source files while it runs (HMR reloads the page).
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const OUT = "docs/perf";
const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};

// Graphics presets as in apps/game/src/v2/ui/settings.ts (PRESETS).
const PRESETS = {
  low: { renderScale: 0.7, upscaler: "fsr", antialias: "fxaa", shadows: "low", softShadows: false, ao: false, bloom: 0.55, dof: "off", dofStrength: 1, godrays: 0, vignette: 0.45, sharpen: 0.25, grass: 0.35 },
  medium: { renderScale: 0.85, upscaler: "fsr", antialias: "smaa", shadows: "medium", softShadows: false, ao: false, bloom: 0.7, dof: "tilt", dofStrength: 0.8, godrays: 0.25, vignette: 0.5, sharpen: 0.15, grass: 0.7 },
  high: { renderScale: 1, upscaler: "fsr", antialias: "smaa", shadows: "high", softShadows: true, ao: true, bloom: 0.75, dof: "tilt", dofStrength: 1, godrays: 0.35, vignette: 0.55, sharpen: 0, grass: 1 },
  ultra: { renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4 },
};
const SCENES = {
  menu: { path: "/", ready: "window.__menu" },
  galaxy: { path: "/galaxy.html?unlockAll", ready: "window.__galaxy" },
  l1: { path: "/play.html?level=brookside-stroll", ready: "window.__v2 && window.__v2.sim" },
  l5: { path: "/play.html?level=geode-deeps", ready: "window.__v2 && window.__v2.sim" },
  l8: { path: "/play.html?level=lantern-glade", ready: "window.__v2 && window.__v2.sim" },
  cloud: { path: "/play.html?level=temple-of-winds", ready: "window.__v2 && window.__v2.sim" },
  village: { path: "/play.html?level=glowcap-village", ready: "window.__v2 && window.__v2.sim" },
  cove: { path: "/play.html?level=cove-coral-crown", ready: "window.__v2 && window.__v2.sim" },
  // The main menu's island played as a level (the menu scene shows it behind the menu).
  title: { path: "/play.html?file=title-island", ready: "window.__v2 && window.__v2.sim" },
};

function compare(a, b) {
  const A = JSON.parse(readFileSync(`${OUT}/${a}.json`, "utf8")), B = JSON.parse(readFileSync(`${OUT}/${b}.json`, "utf8"));
  const pct = (x, y) => (x ? `${(((y - x) / x) * 100).toFixed(0)}%`.padStart(5) : "  n/a");
  const f = (v) => (v == null ? "  -  " : v.toFixed(1).padStart(6));
  console.log(`${"scene".padEnd(14)} ${"fps".padStart(18)}  ${"load s".padStart(14)}  ${"cpu ms".padStart(20)}  ${"gpu ms".padStart(20)}  ${"frame p95".padStart(20)}  ${"draws".padStart(9)}  tris (M)`);
  for (const k of Object.keys(B)) {
    const x = A[k], y = B[k];
    if (!x || !y) continue;
    const row = [
      k.padEnd(14),
      `${f(x.fps)}→${f(y.fps)} ${pct(x.fps, y.fps)}`,
      `${f(x.firstFrame / 1000)}→${f(y.firstFrame / 1000)}`,
      `${f(x.cpu.median)}→${f(y.cpu.median)} ${pct(x.cpu.median, y.cpu.median)}`,
      `${f(x.gpu?.median)}→${f(y.gpu?.median)} ${pct(x.gpu?.median, y.gpu?.median)}`,
      `${f(x.frame.p95)}→${f(y.frame.p95)} ${pct(x.frame.p95, y.frame.p95)}`,
      `${String(x.drawCalls).padStart(4)}→${String(y.drawCalls).padEnd(4)}`,
      `${(x.triangles / 1e6).toFixed(1)}→${(y.triangles / 1e6).toFixed(1)}`,
    ];
    console.log(row.join("  "));
    const sa = `${OUT}/shots/${a}/${k}.jpg`, sb = `${OUT}/shots/${b}/${k}.jpg`;
    if (existsSync(sa) && existsSync(sb)) {
      let m = "";
      try {
        m = execSync(`magick compare -metric RMSE "${sa}" "${sb}" null: 2>&1`, { encoding: "utf8" });
      } catch (e) {
        m = String(e.stdout ?? e.message);
      }
      console.log(`${"".padEnd(14)}  image difference (RMSE): ${m.trim()}`);
    }
  }
}

if (args[0] === "--compare") {
  compare(args[1], args[2]);
  process.exit(0);
}

const label = args[0];
if (!label) throw new Error("usage: node scripts/perf.mjs <label> [--presets …] [--scenes …] [--shots]");
const presets = opt("presets", "ultra,high,low").split(",");
const scenes = opt("scenes", Object.keys(SCENES).join(",")).split(",");
const shots = args.includes("--shots");
// Graphics overrides for experiments, e.g. --set renderScale=0.5,ao=false
const overrides = Object.fromEntries((opt("set", "") || "").split(",").filter(Boolean).map((kv) => {
  const [k, v] = kv.split("=");
  return [k, v === "true" ? true : v === "false" ? false : isNaN(Number(v)) ? v : Number(v)];
}));
mkdirSync(OUT, { recursive: true });
if (shots) mkdirSync(`${OUT}/shots/${label}`, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"],
});
const file = `${OUT}/${label}.json`;
const results = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
for (const preset of presets) {
  for (const scene of scenes) {
    const S = SCENES[scene];
    // A retina-class window: 1440×900 CSS pixels at 2× (the heaviest common case).
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const graphics = { preset, ...PRESETS[preset], exposure: 1.05, saturation: 0.18, contrast: 1, warmth: 0.06, haze: 1, wind: 1, grain: 0, fpsCap: 0, stats: "full", ...overrides };
    // --settings '{"privacy":{"shareStats":false}}' adds other saved settings (e.g. play statistics off, for a control run).
    const extra = JSON.parse(opt("settings", "{}"));
    await ctx.addInitScript((o) => localStorage.setItem("driftlings.settings", JSON.stringify({ ...o.extra, graphics: o.g, gameplay: { hints: false, ...o.extra.gameplay } })), { g: graphics, extra });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const url = `${process.env.BASE ?? "http://localhost:5173"}${S.path}${S.path.includes("?") ? "&" : "?"}perf${opt("query", "") ? `&${opt("query", "")}` : ""}`;
    await page.goto(url, { timeout: 180000 });
    await page.waitForFunction(`(${S.ready}) && window.__perf && window.__perf().firstFrame > 0`, null, { timeout: 180000 });
    if (opt("eval")) await page.evaluate(opt("eval"));
    // Settle: let shaders compile, the camera ease in, TAA converge. Then measure.
    await page.waitForTimeout(6000);
    await page.evaluate(() => window.__perfStats?.reset?.());
    await page.waitForTimeout(8000);
    const snap = await page.evaluate(() => window.__perf());
    const key = `${scene}-${preset}`;
    results[key] = { ...snap, errors };
    console.log(`${key.padEnd(14)} load ${(snap.firstFrame / 1000).toFixed(1)}s  fps ${snap.fps.toFixed(0).padStart(4)}  cpu ${snap.cpu.median.toFixed(1)} ms  gpu ${snap.gpu ? snap.gpu.median.toFixed(1) + " ms" : "-"}  frame p95 ${snap.frame.p95.toFixed(1)}  draws ${snap.drawCalls}  tris ${(snap.triangles / 1000).toFixed(0)}k${errors.length ? `  errors: ${errors.length}` : ""}`);
    if (shots && preset === "ultra") {
      await page.evaluate(() => document.querySelector(".perf-stats")?.setAttribute("hidden", ""));
      await page.screenshot({ path: `${OUT}/shots/${label}/${key}.jpg`, quality: 88 });
    }
    await ctx.close();
    writeFileSync(file, JSON.stringify(results, null, 2));
  }
}
await browser.close();
console.log(`wrote ${file}`);
