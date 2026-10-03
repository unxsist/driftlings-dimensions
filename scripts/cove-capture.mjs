// Coral Cove captures: every cove level from the opening camera and as a whole diorama, the tide
// at work (a crowd waiting on the shore, a Driftling floated back, a raft paddling over), the
// galaxy, and the tide's intro card with its demo.
//   BASE=http://localhost:5173 node scripts/cove-capture.mjs [part,part…]
//   parts: levels, moments, galaxy, intro
// Writes docs/cove/*.jpg. Needs the dev server.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const [only] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = "docs/cove";
mkdirSync(OUT, { recursive: true });
const want = (k) => !only || only.split(",").includes(k);
const LEVELS = ["cove-low-tide", "cove-switch-islet", "cove-low-water-blast", "cove-coral-crown"];
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: false } };

async function newPage(seen = []) {
  const ctx = await browser.newContext({ viewport: { width: 1536, height: 1024 } });
  await ctx.addInitScript(([s, seen]) => {
    localStorage.setItem("driftlings.settings", JSON.stringify(s));
    localStorage.setItem("driftlings.seen", JSON.stringify(seen));
  }, [SETTINGS, seen]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log("[error] " + m.text()); });
  return { ctx, page };
}
const jpg = async (page, name) => {
  const png = `${OUT}/${name}.png`;
  await page.screenshot({ path: png });
  execFileSync("magick", [png, "-quality", "86", `${OUT}/${name}.jpg`]);
  execFileSync("rm", [png]);
  console.log("shot", name);
};
async function level(page, name, speed = 1) {
  await page.goto(`${BASE}/play.html?file=${name}&noauto`);
  await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 120000 });
  await page.evaluate((k) => { window.__v2.solve(); window.__v2.setSpeed(k); }, speed);
}
/** The whole island floating, seen from the front and a little above (the mockups' framing). */
const diorama = (page) => page.evaluate(() => {
  const v = window.__v2, i = v.gen.decor.island;
  v.cam.follow = null;
  v.rig.goal.set(i.cx, (v.gen.terrain.heightAt(i.cx, i.cz) || 10) - 2, i.cz);
  v.rig.target.copy(v.rig.goal);
  v.rig.yaw = 0.8; v.rig.pitchBias = -0.22; v.rig.zoom = v.rig.zoomGoal = 0.02;
});
/** Close in on driftling i (or the first one in a state), wherever it is now. */
const closeOn = (page, state, zoom = 0.72) => page.evaluate(([state, zoom]) => {
  const v = window.__v2, sim = v.sim;
  let i = -1;
  for (let k = 0; k < sim.stats.spawned && i < 0; k++) if (sim.lem.state[k] === state) i = k;
  if (i < 0) return null;
  const p = v.driftlings.positionOf(i);
  if (!p) return null;
  v.cam.follow = () => v.driftlings.positionOf(i);
  v.rig.goal.copy(p);
  v.rig.target.copy(p);
  v.rig.zoom = v.rig.zoomGoal = zoom;
  return i;
}, [state, zoom]);
/** Run until the sim reaches a tick (at the play speed set). */
const until = (page, tick) => page.waitForFunction((t) => window.__v2.sim.tick >= t, tick, { timeout: 180000, polling: 200 });

if (want("levels")) {
  for (const name of LEVELS) {
    const { ctx, page } = await newPage();
    await level(page, name);
    await page.waitForTimeout(9000);
    await jpg(page, `${name}-play`);
    await diorama(page);
    await page.waitForTimeout(4000);
    await jpg(page, `${name}-diorama`);
    await ctx.close();
  }
}

if (want("moments")) {
  // Low Tide: the crowd waiting on the shore at high water, then someone floated back.
  {
    const { ctx, page } = await newPage();
    await level(page, "cove-low-tide", 2);
    await until(page, 1100);
    await page.evaluate(() => window.__v2.setSpeed(1));
    if ((await closeOn(page, 20, 0.66)) !== null) {
      await page.waitForTimeout(2500);
      await jpg(page, "moment-waiting");
    }
    await ctx.close();
  }
  {
    const { ctx, page } = await newPage();
    await level(page, "cove-low-water-blast", 2);
    await until(page, 1400);
    await page.evaluate(() => window.__v2.setSpeed(1));
    for (let k = 0; k < 40; k++) {
      if ((await closeOn(page, 21, 0.7)) !== null) break;
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(700);
    await jpg(page, "moment-washed-back");
    await ctx.close();
  }
  // The Switch Islet: the raft paddling out to the islet.
  {
    const { ctx, page } = await newPage();
    await level(page, "cove-switch-islet", 2);
    for (let k = 0; k < 120; k++) {
      if ((await page.evaluate(() => [...window.__v2.sim.lem.state].includes(22)))) break;
      await page.waitForTimeout(250);
    }
    await page.evaluate(() => window.__v2.setSpeed(1));
    await page.waitForTimeout(1500);
    await closeOn(page, 22, 0.75);
    await page.waitForTimeout(2000);
    await jpg(page, "moment-paddling");
    await ctx.close();
  }
}

if (want("galaxy")) {
  const { ctx, page } = await newPage();
  await page.goto(`${BASE}/galaxy.html?unlockAll`);
  await page.waitForFunction(() => window.__galaxy && !document.getElementById("loading"), null, { timeout: 120000 });
  await page.waitForTimeout(6000);
  await jpg(page, "galaxy");
  await page.evaluate(() => window.__galaxy.flyTo("cove"));
  await page.waitForTimeout(4000);
  await jpg(page, "galaxy-cove");
  await ctx.close();
}

if (want("intro")) {
  // Each with what came before already met, so the card shows its own new thing (and its demo).
  const met = { "cove-low-tide": ["skill:guide", "mech:drop"], "cove-switch-islet": ["skill:guide", "mech:drop", "mech:tide", "mech:gate"] };
  for (const name of ["cove-low-tide", "cove-switch-islet"]) {
    const { ctx, page } = await newPage(met[name]);
    await page.goto(`${BASE}/play.html?file=${name}&noauto&intro`);
    await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 120000 });
    await page.waitForTimeout(9000);
    await jpg(page, `${name}-intro`);
    await ctx.close();
  }
}
await browser.close();
