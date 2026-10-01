// Gate C deliverables: the UI rebuilt from rendered sprites (menu, HUD, settings, galaxy,
// editor), graphics settings side by side, every world's levels and mechanics, and a tour video.
//   node scripts/gateC-capture.mjs [part,part…]   parts: ui, gfx, worlds, mech, video
import { chromium } from "playwright-core";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
const OUT = "docs/gateC";
mkdirSync(OUT, { recursive: true });
const only = process.argv[2];
const want = (k) => !only || only.split(",").includes(k);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
async function newPage(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, ...(o.video ? { recordVideo: { dir: `${OUT}/video`, size: { width: 1600, height: 1000 } } } : {}) });
  if (o.settings) await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), o.settings);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` }).then(() => console.log("shot", name));
async function level(page, n) {
  await page.goto(`http://localhost:5173/play.html?level=${n}`);
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
}
const look = (page, x, y, z, yaw, zoom, pitch = 0.15) =>
  page.evaluate(`(()=>{const v=window.__v2; v.cam.follow=null; v.rig.goal.set(${x},${y},${z}); v.rig.target.copy(v.rig.goal); v.rig.yaw=${yaw}; v.rig.pitchBias=${pitch}; v.rig.zoom=v.rig.zoomGoal=${zoom};})()`);
/** Look at a node (by name) of the current level. */
const lookNode = (page, name, yaw, zoom, pitch = 0.15, dy = 0) =>
  page.evaluate(([name, yaw, zoom, pitch, dy]) => {
    const v = window.__v2, c = v.gen.compiled, k = c.nodeNames.indexOf(name), p = c.nodePos[k];
    v.cam.follow = null; v.rig.goal.set(p[0], p[1] + dy, p[2]); v.rig.target.copy(v.rig.goal); v.rig.yaw = yaw; v.rig.pitchBias = pitch; v.rig.zoom = v.rig.zoomGoal = zoom;
  }, [name, yaw, zoom, pitch, dy]);
const overview = (page, zoom = 0.08, yaw = 0.6) =>
  page.evaluate(([zoom, yaw]) => { const v = window.__v2, i = v.gen.decor.island; v.cam.follow = null; v.rig.goal.set(i.cx, v.gen.terrain.heightAt(i.cx, i.cz) || 14, i.cz); v.rig.target.copy(v.rig.goal); v.rig.yaw = yaw; v.rig.pitchBias = 0.18; v.rig.zoom = v.rig.zoomGoal = zoom; }, [zoom, yaw]);
/** Point the camera at the first driftling in `state` and follow it. */
const followState = (page, state, zoom = 0.62) =>
  page.evaluate(([state, zoom]) => {
    const v = window.__v2, L = v.sim.lem;
    for (let i = 0; i < v.sim.stats.spawned; i++) if (L.state[i] === state) {
      v.cam.follow = () => v.driftlings.positionOf(i)?.clone() ?? null;
      v.rig.zoom = v.rig.zoomGoal = zoom;
      return i;
    }
    return -1;
  }, [state, zoom]);
async function runTo(page, cond, speed = 4, timeout = 200000) {
  await page.evaluate((s) => window.__v2.setSpeed(s), speed);
  await page.waitForFunction(cond, null, { timeout });
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(900);
}

if (want("ui")) {
  const { ctx, page } = await newPage();
  await page.goto("http://localhost:5173/");
  await page.waitForTimeout(13000);
  await page.mouse.move(1265, 368);
  await page.waitForTimeout(700);
  await shot(page, "01-menu");
  await page.click('[data-id="settings"]');
  await page.waitForTimeout(1000);
  await shot(page, "02-settings-graphics");
  await page.click('[data-tab="audio"]');
  await page.waitForTimeout(500);
  await shot(page, "03-settings-audio");
  await page.click('[data-tab="controls"]');
  await page.waitForTimeout(500);
  await shot(page, "04-settings-controls");
  await page.goto("http://localhost:5173/galaxy.html");
  await page.waitForTimeout(9000);
  await shot(page, "05-galaxy");
  await page.evaluate(() => window.__galaxy.flyTo("mushroom"));
  await page.waitForTimeout(3500);
  const sp = await page.evaluate(() => window.__galaxy.shrineAt("lantern-glade"));
  if (sp) await page.mouse.move(sp.x, sp.y);
  await page.waitForTimeout(600);
  await shot(page, "06-galaxy-mushroom");
  await page.goto("http://localhost:5173/graph.html?file=moonlit-spires");
  await page.waitForTimeout(4500);
  await page.keyboard.press("l");
  await page.waitForTimeout(400);
  await shot(page, "07-editor");
  await ctx.close();
}
if (want("gfx")) {
  const base = { preset: "custom", renderScale: 1, upscaler: "fsr", antialias: "smaa", shadows: "high", softShadows: true, ao: true, bloom: 0.75, dof: "tilt", dofStrength: 1, godrays: 0.35, vignette: 0.55, sharpen: 0, grain: 0, exposure: 1.05, saturation: 0.18, contrast: 1, warmth: 0.06, grass: 1, haze: 1, wind: 1, fpsCap: 0, showFps: false };
  const cases = {
    "08-gfx-low": { renderScale: 0.6, antialias: "fxaa", shadows: "low", softShadows: false, ao: false, bloom: 0.5, dof: "off", godrays: 0, sharpen: 0.3, grass: 0.3 },
    "09-gfx-ultra": { antialias: "taa", shadows: "ultra", ao: true, bloom: 0.85, godrays: 0.5, grass: 1.5, sharpen: 0.1 },
    "10-gfx-lens": { dof: "lens", dofStrength: 1.4, saturation: 0.35, warmth: 0.15, contrast: 1.1 },
  };
  for (const [name, c] of Object.entries(cases)) {
    const { ctx, page } = await newPage({ settings: { graphics: { ...base, ...c } } });
    await level(page, 1);
    await look(page, 21, 14.5, 23, 0.5, 0.42, 0.2);
    await page.evaluate(() => window.__v2.setSpeed(2));
    await page.waitForTimeout(6000);
    await page.evaluate(() => window.__v2.setSpeed(0.0001));
    await page.mouse.move(1500, 500);
    await page.waitForTimeout(1500);
    await shot(page, name);
    await ctx.close();
  }
}
if (want("worlds")) {
  const { ctx, page } = await newPage();
  const tours = [
    [1, "11-meadow-brookside", 0.5], [3, "12-meadow-terraces", 0.6],
    [4, "13-crystal-glimmer-mine", 0.9], [5, "14-crystal-geode-deeps", 0.5],
    [6, "15-cloud-updraft-steps", 0.6], [7, "16-cloud-temple-of-winds", 0.4],
    [8, "17-mushroom-lantern-glade", 0.7], [9, "18-mushroom-moonlit-spires", 0.5],
  ];
  for (const [n, name, yaw] of tours) {
    await level(page, n);
    await overview(page, 0.1, yaw);
    await page.evaluate(() => window.__v2.setSpeed(3));
    await page.waitForTimeout(5000);
    await page.evaluate(() => window.__v2.setSpeed(0.0001));
    await page.mouse.move(1500, 500);
    await page.waitForTimeout(1500);
    await shot(page, name);
  }
  await ctx.close();
}
if (want("mech")) {
  const { ctx, page } = await newPage();
  // Spirit glass: before and after a lantern lights it (Lantern Glade, played by its solution).
  await level(page, 8);
  await page.evaluate(() => window.__v2.solve());
  await lookNode(page, "glassA", 0.4, 0.55, 0.22);
  await runTo(page, () => window.__v2.sim.stats.spawned > 1 && window.__v2.sim.tick > 300, 2);
  await shot(page, "19-spirit-glass-faint");
  await runTo(page, () => window.__v2.sim.open.some((o, k) => o && window.__v2.gen.level.edges[k].kind === "spirit"), 2);
  await page.evaluate(() => window.__v2.setSpeed(1));
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await shot(page, "20-spirit-glass-lit");
  // Bounce mushrooms (Moonlit Spires).
  await level(page, 9);
  await page.evaluate(() => window.__v2.solve());
  await lookNode(page, "e", 0.9, 0.5, 0.15);
  await runTo(page, () => { const v = window.__v2, L = v.sim.lem; for (let i = 0; i < v.sim.stats.spawned; i++) if (L.state[i] === 13) return true; return false; }, 3);
  await followState(page, 13, 0.45);
  await page.evaluate(() => { window.__v2.rig.pitchBias = 0.05; window.__v2.setSpeed(0.4); });
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await page.waitForTimeout(500);
  await shot(page, "21-bounce");
  // Mine cart (Glimmer Mine: guide pointing to the cart instead).
  await level(page, 4);
  await page.evaluate(() => { const v = window.__v2, c = v.gen.compiled; const f = c.nodeNames.indexOf("fork"), e = v.gen.level.edges.findIndex((E) => (E.a === f && c.nodeNames[E.b] === "cartTop") || (E.b === f && c.nodeNames[E.a] === "cartTop")); v.send({ tick: v.sim.tick, kind: "post", node: f, edge: e }); });
  await lookNode(page, "cartTop", 1.2, 0.45, 0.2);
  await runTo(page, () => { const v = window.__v2, L = v.sim.lem; for (let i = 0; i < v.sim.stats.spawned; i++) if (L.state[i] === 14) return true; return false; }, 3);
  await followState(page, 14, 0.62);
  await page.evaluate(() => window.__v2.setSpeed(0.5));
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await shot(page, "22-mine-cart");
  // Gust (Updraft Steps: umbrellas, guide pointing at the gust).
  await level(page, 6);
  await page.evaluate(() => { const v = window.__v2, c = v.gen.compiled; const f = c.nodeNames.indexOf("j1"), e = v.gen.level.edges.findIndex((E) => (E.a === f && c.nodeNames[E.b] === "gustLip") || (E.b === f && c.nodeNames[E.a] === "gustLip")); v.send({ tick: v.sim.tick, kind: "post", node: f, edge: e }); });
  // Umbrellas for those already on their way to the gust (after the signpost's guide).
  await page.evaluate(() => { const v = window.__v2, c = v.gen.compiled; const f = c.nodeNames.indexOf("j1"), e = v.gen.level.edges.findIndex((E) => (E.a === f && c.nodeNames[E.b] === "gustLip") || (E.b === f && c.nodeNames[E.a] === "gustLip")); v.__umb = setInterval(() => { for (let i = 0; i < v.sim.stats.spawned; i++) if (v.sim.lem.edge[i] === e && v.sim.canAssign(i, "floater") && v.sim.lem.state[i] === 1) v.send({ tick: v.sim.tick, kind: "assign", driftling: i, skill: "floater" }); }, 100); });
  await lookNode(page, "gustLip", 0.2, 0.42, 0.25);
  await runTo(page, () => { const v = window.__v2, L = v.sim.lem; for (let i = 0; i < v.sim.stats.spawned; i++) if (L.state[i] === 15) return true; return false; }, 3);
  await followState(page, 15, 0.5);
  await page.evaluate(() => window.__v2.setSpeed(0.5));
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__v2.setSpeed(0.0001));
  await shot(page, "23-gust");
  // HUD close-up with the guide armed at a junction (Temple of Winds), then results.
  await level(page, 7);
  await lookNode(page, "x", 0.5, 0.5, 0.2);
  await page.keyboard.press("1");
  await page.waitForTimeout(500);
  const j = await page.evaluate(() => { const v = window.__v2, k = v.gen.compiled.nodeNames.indexOf("x"); return v.arrows.junctionsOnScreen(v.rig.camera).find((q) => q.node === k); });
  if (j) await page.mouse.move(j.x + 30, j.y + 20);
  await page.waitForTimeout(600);
  const ts = await page.evaluate(() => window.__v2.arrows.targets(window.__v2.rig.camera));
  if (ts[0]) await page.mouse.move(ts[0].x, ts[0].y);
  await page.waitForTimeout(600);
  await shot(page, "24-hud-guide");
  await page.evaluate(() => window.__v2.solve());
  await page.evaluate(() => window.__v2.setSpeed(6));
  await page.waitForFunction(() => window.__v2.sim.finished, null, { timeout: 300000 });
  await page.waitForTimeout(4200);
  await shot(page, "25-results");
  await ctx.close();
}
if (want("video")) {
  rmSync(`${OUT}/video`, { recursive: true, force: true });
  const { ctx, page } = await newPage({ video: true });
  await page.goto("http://localhost:5173/");
  await page.waitForTimeout(8000);
  await page.mouse.move(1265, 520, { steps: 12 });
  await page.waitForTimeout(900);
  await page.click('[data-id="galaxy"]');
  await page.waitForTimeout(6000);
  for (const w of ["crystal", "cloud", "mushroom"]) {
    await page.evaluate((w) => window.__galaxy.flyTo(w), w);
    await page.waitForTimeout(2600);
  }
  // A quick taste of each world, played by its solution.
  for (const [n, yaw] of [[4, 0.9], [7, 0.4], [9, 0.5]]) {
    await level(page, n);
    await page.evaluate(() => window.__v2.solve());
    await overview(page, 0.2, yaw);
    await page.evaluate(() => window.__v2.setSpeed(3));
    await page.waitForTimeout(9000);
  }
  await ctx.close();
  const vids = readdirSync(`${OUT}/video`).filter((f) => f.endsWith(".webm"));
  renameSync(`${OUT}/video/${vids[vids.length - 1]}`, `${OUT}/tour.webm`);
  rmSync(`${OUT}/video`, { recursive: true, force: true });
  execSync(`ffmpeg -y -loglevel error -i ${OUT}/tour.webm -vf "scale=960:-2,fps=24" -an -c:v libx264 -pix_fmt yuv420p -crf 30 -preset slow -movflags +faststart ${OUT}/tour.mp4`);
  console.log("video tour.mp4");
}
await browser.close();
