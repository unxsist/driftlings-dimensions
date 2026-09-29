// A 6-second follow-cam walking clip per lemming variant, then stitched into a 2×2 grid.
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
const OUT = "docs/gate2/variants";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
for (const m of ["lemming", "lemming_v1", "lemming_v2", "lemming_v3"]) {
  const dir = `${OUT}/tmp-${m}`;
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 800, height: 600 }, recordVideo: { dir, size: { width: 800, height: 600 } } });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:5173/play.html?model=${m}`);
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 });
  await page.evaluate(() => {
    const v = window.__v2;
    document.querySelector(".fh").style.display = "none";
    v.solve();
    v.setSpeed(3);
  });
  await page.waitForFunction(() => window.__v2.sim.tick >= 120, null, { timeout: 60000 });
  await page.evaluate(() => {
    const v = window.__v2;
    v.setSpeed(1);
    const f = () => {
      const p = v.lemmings.positionOf(0);
      if (p) { v.rig.goal.set(p.x, p.y + 0.45, p.z); v.rig.target.lerp(v.rig.goal, 0.3); }
      requestAnimationFrame(f);
    };
    v.rig.yaw = 1.6; v.rig.pitchBias = 0.22; v.rig.zoom = v.rig.zoomGoal = 0.985;
    f();
  });
  await page.waitForTimeout(8000);
  await ctx.close();
  const f = readdirSync(dir).find((x) => x.endsWith(".webm"));
  renameSync(`${dir}/${f}`, `${OUT}/${m}.webm`);
  rmSync(dir, { recursive: true });
  console.log("clip", m);
}
await browser.close();
process.exit(0);
execSync(`ffmpeg -y -loglevel error ${L("lemming")} ${L("lemming_v1")} ${L("lemming_v2")} ${L("lemming_v3")} -filter_complex "` +
  `[0:v]drawtext=text='Current':x=20:y=20:fontsize=32:fontcolor=white:box=1:boxcolor=black@0.35:boxborderw=8[a];` +
  `[1:v]drawtext=text='V1 Refined plush':x=20:y=20:fontsize=32:fontcolor=white:box=1:boxcolor=black@0.35:boxborderw=8[b];` +
  `[2:v]drawtext=text='V2 Woodland spirit':x=20:y=20:fontsize=32:fontcolor=white:box=1:boxcolor=black@0.35:boxborderw=8[c];` +
  `[3:v]drawtext=text='V3 Classic crafted':x=20:y=20:fontsize=32:fontcolor=white:box=1:boxcolor=black@0.35:boxborderw=8[d];` +
  `[a][b]hstack[top];[c][d]hstack[bot];[top][bot]vstack" -c:v libx264 -pix_fmt yuv420p -crf 26 -preset slow -movflags +faststart ${OUT}/compare.mp4`);
console.log("grid done");
