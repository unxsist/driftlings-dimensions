// A close look at one spot of a level (for art passes): node scripts/cloudlook.mjs <level> <x> <z> <yaw> <zoom> <out.png> [pitchBias] [waitMs]
// Plays the level's solution for a few seconds, then frames (x, z) at the given yaw and zoom (0 overview … 1 close).
// Prints what the Cloud Sea decor placed. Needs the dev server (BASE, default http://localhost:5173).
import { chromium } from "playwright-core";

const [level, x, z, yaw, zoom, out, pitch = "0", wait = "6000"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "ultra" }, gameplay: { hints: false } })));
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log("[error] " + m.text()); });
await page.goto(`${process.env.BASE ?? "http://localhost:5173"}/play.html?level=${level}&noauto`);
await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 120000 });
await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(1); });
await page.waitForTimeout(4000);
const placed = await page.evaluate(([x, z, yaw, zoom, pitch]) => {
  const v = window.__v2;
  v.cam.follow = null;
  v.rig.goal.set(x, v.gen.terrain.heightAt(x, z), z);
  v.rig.target.copy(v.rig.goal);
  v.rig.yaw = yaw; v.rig.pitchBias = pitch; v.rig.zoom = v.rig.zoomGoal = zoom;
  return v.scene.getObjectByName("cloud-gardens")?.userData.placed ?? [];
}, [Number(x), Number(z), Number(yaw), Number(zoom), Number(pitch)]);
await page.waitForTimeout(Number(wait));
await page.screenshot({ path: out });
await browser.close();
console.log(placed.join(" | "));
console.log(out);
