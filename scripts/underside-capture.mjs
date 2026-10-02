// The islands' undersides: each level framed whole like the HUD mockup (from the front and a
// little above, the root hanging below), for comparing passes.
//   node scripts/underside-capture.mjs <pass> [level,level…]
// Writes docs/underside/<pass>/<level>.jpg. Needs the dev server (BASE). `BEFORE=<pass>` also
// writes before/after sheets (docs/underside/<pass>/vs-<level>.jpg) against that pass. LOW=1
// aims at the root's middle; BARE=1 hides the HUD.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";

const LEVELS = ["sunset-meadow", "first-steps", "garden-gate", "geode-deeps", "glimmer-mine", "temple-of-winds", "glowcap-village", "title-island"];
const [pass = "pass-0", only] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = `docs/underside/${pass}`;
mkdirSync(OUT, { recursive: true });
const levels = only ? only.split(",") : LEVELS;
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: false } };

for (const name of levels) {
  const ctx = await browser.newContext({ viewport: { width: 1536, height: 1024 } });
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name}] pageerror ${e.message}`));
  page.on("console", (m) => {
    const t = m.text();
    if ((m.type() === "error" && !t.includes("rtt()")) || t.startsWith("[terrain] bake") || t.startsWith("[underside]")) console.log(`[${name}] ${t}`);
  });
  await page.goto(`${BASE}/play.html?file=${name}&noauto`);
  await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 180000 });
  await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(1); });
  await page.waitForTimeout(5000);
  await page.evaluate(([low, bare]) => {
    const v = window.__v2, i = v.gen.decor.island;
    v.cam.follow = null;
    const r = Math.max(i.rx, i.rz);
    // LOW=1: aimed lower, at the root's middle (the default matches the earlier passes).
    const y = (v.gen.terrain.heightAt(i.cx, i.cz) || 16) - 5;
    v.rig.goal.set(i.cx, low && v.gen.terrain.root ? v.gen.terrain.root.rim - 9 : y, i.cz);
    // Aimed inside the rock: keep the cutaway window shut.
    v.cutaway.on.value = 0;
    // BARE=1: the world alone, no HUD.
    if (bare) for (const el of document.body.children) if (el.tagName !== "CANVAS") el.style.visibility = "hidden";
    v.rig.target.copy(v.rig.goal);
    v.rig.yaw = 0.8; v.rig.pitchBias = -0.3;
    // Big islands from further off.
    v.rig.zoom = v.rig.zoomGoal = Math.max(0, Math.min(0.08, 0.08 - (r - 14) * 0.01));
  }, [!!process.env.LOW, !!process.env.BARE]);
  await page.waitForTimeout(4000);
  const png = `${OUT}/${name}.png`;
  await page.screenshot({ path: png });
  execFileSync("magick", [png, "-quality", "86", `${OUT}/${name}.jpg`]);
  execFileSync("rm", [png]);
  console.log("shot", name);
  const before = process.env.BEFORE && `docs/underside/${process.env.BEFORE}/${name}.jpg`;
  if (before && existsSync(before)) {
    execFileSync("magick", [before, "-resize", "1152x768", `${OUT}/${name}.jpg`, "-resize", "1152x768", "+append", "-quality", "84", `${OUT}/vs-${name}.jpg`]);
    console.log("sheet", `vs-${name}`);
  }
  await ctx.close();
}
await browser.close();
