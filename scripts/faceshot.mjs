// Close-up of a sim lemming's face over time, to check morph-target expressions animate.
// node scripts/faceshot.mjs <outPrefix> [model]
import { chromium } from "playwright-core";
const [prefix = "/tmp/face", model = "lemming_v4"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
const logs = [];
page.on("pageerror", (e) => logs.push("[pageerror] " + e.message));
await page.goto(`http://localhost:5173/play.html?model=${model}&zoom=0.99`);
await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.evaluate(() => { window.__v2.solve(true); window.__v2.setSpeed(1); });
const shots = [[300, "walk"], [560, "build"], [1000, "cheer"]];
for (const [t, name] of shots) {
  await page.waitForFunction((tt) => window.__v2.sim.tick >= tt, t, { timeout: 90000 });
  await page.evaluate((nm) => {
    const v = window.__v2, L = v.sim.lem;
    const want = nm === "build" ? 4 : nm === "cheer" ? 8 : 0;
    let i = 0;
    for (let k = 0; k < v.sim.stats.spawned; k++) if (L.state[k] === want) { i = k; break; }
    const p = v.lemmings.positionOf(i).clone();
    v.rig.focusOn(p.setY(p.y + 0.55));
    v.rig.yaw = (L.heading[i] / 4096) * Math.PI * 2 + 0.3;
  }, name);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${prefix}-${name}.png` });
}
const morph = await page.evaluate(() => {
  const out = [];
  window.__v2.lemmings.group.traverse((o) => { if (o.morphTargetInfluences && o.parent?.visible !== false) out.push(`${o.name}[${o.morphTargetInfluences.map((x) => x.toFixed(2)).join(",")}]`); });
  return out.slice(0, 4).join(" ") || "none";
});
console.log("face morphs:", morph);
console.log(logs.join("\n") || "no errors");
await browser.close();
