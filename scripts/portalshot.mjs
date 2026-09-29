// Portals: the sky swirl with a lemming drifting down in a bubble, and the whirligig exit.
import { chromium } from "playwright-core";
const out = process.argv[2] ?? "/tmp/portal";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
async function level(qs, fn) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  await page.goto(`http://localhost:5173/play.html${qs}`);
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await fn(page);
  await page.close();
}
const until = (page, cond, speed = 3) => page.evaluate((s) => window.__v2.setSpeed(s), speed).then(() => page.waitForFunction(cond, null, { timeout: 120000 }));
const look = (page, js) => page.evaluate(`(()=>{const v=window.__v2; ${js}; v.rig.target.copy(v.rig.goal);})()`);
await level("", async (page) => {
  await page.evaluate(() => window.__v2.solve(true));
  const e = await page.evaluate(() => { const L = window.__v2.sim.level.entrances[0].pos; return [L[0] / 1024, L[1] / 1024, L[2] / 1024]; });
  await look(page, `v.rig.goal.set(${e[0]}, ${e[1] - 2.2}, ${e[2]}); v.rig.yaw = 0.9; v.rig.pitchBias = 0.05; v.rig.zoom = v.rig.zoomGoal = 0.72`);
  await until(page, () => window.__v2.sim.tick >= 100, 1);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}-swirl.png` });
  const x = await page.evaluate(() => { const L = window.__v2.sim.level.exits[0].pos; return [L[0] / 1024, L[1] / 1024, L[2] / 1024]; });
  await look(page, `v.rig.goal.set(${x[0]}, ${x[1] + 1.2}, ${x[2]}); v.rig.yaw = 0.6; v.rig.pitchBias = 0.1; v.rig.zoom = v.rig.zoomGoal = 0.74`);
  await until(page, () => window.__v2.sim.stats.saved >= 2, 3);
  await page.evaluate(() => window.__v2.setSpeed(0.4));
  await page.waitForFunction(() => { const L = window.__v2.sim.lem; for (let i = 0; i < window.__v2.sim.stats.spawned; i++) if (L.state[i] === 8 && L.timer[i] < 16) return true; return false; }, null, { timeout: 60000 });
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}-whirligig.png` });
});
await level("?level=hollow", async (page) => {
  await page.evaluate(() => window.__v2.solve(true));
  const x = await page.evaluate(() => { const L = window.__v2.sim.level.exits[0].pos; return [L[0] / 1024, L[1] / 1024, L[2] / 1024]; });
  await look(page, `v.rig.goal.set(${x[0] - 2}, ${x[1] + 1}, ${x[2]}); v.rig.yaw = 0.2; v.rig.pitchBias = 0.3; v.rig.zoom = v.rig.zoomGoal = 0.62`);
  await page.evaluate(() => { window.__gulp = false; });
  await until(page, () => window.__v2.sim.bodies.state[1] === 2, 2);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${out}-gulp.png` });
});
await browser.close();
