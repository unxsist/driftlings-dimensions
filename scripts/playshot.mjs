// Play the Gate 2 level headlessly and capture frames at given sim ticks.
// node scripts/playshot.mjs <outPrefix> <speed> <tick,tick,...> ["js per shot"]
import { chromium } from "playwright-core";
const [prefix, speed = "2", ticksArg = "600", setupJs = ""] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on("pageerror", (e) => logs.push("[pageerror] " + e.message));
page.on("console", (m) => (m.type() === "error" && !m.text().includes("404") ? logs.push("[error] " + m.text()) : null));
if (process.env.AS_PLAYER) await page.addInitScript(() => (window.__asPlayer = true));
await page.goto(`http://localhost:5173/play.html${process.env.QS ?? ""}`);
await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.evaluate(`(()=>{ const v = window.__v2; v.solve(!!window.__asPlayer); v.setSpeed(${speed}); ${setupJs} })()`);
for (const t of ticksArg.split(",").map(Number)) {
  await page.waitForFunction((tt) => window.__v2.sim.tick >= tt || window.__v2.sim.finished, t, { timeout: 120000 });
  await page.evaluate(`window.__v2.setSpeed(0.0001)`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${prefix}-${t}.png` });
  console.log("shot", t, await page.evaluate(() => `tick ${window.__v2.sim.tick} saved ${window.__v2.sim.stats.saved} dead ${window.__v2.sim.stats.dead}`));
  await page.evaluate(`window.__v2.setSpeed(${speed})`);
}
if (process.env.RESULTS) {
  await page.evaluate(`window.__v2.setSpeed(4)`);
  await page.waitForFunction(() => window.__v2.sim.finished, null, { timeout: 120000 });
  await page.waitForTimeout(5000);
  await page.screenshot({ path: `${prefix}-results.png` });
  console.log("results", await page.evaluate(() => document.querySelector(".fh .card .note")?.textContent));
}
console.log(logs.filter((l) => !l.includes("rtt()")).slice(0, 10).join("\n") || "no errors");
await browser.close();
