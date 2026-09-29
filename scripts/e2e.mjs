// End-to-end check: real mouse clicks assign skills through the picking path.
import { chromium } from "playwright-core";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await page.goto("http://localhost:5173");
await page.waitForTimeout(2500);
await page.evaluate(() => window.__lr.playById("meadow-4"));
await page.waitForTimeout(3500);
// Find lemming 0 on screen.
const pos = await page.evaluate(() => {
  const d = window.__lr.currentDiorama();
  const p = d.lemmings.worldPos(0);
  const v = d.toWorld(p).project(d.camera);
  return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
});
await page.mouse.move(pos.x, pos.y);
await page.waitForTimeout(100);
await page.mouse.down();
await page.mouse.up();
await page.waitForTimeout(300);
const r1 = await page.evaluate(() => ({ state: window.__lr.currentDiorama().session.sim.lem.state[0], blockers: window.__lr.currentDiorama().session.sim.skills.blocker }));
console.log("after click:", JSON.stringify(r1), "(state 3 = blocker)");
// Keyboard: pause, speed, rotate, rewind.
await page.keyboard.press("Space");
const paused = await page.evaluate(() => window.__lr.currentDiorama().session.paused);
await page.keyboard.press("Space");
await page.keyboard.press("f");
await page.keyboard.press("e");
await page.waitForTimeout(3000);
const before = await page.evaluate(() => window.__lr.currentDiorama().session.sim.tick);
await page.keyboard.press("r");
await page.waitForTimeout(100);
const after = await page.evaluate(() => ({ tick: window.__lr.currentDiorama().session.sim.tick, snap: window.__lr.currentDiorama().session.sim.snap, speed: window.__lr.currentDiorama().session.speed, charges: window.__lr.currentDiorama().session.rewindCharges }));
console.log("paused:", paused, "before rewind:", before, "after:", JSON.stringify(after));
await page.screenshot({ path: "/tmp/lr-e2e.png" });
console.log(errors.length ? errors.join("\n") : "no errors");
await browser.close();
