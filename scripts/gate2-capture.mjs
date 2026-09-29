// Gate 2 deliverables: stills of the level being played + a gameplay video.
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
const OUT = "docs/gate2";
mkdirSync(`${OUT}/video`, { recursive: true });
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });

async function open(video = false) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, ...(video ? { recordVideo: { dir: `${OUT}/video`, size: { width: 1600, height: 1000 } } } : {}) });
  const page = await ctx.newPage();
  await page.goto("http://localhost:5173/play.html");
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  return { ctx, page };
}
async function at(page, tick, speed = 3) {
  await page.evaluate((s) => window.__v2.setSpeed(s), speed);
  await page.waitForFunction((t) => window.__v2.sim.tick >= t || window.__v2.sim.finished, tick, { timeout: 120000 });
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(900);
}
const cam = (js) => `(()=>{const v=window.__v2; ${js}})()`;

// Stills along the golden solution.
{
  const { ctx, page } = await open();
  await page.evaluate(() => window.__v2.solve(true));
  const shots = [
    [60, "01-start", "v.rig.zoom=v.rig.zoomGoal=0.42;"],
    [470, "02-builder", "v.rig.goal.set(22,14.8,28.6); v.rig.target.copy(v.rig.goal); v.rig.yaw=1.45; v.rig.zoom=v.rig.zoomGoal=0.84;"],
    [760, "03-basher", "v.rig.goal.set(22,14.6,24.6); v.rig.target.copy(v.rig.goal); v.rig.yaw=0.55; v.rig.zoom=v.rig.zoomGoal=0.8;"],
    [1500, "04-crossing", "v.rig.goal.set(22,14.5,25.5); v.rig.target.copy(v.rig.goal); v.rig.yaw=1.35; v.rig.zoom=v.rig.zoomGoal=0.66;"],
  ];
  for (const [t, name, js] of shots) {
    await page.evaluate(cam(js));
    await at(page, t);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log("still", name);
  }
  await page.evaluate(() => window.__v2.setSpeed(4));
  await page.waitForFunction(() => window.__v2.sim.finished, null, { timeout: 120000 });
  await page.waitForTimeout(5500);
  await page.screenshot({ path: `${OUT}/05-results.png` });
  console.log("still results");
  await ctx.close();
}

// Gameplay video: the whole solution at 1.5×, with the camera easing in on the action.
{
  const { ctx, page } = await open(true);
  await page.evaluate(() => {
    const v = window.__v2;
    v.solve(true);
    v.setSpeed(1.5);
    const t0 = performance.now();
    const tick = () => {
      const s = (performance.now() - t0) / 1000;
      const k = Math.min(1, s / 5), e = k * k * (3 - 2 * k);
      v.rig.zoomGoal = 0.42 + 0.28 * e;
      v.rig.yaw = 0.95 + 0.45 * e + s * 0.01;
      v.rig.goal.set(22, 13.5 + e, 28 - 2.2 * e);
      if (!v.sim.finished) requestAnimationFrame(tick);
    };
    tick();
  });
  await page.waitForFunction(() => window.__v2.sim.finished, null, { timeout: 180000 });
  await page.waitForTimeout(6000);
  await ctx.close();
  const f = readdirSync(`${OUT}/video`).find((x) => x.endsWith(".webm"));
  renameSync(`${OUT}/video/${f}`, `${OUT}/gameplay.webm`);
  rmSync(`${OUT}/video`, { recursive: true });
  execSync(`ffmpeg -y -loglevel error -ss 2 -i ${OUT}/gameplay.webm -c:v libx264 -pix_fmt yuv420p -crf 27 -preset slow -vf scale=1280:-2 -movflags +faststart ${OUT}/gameplay.mp4`);
  console.log("video done");
}
await browser.close();
