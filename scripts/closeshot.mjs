// Close-zoom look check: frame lemming 0 at lemming level under several URL look overrides.
// node scripts/closeshot.mjs <outPrefix> "label:qs" ["label:qs" ...]
import { chromium } from "playwright-core";
const [prefix, ...variants] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
for (const v of variants) {
  const [label, qs] = v.split(":");
  const page = await browser.newPage({ viewport: { width: 1200, height: 750 } });
  await page.goto(`http://localhost:5173/play.html?zoom=${process.env.ZOOM ?? 0.99}${qs ? "&" + qs : ""}`);
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.__v2.start(); window.__v2.setSpeed(3); });
  await page.waitForFunction(() => window.__v2.sim.tick >= 330, null, { timeout: 60000 });
  await page.evaluate((yawOff) => {
    const v = window.__v2; v.setSpeed(0.0001);
    const p = v.lemmings.positionOf(0).clone();
    v.rig.focusOn(p.setY(p.y + 0.4));
    v.rig.yaw = (v.sim.lem.heading[0] / 4096) * Math.PI * 2 + yawOff;
  }, Number(process.env.YAW ?? 0.5));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${prefix}-${label}.png` });
  await page.close();
}
await browser.close();
