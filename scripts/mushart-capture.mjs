// Mushroom Forest art pass: the four mushroom levels in play (the opening camera, the level
// running) and floating whole (the diorama framing), for before/after sheets.
//   node scripts/mushart-capture.mjs <pass> [level,level…] [play,diorama,close]
// Writes docs/mushart/<pass>/<level>-<view>.jpg. Needs the dev server (BASE).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const [pass = "before", onlyLevels, onlyViews] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = `docs/mushart/${pass}`;
mkdirSync(OUT, { recursive: true });
const LEVELS = (onlyLevels && onlyLevels !== "all" ? onlyLevels.split(",") : ["lantern-glade", "moonlit-spires", "glowcap-village", "hollow-lanterns"]);
const VIEWS = onlyViews ? onlyViews.split(",") : ["play", "diorama"];
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: false } };

async function newPage() {
  const ctx = await browser.newContext({ viewport: { width: 1536, height: 1024 } });
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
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

for (const lv of LEVELS) {
  const { ctx, page } = await newPage();
  await page.goto(`${BASE}/play.html?level=${lv}&noauto`);
  await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 120000 });
  await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(1); });
  await page.waitForTimeout(8000);
  if (VIEWS.includes("play")) await jpg(page, `${lv}-play`);
  if (VIEWS.includes("diorama")) {
    // The whole island floating, seen from the front and a little above.
    await page.evaluate(() => {
      const v = window.__v2, i = v.gen.decor.island;
      v.cam.follow = null;
      v.rig.goal.set(i.cx, (v.gen.terrain.heightAt(i.cx, i.cz) || 10) - 2, i.cz);
      v.rig.target.copy(v.rig.goal);
      v.rig.yaw = 0.8; v.rig.pitchBias = -0.22; v.rig.zoom = v.rig.zoomGoal = 0.02;
    });
    await page.waitForTimeout(3500);
    await jpg(page, `${lv}-diorama`);
  }
  if (VIEWS.includes("close")) {
    // Down among the props near home.
    await page.evaluate(() => {
      const v = window.__v2, home = v.gen.level.nodes.find((n) => n.exit), Q = 1024;
      v.cam.follow = null;
      v.rig.goal.set(home.pos[0] / Q, home.pos[1] / Q + 0.5, home.pos[2] / Q);
      v.rig.target.copy(v.rig.goal);
      v.rig.yaw = 0.5; v.rig.pitchBias = 0.15; v.rig.zoom = v.rig.zoomGoal = 0.55;
    });
    await page.waitForTimeout(3500);
    await jpg(page, `${lv}-close`);
  }
  // Up close to the forest's small life: a frog, a snail (named kit parts under "forest-life").
  for (const who of ["frog", "snail"]) {
    if (!VIEWS.includes(who)) continue;
    const found = await page.evaluate((who) => {
      const v = window.__v2;
      const life = v.scene.getObjectByName("forest-life");
      const o = life?.children.find((c) => c.name === who);
      if (!o) return false;
      const p = o.getWorldPosition(o.position.clone());
      v.cam.follow = null;
      v.rig.goal.set(p.x, p.y + 0.3, p.z);
      v.rig.target.copy(v.rig.goal);
      v.rig.yaw = 0.9; v.rig.pitchBias = 0.3; v.rig.zoom = v.rig.zoomGoal = 0.92;
      return true;
    }, who);
    if (!found) { console.log("no", who); continue; }
    await page.waitForTimeout(3000);
    await jpg(page, `${lv}-${who}`);
  }
  await ctx.close();
}
await browser.close();
