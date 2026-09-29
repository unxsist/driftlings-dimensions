// Gate A deliverables: each meadow level in play (its reference solution), the score screen,
// the level-graph page, the camera test page, and a gameplay video of Three Hollows.
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
const OUT = "docs/gateA";
mkdirSync(`${OUT}/video`, { recursive: true });
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });

async function open(qs, video = false) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, ...(video ? { recordVideo: { dir: `${OUT}/video`, size: { width: 1600, height: 1000 } } } : {}) });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  await page.goto(`http://localhost:5173/play.html${qs}`);
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__v2.solve());
  return { ctx, page };
}
const look = (page, x, y, z, yaw, zoom, pitch = 0.15) =>
  page.evaluate(`(()=>{const v=window.__v2; v.rig.goal.set(${x},${y},${z}); v.rig.target.copy(v.rig.goal); v.rig.yaw=${yaw}; v.rig.pitchBias=${pitch}; v.rig.zoom=v.rig.zoomGoal=${zoom};})()`);
async function at(page, tick, speed = 3) {
  await page.evaluate((s) => window.__v2.setSpeed(s), speed);
  await page.waitForFunction((t) => window.__v2.sim.tick >= t || window.__v2.sim.finished, tick, { timeout: 240000 });
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(900);
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` }).then(() => console.log("shot", name));
async function results(page, name) {
  await page.evaluate(() => window.__v2.setSpeed(4));
  await page.waitForFunction(() => window.__v2.sim.finished, null, { timeout: 300000 });
  await page.waitForTimeout(4200);
  await shot(page, name);
}

// Brookside Stroll: the guide at the fork, the builder's bridge over the ravine.
{
  const { ctx, page } = await open("?level=1");
  await look(page, 27, 15, 24, 0.5, 0.12, 0.2);
  await at(page, 500);
  await shot(page, "01-brookside-overview");
  await look(page, 26, 14.5, 26, 0.9, 0.5, 0.2);
  await at(page, 1250);
  await shot(page, "02-brookside-guide-bridge");
  await results(page, "03-brookside-results");
  await ctx.close();
}
// Three Hollows: the drop (floaters), the hill (the basher's tunnel).
{
  const { ctx, page } = await open("?level=2");
  await look(page, 38, 16, 34, 0.4, 0.08, 0.25);
  await at(page, 400);
  await shot(page, "04-hollows-overview");
  await look(page, 30, 17, 35, 1.3, 0.5, 0.1);
  await at(page, 1180);
  await shot(page, "05-hollows-floaters");
  await look(page, 38.5, 18.5, 17, 0.2, 0.52, 0.2);
  await at(page, 2150);
  await shot(page, "06-hollows-tunnel");
  await results(page, "07-hollows-results");
  await ctx.close();
}
// Lantern Terraces: three tiers, the float-stone lift, the dig into the cave.
{
  const { ctx, page } = await open("?level=3");
  await look(page, 44, 18, 38, 0.6, 0.02, 0.3);
  await at(page, 400);
  await shot(page, "08-terraces-overview");
  await look(page, 33, 18, 50, 0.9, 0.5, 0.2);
  await at(page, 1250);
  await shot(page, "09-terraces-dig");
  await look(page, 33, 18, 25, 2.3, 0.45, 0.05);
  await at(page, 1300);
  await shot(page, "10-terraces-lift");
  await look(page, 74, 22, 36, -1.3, 0.45, 0.1);
  await at(page, 4200);
  await shot(page, "11-terraces-home");
  await results(page, "12-terraces-results");
  await ctx.close();
}
// The portal close up.
{
  const { ctx, page } = await open("?level=1");
  await look(page, 9, 15.5, 22, 1.9, 0.72, 0.0);
  await at(page, 160, 1);
  await shot(page, "13-portal");
  await ctx.close();
}
// Level-graph page and camera page.
{
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await ctx.newPage();
  for (const f of ["three-hollows", "lantern-terraces"]) {
    await page.goto(`http://localhost:5173/graph.html?file=${f}`);
    await page.waitForTimeout(6000);
    await shot(page, `14-graph-${f}`);
  }
  await page.goto("http://localhost:5173/camera.html");
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  await shot(page, "15-camera-page");
  await ctx.close();
}
// Video: Three Hollows, played by its solution, the camera drifting over the action.
{
  const { ctx, page } = await open("?level=2", true);
  await look(page, 24, 20, 30, 0.8, 0.3, 0.2);
  await page.evaluate(() => {
    const v = window.__v2;
    v.setSpeed(2);
    const t0 = performance.now();
    // A slow drift: fork → drop → hill → valley → home.
    const keys = [[0, 22, 20, 30, 0.8, 0.35], [9, 27, 18, 33, 1.2, 0.45], [16, 35, 17.5, 20, 0.4, 0.4], [26, 50, 14.5, 30, 0.2, 0.32], [36, 63, 15, 31, -0.6, 0.42], [48, 63, 15, 31, -0.6, 0.42]];
    const tick = () => {
      const s = (performance.now() - t0) / 1000;
      let k = 0;
      while (k < keys.length - 2 && keys[k + 1][0] < s) k++;
      const a = keys[k], b = keys[k + 1], f = Math.min(1, Math.max(0, (s - a[0]) / (b[0] - a[0])));
      const e = f * f * (3 - 2 * f);
      const L = (i) => a[i] + (b[i] - a[i]) * e;
      v.rig.goal.set(L(1), L(2), L(3));
      v.rig.yaw = L(4);
      v.rig.zoomGoal = L(5);
      if (s < 50) requestAnimationFrame(tick);
    };
    tick();
  });
  await page.waitForTimeout(51000);
  await ctx.close();
  const vids = readdirSync(`${OUT}/video`).filter((f) => f.endsWith(".webm"));
  renameSync(`${OUT}/video/${vids[vids.length - 1]}`, `${OUT}/gameplay.webm`);
  rmSync(`${OUT}/video`, { recursive: true, force: true });
  execSync(`ffmpeg -y -loglevel error -i ${OUT}/gameplay.webm -vf "scale=960:-2,fps=24" -an -c:v libx264 -pix_fmt yuv420p -crf 30 -preset slow -movflags +faststart ${OUT}/gameplay.mp4`);
  console.log("video gameplay.mp4");
}
await browser.close();
