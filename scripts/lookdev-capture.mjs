// Look development: the Sunset Meadow sample level against the HUD and settings mockups.
//   node scripts/lookdev-capture.mjs <pass> [part,part…]     parts: play, diorama, settings, menu
// Writes docs/lookdev/<pass>/*.jpg and side-by-side sheets vs-*.jpg. Needs the dev server (BASE).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const [pass = "pass-0", only] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = `docs/lookdev/${pass}`;
mkdirSync(OUT, { recursive: true });
const want = (k) => !only || only.split(",").includes(k);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: false } };

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 1536, height: 1024 } });
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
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

async function level(page) {
  await page.goto(`${BASE}/play.html?file=sunset-meadow&noauto`);
  await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 120000 });
  await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(1); });
  await page.waitForTimeout(9000);
}

if (want("play")) {
  const { ctx, page } = await newPage();
  await level(page);
  await jpg(page, "play");
  vs("play", "docs/art/ref/ui-hud-lantern-felt.png");
  await ctx.close();
}

if (want("diorama")) {
  // The mockup's framing: the whole island floating, seen from the front and a little above.
  const { ctx, page } = await newPage();
  await level(page);
  await page.evaluate(() => {
    const v = window.__v2, i = v.gen.decor.island;
    v.cam.follow = null;
    v.rig.goal.set(i.cx, (v.gen.terrain.heightAt(i.cx, i.cz) || 10) - 2, i.cz);
    v.rig.target.copy(v.rig.goal);
    v.rig.yaw = 0.8; v.rig.pitchBias = -0.22; v.rig.zoom = v.rig.zoomGoal = 0.02;
  });
  await page.waitForTimeout(4000);
  await jpg(page, "diorama");
  vs("diorama", "docs/art/ref/ui-hud-lantern-felt.png");
  await ctx.close();
}

if (want("settings")) {
  const { ctx, page } = await newPage();
  await level(page);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector(".c-settings")?.click());
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.querySelector('.ls [data-tab="audio"]')?.click());
  await page.waitForTimeout(1500);
  await jpg(page, "settings-audio");
  vs("settings-audio", "docs/art/ref/ui-settings-lantern-felt.png");
  await ctx.close();
}

if (want("menu")) {
  const { ctx, page } = await newPage();
  await page.goto(`${BASE}/`);
  await page.waitForFunction(() => window.__menu && !document.getElementById("loading"), null, { timeout: 120000 });
  await page.waitForTimeout(6000);
  await jpg(page, "menu");
  vs("menu", "docs/art/ref/ui-main-menu-lantern-felt.png");
  await ctx.close();
}
await browser.close();
