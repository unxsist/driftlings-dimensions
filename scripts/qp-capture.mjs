// Quality-pass review stills: each reworked level mid-play along its golden solution, plus
// close-ups of the magic whirl entrance and the lantern tree exit.
// node scripts/qp-capture.mjs   (needs the game dev server on :5173)
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const OUT = "docs/qp";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });

async function level(qs, fn) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  await page.goto(`http://localhost:5173/play.html${qs}`);
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__v2.solve(true));
  await fn(page);
  await page.close();
}
const look = (page, x, y, z, yaw, zoom, pitch = 0.2) =>
  page.evaluate(`(()=>{const v=window.__v2; v.rig.goal.set(${x},${y},${z}); v.rig.target.copy(v.rig.goal); v.rig.yaw=${yaw}; v.rig.pitchBias=${pitch}; v.rig.zoom=v.rig.zoomGoal=${zoom};})()`);
async function at(page, cond, speed = 3) {
  await page.evaluate((s) => window.__v2.setSpeed(s), speed);
  await page.waitForFunction(cond, null, { timeout: 180000 });
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(900);
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` }).then(() => console.log("shot", name));

// Meadow Brook: wanderers spread over the south meadow toward both fords; later, both bridges.
await level("?level=1&seed=2", async (page) => {
  await look(page, 22, 14, 27, 0.35, 0.3, 0.2);
  await at(page, () => window.__v2.sim.tick >= 1250);
  await shot(page, "01-meadow-wander");
  await look(page, 20, 14, 26, 0.2, 0.52, 0.25);
  await at(page, () => window.__v2.sim.tick >= 3300);
  await shot(page, "02-meadow-fords");
});

// Tumbledown Hollow: the high path and its stone gate; then the hero's blast in the gully.
await level("?level=2&seed=1", async (page) => {
  await look(page, 19, 17, 15, 0.1, 0.5, 0.35);
  await at(page, () => window.__v2.sim.tick >= 1900);
  await shot(page, "03-hollow-highpath");
  await look(page, 22, 15, 20, 0.3, 0.45, 0.25);
  await at(page, () => window.__v2.sim.bodies.state[1] === 2, 2);
  await page.evaluate(() => window.__v2.setSpeed(0.6));
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(400);
  await shot(page, "04-hollow-boulder");
});

// Lantern Mere: two lantern bearers hold the spirit bridges lit while the crowd crosses.
await level("?level=3&seed=1", async (page) => {
  await look(page, 27, 14.5, 19, 0.25, 0.25, 0.25);
  await at(page, () => window.__v2.sim.tick >= 2300);
  await shot(page, "05-mere-bridges");
  await look(page, 27, 14.5, 11, 0.4, 0.68, 0.2);
  await at(page, () => window.__v2.sim.tick >= 2700);
  await shot(page, "06-mere-closeup");
});

// Portals: the magic whirl with a lemming drifting down; the lantern tree as someone gets home.
await level("?level=1&seed=3", async (page) => {
  const e = await page.evaluate(() => { const L = window.__v2.sim.level.entrances[0].pos; return [L[0] / 1024, L[1] / 1024, L[2] / 1024]; });
  await look(page, e[0], e[1] - 2.2, e[2], 0.9, 0.72, 0.05);
  await at(page, () => window.__v2.sim.tick >= 110, 1);
  await shot(page, "07-whirl");
  const x = await page.evaluate(() => { const L = window.__v2.sim.level.exits[0].pos; return [L[0] / 1024, L[1] / 1024, L[2] / 1024]; });
  await look(page, x[0], x[1] + 1.4, x[2], 0.6, 0.7, 0.12);
  await at(page, () => window.__v2.sim.stats.saved >= 2, 3);
  await shot(page, "08-lantern-tree");
});
await browser.close();
