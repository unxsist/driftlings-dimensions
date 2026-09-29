// Gate 3c deliverables: Topsy Isle stills and a follow-cam video of one lemming's trip —
// over the brink, down the cliff, along the underside, home to the hanging lantern tree.
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
const OUT = "docs/gate3c";
mkdirSync(`${OUT}/video`, { recursive: true });
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });

async function open(video = false) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, ...(video ? { recordVideo: { dir: `${OUT}/video`, size: { width: 1600, height: 1000 } } } : {}) });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  await page.goto("http://localhost:5173/play.html?level=4&seed=1");
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__v2.solve(true));
  return { ctx, page };
}
const look = (page, x, y, z, yaw, zoom, pitch) =>
  page.evaluate(`(()=>{const v=window.__v2; v.rig.goal.set(${x},${y},${z}); v.rig.target.copy(v.rig.goal); v.rig.yaw=${yaw}; v.rig.pitchBias=${pitch}; v.rig.zoom=v.rig.zoomGoal=${zoom};})()`);
async function at(page, cond, speed = 3) {
  await page.evaluate((s) => window.__v2.setSpeed(s), speed);
  await page.waitForFunction(cond, null, { timeout: 180000 });
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(900);
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` }).then(() => console.log("shot", name));

{
  const { ctx, page } = await open();
  await look(page, 26, 16, 18, 0.75, 0.3, 0.1);
  await at(page, () => window.__v2.sim.tick >= 1200);
  await shot(page, "01-topsy-overview");
  // The first lemming over the brink, walking down the cliff face.
  await look(page, 40, 15.5, 18, 1.25, 0.66, 0.0);
  await at(page, () => { const L = window.__v2.sim.lem; for (let i = 0; i < window.__v2.sim.stats.spawned; i++) if (L.grav[i] === 2 && L.state[i] === 0 && L.y[i] < 16.2 * 1024) return true; return false; }, 1);
  await shot(page, "02-down-the-cliff");
  // Upside down along the underside.
  await look(page, 32, 11.5, 18, 0.9, 0.55, -1.0);
  await at(page, () => { const L = window.__v2.sim.lem; let n = 0; for (let i = 0; i < window.__v2.sim.stats.spawned; i++) if (L.grav[i] === 1 && L.state[i] === 0) n++; return n >= 3; }, 3);
  await shot(page, "03-underside");
  // The hero at the ridge, just after the blast.
  await look(page, 27.5, 11.5, 18, 1.1, 0.62, -0.95);
  await at(page, () => window.__v2.sim.stats.dead >= 1 && window.__v2.sim.tick > 2500, 2);
  await page.evaluate(() => window.__v2.setSpeed(0.5));
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(300);
  await shot(page, "04-ridge-blast");
  // Home: the lantern tree hanging beneath the island.
  await look(page, 15, 11, 18, 0.7, 0.58, -0.85);
  await at(page, () => window.__v2.sim.stats.saved >= 3, 3);
  await shot(page, "05-hanging-tree");
  await ctx.close();
}

// Video: follow one lemming's whole trip (a camera that turns with its world).
{
  const { ctx, page } = await open(true);
  await look(page, 22, 16, 18, 0.75, 0.32, 0.1);
  await page.evaluate(() => window.__v2.setSpeed(2));
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const v = window.__v2;
    let bias = v.rig.pitchBias;
    const tick = () => {
      const L = v.sim.lem, i = 1;
      if (v.sim.stats.spawned > i && L.state[i] < 8) {
        const p = v.lemmings.positionOf(i);
        if (p) {
          v.rig.goal.copy(p);
          const g = L.grav[i];
          const want = g === 1 ? -1.0 : g === 2 ? 0.0 : 0.25;
          bias += (want - bias) * 0.03;
          v.rig.pitchBias = bias;
          v.rig.zoomGoal += (0.66 - v.rig.zoomGoal) * 0.02;
          v.rig.yaw += ((g === 0 ? 0.9 : 1.2) - v.rig.yaw) * 0.02;
        }
      }
      requestAnimationFrame(tick);
    };
    tick();
  });
  await page.waitForFunction(() => window.__v2.sim.lem.state[1] === 9 || window.__v2.sim.tick > 7000, null, { timeout: 240000 });
  await page.waitForTimeout(2500);
  await ctx.close();
  const vids = readdirSync(`${OUT}/video`).filter((f) => f.endsWith(".webm"));
  renameSync(`${OUT}/video/${vids[vids.length - 1]}`, `${OUT}/trip.webm`);
  rmSync(`${OUT}/video`, { recursive: true, force: true });
  execSync(`ffmpeg -y -loglevel error -i ${OUT}/trip.webm -vf "scale=1200:-2,fps=30" -c:v libx264 -pix_fmt yuv420p -crf 26 ${OUT}/trip.mp4`);
  console.log("video trip.mp4");
}
await browser.close();
