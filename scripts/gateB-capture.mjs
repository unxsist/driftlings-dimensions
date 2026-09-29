// Gate B deliverables: the main menu, settings, the galaxy, the lantern-felt HUD, guide
// signposts, picking, results, the level editor — and a walkthrough video.
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
const OUT = "docs/gateB";
rmSync(`${OUT}/video`, { recursive: true, force: true });
mkdirSync(`${OUT}/video`, { recursive: true });
const only = process.argv[2];
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const ctxOpts = (video) => ({ viewport: { width: 1600, height: 1000 }, ...(video ? { recordVideo: { dir: `${OUT}/video`, size: { width: 1600, height: 1000 } } } : {}) });
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` }).then(() => console.log("shot", name));
async function newPage(video = false) {
  const ctx = await browser.newContext(ctxOpts(video));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  return { ctx, page };
}
async function level(page, n) {
  await page.goto(`http://localhost:5173/play.html?level=${n}`);
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
}
const look = (page, x, y, z, yaw, zoom, pitch = 0.15) =>
  page.evaluate(`(()=>{const v=window.__v2; v.cam.follow=null; v.rig.goal.set(${x},${y},${z}); v.rig.target.copy(v.rig.goal); v.rig.yaw=${yaw}; v.rig.pitchBias=${pitch}; v.rig.zoom=v.rig.zoomGoal=${zoom};})()`);
/** Screen position of a world point (a node by name, or a lemming). */
const nodeScreen = (page, name) => page.evaluate((name) => {
  const v = window.__v2, k = v.gen.compiled.nodeNames.indexOf(name), p = v.gen.level.nodes[k].pos;
  return v.arrows.junctionsOnScreen(v.rig.camera).find((j) => j.node === k) ?? null;
}, name);
const want = (k) => !only || only.split(",").includes(k);

if (want("menu")) {
  const { ctx, page } = await newPage();
  await page.goto("http://localhost:5173/");
  await page.waitForTimeout(12000);
  await page.mouse.move(330, 490);
  await page.waitForTimeout(600);
  await shot(page, "01-menu");
  await page.click('[data-id="settings"]');
  await page.waitForTimeout(900);
  await shot(page, "02-settings-graphics");
  await page.click('[data-tab="audio"]');
  await page.waitForTimeout(400);
  await shot(page, "03-settings-audio");
  await page.click('[data-tab="controls"]');
  await page.waitForTimeout(400);
  await shot(page, "04-settings-controls");
  await ctx.close();
}
if (want("galaxy")) {
  const { ctx, page } = await newPage();
  await page.goto("http://localhost:5173/galaxy.html");
  await page.waitForTimeout(8000);
  await shot(page, "05-galaxy");
  await page.evaluate(() => window.__galaxy.flyTo("meadow"));
  await page.waitForTimeout(3500);
  await page.mouse.move(800, 470);
  await page.waitForTimeout(500);
  await shot(page, "06-galaxy-meadow");
  await ctx.close();
}
if (want("play")) {
  const { ctx, page } = await newPage();
  await level(page, 1);
  // The fork, close: bring the guide in hand and point at the junction.
  await look(page, 21, 14.5, 23, 0.55, 0.5, 0.18);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.keyboard.press("1");
  await page.waitForTimeout(600);
  let j = await nodeScreen(page, "fork");
  await page.mouse.move(j.x + 30, j.y + 20);
  await page.waitForTimeout(500);
  const ts = await page.evaluate(() => window.__v2.arrows.targets(window.__v2.rig.camera));
  const edgeTo = await page.evaluate(() => { const v = window.__v2, c = v.gen.compiled; const f = c.nodeNames.indexOf("fork"), b = c.nodeNames.indexOf("bank"); return v.gen.level.edges.findIndex((e) => (e.a === f && e.b === b) || (e.b === f && e.a === b)); });
  const a = ts.find((t) => t.edge === edgeTo);
  await page.mouse.move(a.x, a.y);
  await page.waitForTimeout(500);
  await shot(page, "07-guide-arrows");
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(300);
  // A builder for the first lemming (through the real picking: hover it, click).
  await page.keyboard.press("2");
  await page.evaluate(() => window.__v2.setSpeed(1));
  await page.waitForFunction(() => window.__v2.sim.stats.spawned > 0 && window.__v2.sim.lem.state[0] === 1, null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(400);
  const lp = await page.evaluate(() => { const v = window.__v2, p = v.lemmings.positionOf(0).clone(); p.y += 0.5; p.project(v.rig.camera); return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight }; });
  await page.mouse.move(lp.x + 26, lp.y + 18); // a near miss still finds it
  await page.waitForTimeout(500);
  await shot(page, "08-picking");
  await page.mouse.down(); await page.mouse.up();
  await page.evaluate(() => window.__v2.setSpeed(3));
  await page.waitForFunction(() => window.__v2.sim.guideAt(window.__v2.gen.compiled.nodeNames.indexOf("fork")) >= 0, null, { timeout: 60000 });
  await page.waitForTimeout(3500);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.mouse.move(1500, 500);
  await page.waitForTimeout(800);
  await shot(page, "09-guide-standing");
  await look(page, 30, 14, 27, 0.4, 0.3, 0.2);
  await page.evaluate(() => window.__v2.setSpeed(1));
  await page.waitForTimeout(4000);
  await shot(page, "10-hud");
  await page.evaluate(() => window.__v2.setSpeed(6));
  await page.waitForFunction(() => window.__v2.sim.finished, null, { timeout: 240000 });
  await page.waitForTimeout(4000);
  await shot(page, "11-results");
  console.log("brookside:", await page.evaluate(() => JSON.stringify(window.__v2.sim.stats)));
  await ctx.close();
}
if (want("editor")) {
  const { ctx, page } = await newPage();
  await page.goto("http://localhost:5173/graph.html?file=lantern-terraces");
  await page.waitForTimeout(4000);
  await page.evaluate(() => { const e = window.__editor; });
  await shot(page, "12-editor");
  await page.keyboard.press("l");
  await page.waitForTimeout(300);
  await shot(page, "13-editor-links");
  await page.keyboard.press("?");
  await page.waitForTimeout(400);
  await shot(page, "14-editor-help");
  await ctx.close();
}
if (want("video")) {
  // Menu → galaxy → the Meadow → Brookside Stroll, played by hand with a signpost.
  const { ctx, page } = await newPage(true);
  await page.goto("http://localhost:5173/");
  await page.waitForTimeout(9000);
  await page.mouse.move(330, 320, { steps: 12 });
  await page.waitForTimeout(700);
  await page.mouse.move(330, 490, { steps: 12 });
  await page.waitForTimeout(900);
  await page.click('[data-id="galaxy"]');
  await page.waitForTimeout(7000);
  await page.evaluate(() => window.__galaxy.flyTo("meadow"));
  await page.waitForTimeout(3500);
  const sp = await page.evaluate(() => window.__galaxy.shrineAt("brookside-stroll"));
  await page.mouse.move(sp.x, sp.y, { steps: 15 });
  await page.waitForTimeout(1500);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 90000 });
  await page.waitForTimeout(1200);
  await look(page, 21, 14.5, 23, 0.55, 0.45, 0.18);
  await page.keyboard.press("1");
  await page.waitForTimeout(800);
  let j = await nodeScreen(page, "fork");
  await page.mouse.move(j.x + 40, j.y + 40, { steps: 15 });
  await page.waitForTimeout(700);
  const ts = await page.evaluate(() => window.__v2.arrows.targets(window.__v2.rig.camera));
  const edgeTo = await page.evaluate(() => { const v = window.__v2, c = v.gen.compiled; const f = c.nodeNames.indexOf("fork"), b = c.nodeNames.indexOf("bank"); return v.gen.level.edges.findIndex((e) => (e.a === f && e.b === b) || (e.b === f && e.a === b)); });
  const a = ts.find((t) => t.edge === edgeTo);
  await page.mouse.move(a.x, a.y, { steps: 12 });
  await page.waitForTimeout(700);
  await page.mouse.click(a.x, a.y);
  await page.waitForTimeout(600);
  await page.keyboard.press("2");
  await page.waitForFunction(() => window.__v2.sim.stats.spawned > 0 && window.__v2.sim.lem.state[0] === 1, null, { timeout: 30000 });
  await page.waitForTimeout(900);
  const lp = await page.evaluate(() => { const v = window.__v2, p = v.lemmings.positionOf(0).clone(); p.y += 0.5; p.project(v.rig.camera); return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight }; });
  await page.mouse.move(lp.x + 20, lp.y + 12, { steps: 8 });
  await page.waitForTimeout(400);
  await page.mouse.click(lp.x + 20, lp.y + 12);
  await page.mouse.move(1400, 600, { steps: 10 });
  await page.evaluate(() => window.__v2.setSpeed(2));
  await page.waitForTimeout(9000);
  await look(page, 30, 14, 27, 0.35, 0.32, 0.2);
  await page.waitForTimeout(12000);
  await ctx.close();
  const vids = readdirSync(`${OUT}/video`).filter((f) => f.endsWith(".webm"));
  renameSync(`${OUT}/video/${vids[vids.length - 1]}`, `${OUT}/walkthrough.webm`);
  rmSync(`${OUT}/video`, { recursive: true, force: true });
  execSync(`ffmpeg -y -loglevel error -i ${OUT}/walkthrough.webm -vf "scale=960:-2,fps=24" -an -c:v libx264 -pix_fmt yuv420p -crf 30 -preset slow -movflags +faststart ${OUT}/walkthrough.mp4`);
  console.log("video walkthrough.mp4");
}
await browser.close();
