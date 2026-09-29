// Gate 3b deliverables: Echo Mere stills + a directed gameplay video that flips phases.
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
const OUT = "docs/gate3b";
mkdirSync(`${OUT}/video`, { recursive: true });
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });

async function open(video = false) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, ...(video ? { recordVideo: { dir: `${OUT}/video`, size: { width: 1600, height: 1000 } } } : {}) });
  await ctx.addInitScript(() => (window.__asPlayer = true));
  const page = await ctx.newPage();
  await page.goto("http://localhost:5173/play.html?level=echo");
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  return { ctx, page };
}
async function at(page, tick, speed = 3) {
  await page.evaluate((s) => window.__v2.setSpeed(s), speed);
  // Run fast until just before the moment, then at the requested pace.
  await page.evaluate(() => window.__v2.setSpeed(3));
  await page.waitForFunction((t) => window.__v2.sim.tick >= t - 40 || window.__v2.sim.finished, tick, { timeout: 120000 });
  await page.evaluate((s) => window.__v2.setSpeed(s), speed);
  await page.waitForFunction((t) => window.__v2.sim.tick >= t || window.__v2.sim.finished, tick, { timeout: 120000 });
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(speed < 2 ? 0 : 900);
}
const cam = (js) => `(()=>{const v=window.__v2; ${js}})()`;
const look = (x, y, z, yaw, zoom, pitch = 0.2) => cam(`v.rig.goal.set(${x},${y},${z}); v.rig.target.copy(v.rig.goal); v.rig.yaw=${yaw}; v.rig.pitchBias=${pitch}; v.rig.zoom=v.rig.zoomGoal=${zoom};`);

// Stills along the golden solution.
{
  const { ctx, page } = await open();
  await page.evaluate(() => window.__v2.solve(true));
  await page.evaluate(look(21, 14.6, 18, 0.3, 0.46, 0.28));
  await at(page, 200);
  await page.screenshot({ path: `${OUT}/01-overview.png` });
  console.log("still overview");

  // Arm the phaser (key 1) over the lead lemming as it nears the ruin.
  await page.evaluate(look(12.5, 14.6, 18, 0.5, 0.78));
  await at(page, 520);
  await page.keyboard.press("1");
  for (let k = 0; k < 3; k++) {
    const xy = await page.evaluate(() => { const v = window.__v2, p = v.lemmings.positionOf(0).clone(); p.y += 0.5; p.project(v.rig.camera); return [(p.x * 0.5 + 0.5) * innerWidth, (-p.y * 0.5 + 0.5) * innerHeight]; });
    await page.mouse.move(xy[0] + 4, xy[1] + 4);
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/02-aim.png` });
  await page.mouse.move(5, 500);
  console.log("still aim");

  await page.evaluate(look(22.5, 14.6, 18, 0.45, 0.7, 0.3));
  await at(page, 1180);
  await page.screenshot({ path: `${OUT}/03-now.png` });
  await page.keyboard.press("Tab");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/04-echo.png` });
  console.log("still now/echo");
  await page.evaluate(look(25, 14.6, 18, 0.2, 0.62, 0.3));
  await at(page, 1900);
  await page.screenshot({ path: `${OUT}/05-crossing-echo.png` });
  await page.keyboard.press("Tab");
  await page.waitForTimeout(1200);
  await page.evaluate(look(31, 15.4, 18, -0.55, 0.64, 0.18));
  await at(page, 2200);
  await page.screenshot({ path: `${OUT}/06-whirligig.png` });
  console.log("still crossing/whirligig");
  await page.evaluate(() => window.__v2.setSpeed(4));
  await page.waitForFunction(() => window.__v2.sim.finished, null, { timeout: 120000 });
  await page.waitForTimeout(5500);
  await page.screenshot({ path: `${OUT}/07-results.png` });
  console.log("still results");
  await ctx.close();
}

// Gameplay video: a director camera that follows the bomber, then the boulder, then the crowd.
{
  const { ctx, page } = await open(true);
  await page.evaluate(() => {
    const v = window.__v2;
    v.solve(true);
    v.setSpeed(1.5);
    const Q = 1024;
    let fx = 14, fy = 14.6, fz = 18, zoom = 0.46, yaw = 0.3;
    // Peek into the echo while the builder works, and again as the crowd crosses.
    const echoWindows = [[1000, 1400], [1750, 2050]];
    const tick = () => {
      const sim = v.sim, L = sim.lem;
      let lead = -1;
      for (let i = 0; i < sim.stats.spawned; i++) if ((L.state[i] === 0 || L.state[i] === 4) && (lead < 0 || L.x[i] > L.x[lead])) lead = i;
      let tx = 21, ty = 14.6, tz = 18, tzoom = 0.5;
      if (lead >= 0) { tx = Math.min(31, L.x[lead] / Q + 1); ty = L.y[lead] / Q + 0.4; tzoom = 0.6; }
      const k = 0.035;
      fx += (tx - fx) * k; fy += (ty - fy) * k; fz += (tz - fz) * k;
      zoom += (tzoom - zoom) * 0.02; yaw += (0.35 - yaw) * 0.02;
      v.rig.goal.set(fx, fy, fz);
      v.rig.zoomGoal = zoom;
      v.rig.yaw = yaw;
      v.rig.pitchBias = 0.32;
      const inEcho = echoWindows.some(([a, b]) => sim.tick >= a && sim.tick < b);
      if (inEcho !== v.isEcho()) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
      if (!sim.finished) requestAnimationFrame(tick);
    };
    tick();
  });
  await page.waitForFunction(() => window.__v2.sim.finished, null, { timeout: 240000 });
  await page.waitForTimeout(6000);
  await ctx.close();
  const f = readdirSync(`${OUT}/video`).find((x) => x.endsWith(".webm"));
  renameSync(`${OUT}/video/${f}`, `${OUT}/gameplay.webm`);
  rmSync(`${OUT}/video`, { recursive: true });
  execSync(`ffmpeg -y -loglevel error -ss 2 -i ${OUT}/gameplay.webm -c:v libx264 -pix_fmt yuv420p -crf 27 -preset slow -vf scale=1280:-2 -movflags +faststart ${OUT}/gameplay.mp4`);
  console.log("video done");
}
await browser.close();
