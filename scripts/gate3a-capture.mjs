// Gate 3a deliverables: Tumbledown Hollow stills + a directed gameplay video.
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
const OUT = "docs/gate3a";
mkdirSync(`${OUT}/video`, { recursive: true });
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });

async function open(video = false) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, ...(video ? { recordVideo: { dir: `${OUT}/video`, size: { width: 1600, height: 1000 } } } : {}) });
  await ctx.addInitScript(() => (window.__asPlayer = true));
  const page = await ctx.newPage();
  await page.goto("http://localhost:5173/play.html?level=hollow");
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
  await at(page, 90);
  await page.screenshot({ path: `${OUT}/01-overview.png` });
  console.log("still overview");

  // Aim the bomber: arm the skill (key 7) and hover the lead lemming so the blast dome shows.
  await page.evaluate(look(13.5, 16.4, 20, 0.55, 0.78));
  await at(page, 296);
  await page.keyboard.press("7");
  for (let k = 0; k < 3; k++) {
    const xy = await page.evaluate(() => { const v = window.__v2, p = v.lemmings.positionOf(0).clone(); p.y += 0.5; p.project(v.rig.camera); return [(p.x * 0.5 + 0.5) * innerWidth, (-p.y * 0.5 + 0.5) * innerHeight]; });
    await page.mouse.move(xy[0] + 4, xy[1] + 4);
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/02-aim.png` });
  await page.mouse.move(5, 500);
  console.log("still aim");

  const shots = [
    [620, "03-blast", look(18.8, 16.6, 20, 0.55, 0.7)],
    [880, "04-tumble", look(26.5, 15.4, 20, 0.45, 0.72)],
    [984, "05-crash", look(31.6, 15.2, 20, 0.55, 0.62)],
    [1500, "06-through", look(34.5, 14.4, 20, 0.35, 0.74)],
  ];
  for (const [t, name, js] of shots) {
    await page.evaluate(js);
    // Dust and debris run in real time, so catch blast and crash the moment they happen.
    const quick = name === "03-blast" || name === "05-crash";
    await at(page, t, quick ? 1 : 3);
    await page.waitForTimeout(quick ? 60 : 500);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log("still", name);
  }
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
    v.setSpeed(1.25);
    const Q = 1024;
    const t0 = performance.now();
    let fx = 22, fy = 16, fz = 20, zoom = 0.42, yaw = 0.2;
    const tick = () => {
      const s = (performance.now() - t0) / 1000;
      const sim = v.sim, B = sim.bodies, L = sim.lem;
      let tx = 24, ty = 16.5, tz = 20, tzoom = 0.46, tyaw = 0.2 - s * 0.01;
      if (s > 3) {
        if (B.state[1] === 1 && B.y(1) / Q > 12.5) {
          // The boulder is loose: ride along with it.
          tx = B.x(1) / Q + 1.5; ty = B.y(1) / Q; tzoom = 0.56; tyaw = -0.25;
        } else if (sim.tick < 640) {
          // Follow the bomber to the boulder.
          tx = (L.x[0] / Q + 19.6) / 2; ty = 16.4; tzoom = 0.58; tyaw = -0.1;
        } else {
          // Afterwards: the lead walker on its way home.
          let lead = -1;
          for (let i = 0; i < sim.stats.spawned; i++) if (L.state[i] === 0 && (lead < 0 || L.x[i] > L.x[lead])) lead = i;
          if (lead >= 0) { tx = L.x[lead] / Q; ty = L.y[lead] / Q + 0.4; tzoom = 0.66; tyaw = 0.1; }
        }
      }
      const k = 0.04;
      fx += (tx - fx) * k; fy += (ty - fy) * k; fz += (tz - fz) * k;
      zoom += (tzoom - zoom) * 0.02; yaw += (tyaw - yaw) * 0.02;
      v.rig.goal.set(fx, fy, fz);
      v.rig.zoomGoal = zoom;
      v.rig.yaw = yaw;
      v.rig.pitchBias = 0.48;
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
