// Low camera behind a bank: the cutaway should open a clean window onto the lemmings.
import { chromium } from "playwright-core";
const out = process.argv[2] ?? "/tmp/cut";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1200, height: 750 } });
page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
await page.goto("http://localhost:5173/play.html?level=hollow");
await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
await page.evaluate(() => { const v = window.__v2; v.solve(true); v.setSpeed(3); });
await page.waitForFunction(() => window.__v2.sim.tick > 900, null, { timeout: 60000 });
await page.evaluate(() => { const v = window.__v2; v.setSpeed(0.0001); v.rig.goal.set(24, 15.4, 20); v.rig.target.copy(v.rig.goal); v.rig.zoomGoal = v.rig.zoom = 0.72; v.rig.yaw = 0.05; v.rig.pitchBias = 0.05; });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${out}.png` });
await browser.close();
