// Gate D deliverables: the Meadow's eight levels, the intro card and pause menu, the V5 Driftling
// in play, crumbling bridges and garden gates, tablet-sized shots, the WebGL fallback, the galaxy.
//   node scripts/gateD-capture.mjs [part,part…]   parts: meadow, cards, v5, mech, tablet, webgl, galaxy
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const OUT = "docs/gateD";
mkdirSync(OUT, { recursive: true });
const only = process.argv[2];
const want = (k) => !only || only.split(",").includes(k);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
// Captures run with fixed, high settings (and no first-launch auto quality).
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: true } };
async function newPage(o = {}) {
  const view = o.tablet ? { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1600, height: 1000 } };
  const ctx = await browser.newContext(view);
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` }).then(() => console.log("shot", name));
async function level(page, n, extra = "") {
  await page.goto(`http://localhost:5173/play.html?level=${n}${extra}`);
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 90000 });
  await page.waitForTimeout(3000);
}
const overview = (page, zoom = 0.1, yaw = 0.6) =>
  page.evaluate(([zoom, yaw]) => { const v = window.__v2, i = v.gen.decor.island; v.cam.follow = null; v.rig.goal.set(i.cx, v.gen.terrain.heightAt(i.cx, i.cz) || 14, i.cz); v.rig.target.copy(v.rig.goal); v.rig.yaw = yaw; v.rig.pitchBias = 0.18; v.rig.zoom = v.rig.zoomGoal = zoom; }, [zoom, yaw]);
/** Look at the middle of an edge (by index) of the current level. */
const lookEdge = (page, e, yaw, zoom, pitch = 0.15) =>
  page.evaluate(([e, yaw, zoom, pitch]) => {
    const v = window.__v2, E = v.gen.compiled.edges[e], p = E.pts[Math.floor(E.pts.length / 2)];
    v.cam.follow = null; v.rig.goal.set(p[0], p[1], p[2]); v.rig.target.copy(v.rig.goal); v.rig.yaw = yaw; v.rig.pitchBias = pitch; v.rig.zoom = v.rig.zoomGoal = zoom;
  }, [e, yaw, zoom, pitch]);
const follow = (page, i, zoom = 0.82) =>
  page.evaluate(([i, zoom]) => { const v = window.__v2; v.cam.follow = () => { const p = v.driftlings.positionOf(i); return p ? p.clone().setY(p.y + 0.4) : null; }; v.rig.zoom = v.rig.zoomGoal = zoom; }, [i, zoom]);
async function runTo(page, cond, speed = 4, timeout = 200000) {
  await page.evaluate((s) => window.__v2.setSpeed(s), speed);
  await page.waitForFunction(cond, null, { timeout });
  await page.evaluate(() => window.__v2.setSpeed(1));
}

const MEADOW = ["first-steps", "mind-the-gap", "up-and-over", "brookside-stroll", "three-hollows", "crumbling-crossing", "garden-gate", "lantern-terraces"];

if (want("meadow")) {
  const { ctx, page } = await newPage();
  for (const [k, name] of MEADOW.entries()) {
    await level(page, name);
    await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(2); });
    await overview(page);
    await page.waitForTimeout(9000);
    await shot(page, `${String(k + 1).padStart(2, "0")}-meadow-${name}`);
  }
  await ctx.close();
}

if (want("cards")) {
  const { ctx, page } = await newPage();
  await page.goto("http://localhost:5173/play.html?level=first-steps&intro");
  await page.waitForTimeout(9000);
  await shot(page, "09-intro-card");
  await page.goto("http://localhost:5173/play.html?level=crumbling-crossing&intro");
  await page.waitForTimeout(9000);
  await shot(page, "10-intro-card-new-mechanic");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(3000);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1200);
  await shot(page, "11-pause-menu");
  await ctx.close();
}

if (want("v5")) {
  const { ctx, page } = await newPage();
  await level(page, "brookside-stroll");
  await runTo(page, () => window.__v2.sim.stats.spawned >= 5, 2);
  await follow(page, 3);
  await page.waitForTimeout(2500);
  await shot(page, "12-v5-walking");
  // A wave when given a skill.
  await page.evaluate(() => { const v = window.__v2; v.select("builder"); v.send({ tick: v.sim.tick, kind: "assign", driftling: 3, skill: "builder" }); v.driftlings.onPicked(3, performance.now() / 1000); });
  await page.waitForTimeout(350);
  await shot(page, "13-v5-picked-wave");
  // The wobble at a deadly drop (Three Hollows: left alone they walk off the quick way down).
  await level(page, "three-hollows");
  await runTo(page, () => Array.from(window.__v2.view.lem.fear).some(Boolean), 2);
  const i = await page.evaluate(() => Array.from(window.__v2.view.lem.fear).findIndex(Boolean));
  await page.evaluate(() => window.__v2.setSpeed(0.25));
  await follow(page, i, 0.85);
  await page.waitForTimeout(1500);
  await shot(page, "14-v5-cliff-wobble");
  await ctx.close();
}

if (want("mech")) {
  const { ctx, page } = await newPage();
  // Crumbling Crossing left alone: four cross the old bridge, then it falls.
  await level(page, "crumbling-crossing");
  const ce = await page.evaluate(() => window.__v2.gen.compiled.edges.findIndex((e) => e.kind === "crumble"));
  await lookEdge(page, ce, 2.4, 0.72, 0.2);
  await runTo(page, () => window.__v2.sim.used.some((u) => u === 2), 2);
  await page.waitForTimeout(600);
  await shot(page, "15-crumble-two-knots-left");
  await runTo(page, () => window.__v2.sim.used.some((u) => u === 255), 2);
  await page.waitForTimeout(450);
  await shot(page, "16-crumble-falling");
  // The Garden Gate: shut, then held open by a guide on the switch.
  await level(page, "garden-gate");
  const ge = await page.evaluate(() => window.__v2.gen.compiled.edges.findIndex((e) => e.kind === "gate"));
  await lookEdge(page, ge, 2.6, 0.86, 0.3);
  await page.waitForTimeout(2500);
  await shot(page, "17-gate-shut");
  await page.evaluate(() => { window.__v2.solve(); });
  await runTo(page, () => window.__v2.sim.open.some((o, k) => o && window.__v2.gen.compiled.edges[k].kind === "gate") && window.__v2.sim.stats.saved >= 2, 2);
  await page.waitForTimeout(1500);
  await shot(page, "18-gate-held-open");
  await ctx.close();
}

if (want("tablet")) {
  const { ctx, page } = await newPage({ tablet: true });
  await page.goto("http://localhost:5173/play.html?level=garden-gate&intro");
  await page.waitForTimeout(9000);
  await shot(page, "19-tablet-intro");
  await page.goto("http://localhost:5173/play.html?level=mind-the-gap");
  await page.waitForTimeout(12000);
  await shot(page, "20-tablet-play");
  await page.goto("http://localhost:5173/galaxy.html?unlockAll");
  await page.waitForTimeout(9000);
  await shot(page, "21-tablet-galaxy");
  await ctx.close();
}

if (want("webgl")) {
  const { ctx, page } = await newPage();
  await page.goto("http://localhost:5173/play.html?level=first-steps&renderer=webgl");
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 120000 });
  await page.waitForTimeout(20000);
  await shot(page, "22-webgl-fallback");
  await ctx.close();
}

if (want("galaxy")) {
  const { ctx, page } = await newPage();
  await page.goto("http://localhost:5173/galaxy.html?unlockAll");
  await page.waitForTimeout(8000);
  await page.evaluate(() => window.__galaxy.flyTo("meadow"));
  await page.waitForTimeout(5000);
  await shot(page, "23-galaxy-meadow");
  await ctx.close();
}

await browser.close();
