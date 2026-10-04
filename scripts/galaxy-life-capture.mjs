// The galaxy map's life and atmosphere (galaxy/*.ts): the overview, each world close up, the tablet
// sizes, and a few levels to compare against.
//   node scripts/galaxy-life-capture.mjs <pass> [part,part…] [--preset ultra] [--query "a=1"]
// parts: overview, worlds, tablets, drift (a short webm), still (reduced motion), low, levels.
// Writes docs/galaxy-life/<pass>/*.jpg. Needs the dev server (BASE, default http://localhost:5173).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  if (i < 0) return d;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const preset = opt("preset", "ultra");
const extra = opt("query", "");
const [pass = "after", only] = args;
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = `docs/galaxy-life/${pass}`;
mkdirSync(OUT, { recursive: true });
const want = (k) => !only || only === "all" || only.split(",").includes(k);
const q = extra ? `&${extra}` : "";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });

async function newPage(w = 1440, h = 900, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(opts.video ? { recordVideo: { dir: OUT + "/_video", size: { width: w, height: h } } } : {}) });
  const settings = { graphics: { preset: opts.preset ?? preset }, gameplay: { hints: false }, access: opts.still ? { reduceMotion: true } : undefined };
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), settings);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  page.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !m.text().includes("rtt()") && !m.text().includes("[vite]")) console.log(`[${m.type()}] ${m.text()}`); });
  return { ctx, page };
}
const jpg = async (page, name) => {
  const png = `${OUT}/${name}.png`;
  await page.screenshot({ path: png });
  execFileSync("magick", [png, "-quality", "86", `${OUT}/${name}.jpg`]);
  rmSync(png);
  console.log("shot", name);
};
async function galaxy(page) {
  await page.goto(`${BASE}/galaxy.html?unlockAll&noauto${q}`);
  await page.waitForFunction(() => window.__galaxy && !document.getElementById("loading"), null, { timeout: 180000 });
  await page.waitForTimeout(6000);
}

if (want("overview")) {
  const { ctx, page } = await newPage();
  await galaxy(page);
  await jpg(page, "overview");
  await page.waitForTimeout(4000);
  await jpg(page, "overview-b");
  await ctx.close();
}
if (want("worlds")) {
  const { ctx, page } = await newPage();
  await galaxy(page);
  for (const id of ["meadow", "crystal", "cloud", "mushroom", "cove"]) {
    await page.evaluate((id) => window.__galaxy.flyTo(id), id);
    await page.waitForTimeout(3500);
    await jpg(page, `world-${id}`);
  }
  await ctx.close();
}
if (want("tablets")) {
  for (const [w, h] of [[1280, 720], [1180, 820], [820, 1180]]) {
    const { ctx, page } = await newPage(w, h);
    await galaxy(page);
    await jpg(page, `tablet-${w}x${h}`);
    if (w === 820) {
      await page.evaluate(() => window.__galaxy.flyTo("mushroom"));
      await page.waitForTimeout(3500);
      await jpg(page, `tablet-${w}x${h}-mushroom`);
    }
    await ctx.close();
  }
}
if (want("still")) {
  const { ctx, page } = await newPage(1440, 900, { still: true });
  await galaxy(page);
  await jpg(page, "still");
  await ctx.close();
}
if (want("low")) {
  const { ctx, page } = await newPage(1440, 900, { preset: "low" });
  await galaxy(page);
  await jpg(page, "low");
  await ctx.close();
}
if (want("drift")) {
  // About 14 s: the overview resting, then flying to the Meadow and on to the Cloud Sea.
  const { ctx, page } = await newPage(1280, 720, { video: true });
  await galaxy(page);
  await page.waitForTimeout(5000);
  await page.evaluate(() => window.__galaxy.flyTo("meadow"));
  await page.waitForTimeout(4500);
  await page.evaluate(() => window.__galaxy.flyTo("cloud"));
  await page.waitForTimeout(4500);
  await page.evaluate(() => window.__galaxy.flyTo(null));
  await page.waitForTimeout(3000);
  await ctx.close();
  const dir = OUT + "/_video";
  const f = readdirSync(dir).find((n) => n.endsWith(".webm"));
  if (f) {
    // Keep the end (the loading screen is the first seconds).
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-sseof", "-21", "-i", `${dir}/${f}`, "-c:v", "libvpx-vp9", "-b:v", "1.6M", `${OUT}/drift.webm`]);
    console.log("video drift.webm");
  }
  rmSync(dir, { recursive: true, force: true });
}
if (want("levels")) {
  const { ctx, page } = await newPage();
  for (const lv of ["brookside-stroll", "temple-of-winds", "glowcap-village"]) {
    await page.goto(`${BASE}/play.html?level=${lv}&noauto`);
    await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 180000 });
    await page.evaluate(() => { window.__v2.solve?.(); window.__v2.setSpeed?.(1); });
    await page.waitForTimeout(8000);
    await jpg(page, `level-${lv}`);
  }
  await ctx.close();
}
await browser.close();
