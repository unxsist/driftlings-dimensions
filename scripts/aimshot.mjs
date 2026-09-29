// Arm each skill over a live lemming and capture the shape ghost + verdict tag.
// node scripts/aimshot.mjs <outPrefix> [tick] [skills] [lemming]
import { chromium } from "playwright-core";
const [prefix = "/tmp/aim", tickArg = "300", skillsArg = "digger,builder,basher,bomber,turner,blocker,climber", lemArg = "0"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on("pageerror", (e) => logs.push("[pageerror] " + e.message));
page.on("console", (m) => (m.type() === "error" && !m.text().includes("404") ? logs.push("[error] " + m.text()) : null));
await page.goto(`http://localhost:5173/play.html${process.env.QS ?? "?zoom=0.62"}`);
await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.evaluate((solve) => { if (solve) window.__v2.solve(true); else window.__v2.start(); window.__v2.setSpeed(3); }, !!process.env.SOLVE);
await page.waitForFunction((t) => window.__v2.sim.tick >= t, Number(tickArg), { timeout: 60000 });
await page.evaluate(() => window.__v2.setSpeed(0.0001));
const order = ["builder", "basher", "digger", "blocker", "climber", "floater", "bomber", "turner"];
// A number, or "z<value>": the walking lemming closest to that z (e.g. z24.9 = at the ridge).
const lem = lemArg.startsWith("z")
  ? await page.evaluate((zz) => {
      const L = window.__v2.sim.lem;
      let best = 0, bd = 1e9;
      for (let i = 0; i < window.__v2.sim.stats.spawned; i++) if (L.state[i] === 0 && Math.abs(L.z[i] / 1024 - zz) < bd) { bd = Math.abs(L.z[i] / 1024 - zz); best = i; }
      return best;
    }, Number(lemArg.slice(1)))
  : Number(lemArg);
for (const s of skillsArg.split(",")) {
  await page.keyboard.press(String(order.indexOf(s) + 1));
  const at = await page.evaluate((i) => {
    const v = window.__v2, p = v.lemmings.positionOf(i).clone();
    v.rig.focusOn(p.clone().setY(p.y + 0.5));
    return null;
  }, lem);
  await page.waitForTimeout(900);
  const xy = await page.evaluate((i) => {
    const v = window.__v2, p = v.lemmings.positionOf(i).clone().setY(v.lemmings.positionOf(i).y + 0.5).project(v.rig.camera);
    return [(p.x * 0.5 + 0.5) * innerWidth, (-p.y * 0.5 + 0.5) * innerHeight];
  }, lem);
  await page.mouse.move(xy[0] + 6, xy[1] + 4);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${prefix}-${s}.png` });
  console.log(s, await page.evaluate(() => document.querySelector(".fh .tip")?.textContent));
}
if (process.env.CLICK) {
  await page.mouse.down();
  await page.mouse.up();
  await page.evaluate(() => window.__v2.setSpeed(1));
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${prefix}-assigned.png` });
}
console.log(logs.filter((l) => !l.includes("rtt()")).slice(0, 8).join("\n") || "no errors");
await browser.close();
