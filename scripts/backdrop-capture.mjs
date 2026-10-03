// The far islands (world/backdrop.ts) from every camera that sees them: the opening play camera,
// the island framed as a diorama from several sides, the menu, and a Cloud Sea level.
//   node scripts/backdrop-capture.mjs <pass> [part,part…] [extra query, e.g. "tod=0.1"]
// parts: play, diorama, around, menu, cloud, cove, night, dusk. Writes docs/backdrop/<pass>/*.jpg. Needs the dev
// server (BASE). The play and diorama views get side-by-side sheets against the HUD mockup.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const [pass = "pass-0", only, extra = ""] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = `docs/backdrop/${pass}`;
mkdirSync(OUT, { recursive: true });
const want = (k) => !only || only === "all" || only.split(",").includes(k);
const q = extra ? `&${extra}` : "";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: false } };

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 1536, height: 1024 } });
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log("[error] " + m.text()); });
  return { ctx, page };
}
const jpg = async (page, name) => {
  const png = `${OUT}/${name}.png`;
  await page.screenshot({ path: png });
  execFileSync("magick", [png, "-quality", "86", `${OUT}/${name}.jpg`]);
  execFileSync("rm", [png]);
  console.log("shot", name);
};
const vs = (name, ref) => {
  execFileSync("magick", [`${OUT}/${name}.jpg`, "-resize", "1200x800", ref, "-resize", "1200x800", "+append", "-quality", "84", `${OUT}/vs-${name}.jpg`]);
  console.log("sheet", `vs-${name}`);
};

async function level(page, file) {
  await page.goto(`${BASE}/play.html?file=${file}&noauto${q}`);
  await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 120000 });
  await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(1); });
  await page.waitForTimeout(9000);
}
/** The whole island floating, seen from the front and a little above (the lookdev diorama). */
async function diorama(page, yaw, pitch = -0.22) {
  await page.evaluate(([yaw, pitch]) => {
    const v = window.__v2, i = v.gen.decor.island;
    v.cam.follow = null;
    v.rig.goal.set(i.cx, (v.gen.terrain.heightAt(i.cx, i.cz) || 10) - 2, i.cz);
    v.rig.target.copy(v.rig.goal);
    v.rig.yaw = yaw; v.rig.pitchBias = pitch; v.rig.zoom = v.rig.zoomGoal = 0.02;
  }, [yaw, pitch]);
  await page.waitForTimeout(3500);
}

if (want("play")) {
  const { ctx, page } = await newPage();
  await level(page, "sunset-meadow");
  await jpg(page, "play");
  vs("play", "docs/art/ref/ui-hud-lantern-felt.png");
  await ctx.close();
}

if (want("diorama") || want("around")) {
  const { ctx, page } = await newPage();
  await level(page, "sunset-meadow");
  await diorama(page, 0.8);
  await jpg(page, "diorama");
  vs("diorama", "docs/art/ref/ui-hud-lantern-felt.png");
  if (want("around")) {
    for (const [k, yaw] of [[1, 2.4], [2, 3.9], [3, 5.4]]) {
      await diorama(page, yaw);
      await jpg(page, `around-${k}`);
    }
    // The overview camera (no pitch bias) from the far side.
    await diorama(page, 3.9, 0);
    await jpg(page, "overview");
  }
  await ctx.close();
}

if (want("dusk")) {
  const { ctx, page } = await newPage();
  await level(page, "sunset-meadow");
  await page.evaluate(() => window.__v2.setTimeOfDay(0.08));
  await diorama(page, 0.8);
  await jpg(page, "dusk");
  vs("dusk", "docs/art/ref/ui-main-menu-lantern-felt.png");
  await ctx.close();
}

if (want("menu")) {
  const { ctx, page } = await newPage();
  await page.goto(`${BASE}/?x=1${q}`);
  await page.waitForFunction(() => window.__menu && !document.getElementById("loading"), null, { timeout: 120000 });
  await page.waitForTimeout(6000);
  await jpg(page, "menu");
  vs("menu", "docs/art/ref/ui-main-menu-lantern-felt.png");
  await ctx.close();
}

if (want("night")) {
  const { ctx, page } = await newPage();
  await level(page, "glowcap-village");
  await jpg(page, "night-play");
  await diorama(page, 0.8);
  await jpg(page, "night-diorama");
  await diorama(page, 3.9);
  await jpg(page, "night-diorama-2");
  await ctx.close();
}

if (want("cove")) {
  const { ctx, page } = await newPage();
  await level(page, "cove-low-tide");
  await jpg(page, "cove-play");
  await diorama(page, 0.8);
  await jpg(page, "cove-diorama");
  await diorama(page, 3.9);
  await jpg(page, "cove-diorama-2");
  await ctx.close();
}

if (want("cloud")) {
  const { ctx, page } = await newPage();
  await level(page, "temple-of-winds");
  await jpg(page, "cloud-play");
  await diorama(page, 0.8);
  await jpg(page, "cloud-diorama");
  await diorama(page, 3.9);
  await jpg(page, "cloud-diorama-2");
  await ctx.close();
}
await browser.close();
