// Give nearby lemmings a mix of skills and capture how they read (markers + kit).
import { chromium } from "playwright-core";
const out = process.argv[2] ?? "/tmp/kit";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
await page.goto("http://localhost:5173/play.html");
await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.evaluate(() => { window.__v2.start(); window.__v2.setSpeed(3); });
await page.waitForFunction(() => window.__v2.sim.stats.spawned >= 3 && window.__v2.sim.tick > 560, null, { timeout: 60000 });
await page.evaluate(() => {
  const v = window.__v2;
  v.assign(0, "builder"); v.assign(1, "climber"); v.assign(1, "floater"); v.assign(2, "bomber");
  v.setSpeed(1);
});
await page.waitForTimeout(1600);
await page.evaluate(() => { const v = window.__v2; let i = [1, 2, 0].find((k) => v.lemmings.positionOf(k)) ?? 0; const p = v.lemmings.positionOf(i).clone(); v.rig.goal.copy(p.setY(p.y + 0.4)); v.rig.target.copy(v.rig.goal); v.rig.zoomGoal = v.rig.zoom = 0.78; v.rig.yaw = 2.4; v.setSpeed(0.0001); });
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}-close.png` });
await page.evaluate(() => { const v = window.__v2; v.rig.zoomGoal = v.rig.zoom = 0.5; });
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}-mid.png` });
await browser.close();
