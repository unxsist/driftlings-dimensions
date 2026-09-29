// Skill markers up close: a bomber's countdown, a climber-floater's badges and kit, a builder's planks.
import { chromium } from "playwright-core";
const out = process.argv[2] ?? "/tmp/kit";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
await page.goto("http://localhost:5173/play.html?level=hollow");
await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.evaluate(() => { window.__v2.start(); window.__v2.setSpeed(3); });
// Three lemmings down and walking on the plateau.
await page.waitForFunction(() => { const s = window.__v2.sim; if (s.stats.spawned < 3) return false; for (let i = 0; i < 3; i++) if (s.lem.state[i] !== 0) return false; return true; }, null, { timeout: 60000 });
await page.evaluate(() => {
  const v = window.__v2;
  v.assign(0, "bomber"); v.assign(1, "climber"); v.assign(1, "floater"); v.assign(2, "builder");
  v.setSpeed(1);
});
await page.waitForTimeout(900);
await page.evaluate(() => {
  const v = window.__v2, ps = [0, 1, 2].map((i) => v.lemmings.positionOf(i)).filter(Boolean);
  const c = ps.reduce((a, p) => a.add(p), ps[0].clone().multiplyScalar(0)).multiplyScalar(1 / ps.length);
  v.rig.goal.copy(c.setY(c.y + 0.5)); v.rig.target.copy(v.rig.goal); v.rig.zoomGoal = v.rig.zoom = 0.64; v.rig.yaw = 0.6; v.rig.pitchBias = 0.25;
  v.setSpeed(0.0001);
});
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}.png` });
await browser.close();
