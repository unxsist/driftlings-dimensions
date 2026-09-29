// Real-mouse check for Gate 2: click the first lemming at the brook bank → it becomes a builder.
import { chromium } from "playwright-core";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("http://localhost:5173/play.html");
await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
await page.waitForTimeout(1000);
await page.evaluate(() => window.__v2.setSpeed(3));
await page.waitForFunction(() => window.__v2.sim.stats.spawned > 0 && window.__v2.sim.lem.z[0] / 1024 < 30.3, null, { timeout: 60000 });
await page.evaluate(() => window.__v2.setSpeed(0.0001));
await page.waitForTimeout(300);
const p = await page.evaluate(() => {
  const v = window.__v2, pos = v.lemmings.positionOf(0);
  const s = pos.clone(); s.y += 0.45; s.project(v.rig.camera);
  return { x: (s.x * 0.5 + 0.5) * innerWidth, y: (-s.y * 0.5 + 0.5) * innerHeight };
});
await page.mouse.move(p.x, p.y);
await page.waitForTimeout(200);
await page.mouse.down();
await page.mouse.up();
await page.evaluate(() => window.__v2.setSpeed(1));
await page.waitForTimeout(1500);
const r = await page.evaluate(() => ({ state: window.__v2.sim.lem.state[0], builders: window.__v2.sim.skills.builder, inputs: window.__v2.inputs.length }));
console.log("after click:", JSON.stringify(r), "(state 4 = builder)");
await page.screenshot({ path: "/tmp/e2e2.png" });
console.log(errors.length ? errors.join("\n") : "no errors");
await browser.close();
