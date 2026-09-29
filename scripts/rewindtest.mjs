// Play the golden solution as a player, rewind mid-run, check the sim matches a fresh
// re-simulation and the run still finishes and verifies.
import { chromium } from "playwright-core";
const out = process.argv[2] ?? "/tmp/rw";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on("pageerror", (e) => logs.push("[pageerror] " + e.message));
await page.addInitScript(() => (window.__asPlayer = true));
await page.goto(`http://localhost:5173/play.html${process.env.QS ?? ""}`);
await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.evaluate(() => { window.__v2.solve(true); window.__v2.setSpeed(4); });
await page.waitForFunction((t) => window.__v2.sim.tick >= t, Number(process.env.AT ?? 900), { timeout: 60000 });
await page.evaluate(() => window.__v2.setSpeed(0.0001));
const before = await page.evaluate(() => ({ tick: window.__v2.sim.tick, inputs: window.__v2.inputs.length }));
await page.keyboard.press("z");
await page.waitForTimeout(1200);
const after = await page.evaluate(() => ({ tick: window.__v2.sim.tick, inputs: window.__v2.inputs.length, hash: window.__v2.sim.hash(), check: window.__v2.resimHash() }));
console.log("before", JSON.stringify(before), "after", JSON.stringify(after), after.hash === after.check ? "HASH OK" : "HASH MISMATCH");
await page.screenshot({ path: `${out}-after.png` });
// Continue as the player: replay the rest of the golden solution by hand.
await page.evaluate(() => { window.__v2.solve(true, true); window.__v2.setSpeed(4); });
await page.waitForFunction(() => window.__v2.sim.finished, null, { timeout: 120000 });
await page.waitForTimeout(5000);
console.log("result", await page.evaluate(() => `saved ${window.__v2.sim.stats.saved} · ${document.querySelector(".fh .card .note")?.textContent}`));
console.log(logs.join("\n") || "no errors");
await browser.close();
