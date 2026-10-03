// Cloud Sea Ruins art pass: the four cloud levels in play and as whole floating dioramas.
//   node scripts/cloudart-capture.mjs <pass> [level,level…] [play,diorama,side]
// Writes docs/cloudart/<pass>/<level>-<view>.jpg. With a second pass, `vs` sheets:
//   node scripts/cloudart-capture.mjs --vs <before> <after>   → docs/cloudart/<after>/vs-<level>-<view>.jpg
// Needs the dev server (BASE, default http://localhost:5173).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";

const LEVELS = ["updraft-steps", "kite-hill", "temple-of-winds", "windward-spire"];
const VIEWS = ["play", "diorama", "side"];
const args = process.argv.slice(2);

if (args[0] === "--vs") {
  const [, before, after] = args;
  for (const l of LEVELS) for (const v of VIEWS) {
    const a = `docs/cloudart/${before}/${l}-${v}.jpg`, b = `docs/cloudart/${after}/${l}-${v}.jpg`;
    if (!existsSync(a) || !existsSync(b)) continue;
    execFileSync("magick", [a, "-resize", "1152x768", b, "-resize", "1152x768", "+append", "-quality", "84", `docs/cloudart/${after}/vs-${l}-${v}.jpg`]);
    console.log("sheet", `vs-${l}-${v}`);
  }
  process.exit(0);
}

const [pass = "pass-0", onlyLevels, onlyViews] = args;
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = `docs/cloudart/${pass}`;
mkdirSync(OUT, { recursive: true });
const levels = onlyLevels ? onlyLevels.split(",") : LEVELS;
const views = onlyViews ? onlyViews.split(",") : VIEWS;
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "ultra" }, gameplay: { hints: false } };

const jpg = async (page, name) => {
  const png = `${OUT}/${name}.png`;
  await page.screenshot({ path: png });
  execFileSync("magick", [png, "-quality", "86", `${OUT}/${name}.jpg`]);
  execFileSync("rm", [png]);
  console.log("shot", name);
};

for (const lv of levels) {
  for (const view of views) {
    const ctx = await browser.newContext({ viewport: { width: 1536, height: 1024 } });
    await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
    page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log("[error] " + m.text()); });
    await page.goto(`${BASE}/play.html?level=${lv}&noauto`);
    await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 120000 });
    await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(1); });
    await page.waitForTimeout(view === "play" ? 9000 : 5000);
    if (view !== "play") {
      // The whole island floating, seen from the front (diorama) or from its side, a little above.
      await page.evaluate((side) => {
        const v = window.__v2, i = v.gen.decor.island;
        v.cam.follow = null;
        v.rig.goal.set(i.cx, (v.gen.terrain.heightAt(i.cx, i.cz) || 10) - 2, i.cz);
        v.rig.target.copy(v.rig.goal);
        v.rig.yaw = side ? 2.6 : 0.8; v.rig.pitchBias = side ? -0.12 : -0.22; v.rig.zoom = v.rig.zoomGoal = side ? 0.12 : 0.02;
      }, view === "side");
      await page.waitForTimeout(4000);
    }
    await jpg(page, `${lv}-${view}`);
    await ctx.close();
  }
}
await browser.close();
