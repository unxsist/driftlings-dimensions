// Gate 1 deliverables: curated stills + a fly-through video (→ GIF) of the meadow brook scene.
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync } from "node:fs";

const OUT = "docs/gate1";
mkdirSync(`${OUT}/video`, { recursive: true });
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const W = 1600, H = 1000;

async function open(url, video = false) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, ...(video ? { recordVideo: { dir: `${OUT}/video`, size: { width: W, height: H } } } : {}) });
  const page = await ctx.newPage();
  await page.goto(url);
  await page.waitForFunction(() => window.__v2 && window.__v2.parade, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  return { ctx, page };
}

const shots = [
  ["01-overview", 0.53, `v.rig.yaw=1.15; v.rig.zoom=v.rig.zoomGoal=0.2;`],
  ["02-bridge", 0.5, `v.rig.goal.set(29,14.4,24.6); v.rig.target.copy(v.rig.goal); v.rig.yaw=1.35; v.rig.zoom=v.rig.zoomGoal=0.62;`],
  ["03-lemming-closeup", 0.5, `v.freezeParade(true); const p=v.parade.positions()[6]; const w=v.walkerYaw(6); v.rig.goal.set(p.x,p.y+0.5,p.z); v.rig.target.copy(v.rig.goal); v.rig.yaw=w+0.3; v.rig.pitchBias=0.12; v.rig.zoom=v.rig.zoomGoal=0.95;`],
  ["04-waterfall", 0.45, `v.rig.goal.set(51,9,19.5); v.rig.target.copy(v.rig.goal); v.rig.yaw=1.9; v.rig.pitchBias=-0.12; v.rig.zoom=v.rig.zoomGoal=0.45;`],
  ["05-godrays-tree", 0.38, `v.rig.goal.set(19,17,15); v.rig.target.copy(v.rig.goal); v.rig.yaw=Math.atan2(v.sunDir.x,v.sunDir.z)+Math.PI+0.35; v.rig.pitchBias=-0.12; v.rig.zoom=v.rig.zoomGoal=0.55; v.look.godrays.value=1.2; v.lowHaze();`],
  ["06-dusk-fireflies", 0.1, `v.rig.goal.set(33,14.5,30); v.rig.target.copy(v.rig.goal); v.rig.yaw=1.2; v.rig.zoom=v.rig.zoomGoal=0.55; v.look.bloomStrength.value=1.1;`],
];
for (const [name, tod, js] of shots) {
  const { ctx, page } = await open(`http://localhost:5173/beauty.html?nopanel`);
  await page.evaluate(`(()=>{const v=window.__v2; v.setTimeOfDay(${tod}); ${js} })()`);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log("still", name);
  await ctx.close();
}

// Fly-through: overview → glide in to a lemming crossing the bridge → golden hour slides into dusk.
{
  const { ctx, page } = await open(`http://localhost:5173/beauty.html?nopanel`, true);
  await page.evaluate(`(()=>{
    const v = window.__v2; const t0 = performance.now();
    v.setTimeOfDay(0.55);
    const tick = () => {
      const s = (performance.now() - t0) / 1000;
      const k = Math.min(1, s / 7), e = k * k * (3 - 2 * k);
      v.rig.yaw = 1.15 + 0.5 * e + s * 0.02;
      v.rig.zoomGoal = 0.2 + 0.7 * e;
      const p = v.parade.positions()[4];
      v.rig.goal.set(32 + (p.x - 32) * e, 11 + (p.y + 0.4 - 11) * e, 22 + (p.z - 22) * e);
      if (s > 8) { const d = Math.min(1, (s - 8) / 5); v.setTimeOfDay(0.55 - 0.47 * d); v.rig.zoomGoal = 0.9 - 0.45 * d; }
      if (s < 14) requestAnimationFrame(tick);
    };
    tick();
  })()`);
  await page.waitForTimeout(14500);
  await ctx.close();
  const f = readdirSync(`${OUT}/video`).find((x) => x.endsWith(".webm"));
  renameSync(`${OUT}/video/${f}`, `${OUT}/flythrough.webm`);
  execSync(`ffmpeg -y -loglevel error -ss 1.5 -i ${OUT}/flythrough.webm -vf "fps=15,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192[p];[b][p]paletteuse=dither=sierra2_4a" ${OUT}/flythrough.gif`);
  execSync(`ffmpeg -y -loglevel error -i ${OUT}/flythrough.webm -c:v libx264 -pix_fmt yuv420p -crf 20 ${OUT}/flythrough.mp4`);
  console.log("video done");
}
await browser.close();
