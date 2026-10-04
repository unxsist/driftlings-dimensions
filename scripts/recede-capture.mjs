// The far islands (world/backdrop.ts) receding into each world's air: for one level of every
// world, the opening play view (with its HUD), and the island framed wide as a diorama from two
// sides, out past it to the far isles.
//   node scripts/recede-capture.mjs <pass> [world,world…] [--query "a=1"] [--preset ultra]
// worlds: meadow, crystal, cloud, mushroom, cove. Writes docs/backdrop/<pass>/<world>-*.jpg, and a
// sheet per view (<view>-sheet.jpg) once every world is there. Needs the dev server (BASE).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  if (i < 0) return d;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const extra = opt("query", "");
const preset = opt("preset", "ultra");
const [pass = "pass", only] = args;
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = `docs/backdrop/${pass}`;
mkdirSync(OUT, { recursive: true });
const WORLDS = {
  meadow: "brookside-stroll",
  crystal: "geode-deeps",
  cloud: "temple-of-winds",
  mushroom: "glowcap-village",
  cove: "cove-coral-crown",
};
const want = (k) => !only || only.split(",").includes(k);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });

const jpg = async (page, name) => {
  const png = `${OUT}/${name}.png`;
  await page.screenshot({ path: png });
  execFileSync("magick", [png, "-quality", "86", `${OUT}/${name}.jpg`]);
  rmSync(png);
  console.log("shot", name);
};
/** The whole island floating, framed wide from `yaw`, a little above (the lookdev diorama). */
async function wide(page, yaw, pitch = -0.2) {
  await page.evaluate(([yaw, pitch]) => {
    const v = window.__v2, i = v.gen.decor.island;
    v.cam.follow = null;
    v.rig.goal.set(i.cx, (v.gen.terrain.heightAt(i.cx, i.cz) || 10) - 2, i.cz);
    v.rig.target.copy(v.rig.goal);
    v.rig.yaw = yaw; v.rig.pitchBias = pitch; v.rig.zoom = v.rig.zoomGoal = 0.02;
  }, [yaw, pitch]);
  await page.waitForTimeout(3500);
}

for (const [world, level] of Object.entries(WORLDS)) {
  if (!want(world)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), { graphics: { preset }, gameplay: { hints: false } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${world}] pageerror ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log(`[${world}] ${m.text()}`); });
  await page.goto(`${BASE}/play.html?level=${level}&noauto${extra ? `&${extra}` : ""}`);
  await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 180000 });
  await page.evaluate(() => { window.__v2.solve?.(); window.__v2.setSpeed?.(1); });
  await page.waitForTimeout(7000);
  await jpg(page, `${world}-play`);
  // The wide views without the HUD (the island and the sky past it).
  await page.addStyleTag({ content: "body > *:not(#c) { visibility: hidden !important; }" });
  await wide(page, 0.8);
  await jpg(page, `${world}-wide`);
  await wide(page, 3.9, -0.1);
  await jpg(page, `${world}-wide-2`);
  await ctx.close();
}
await browser.close();
// A sheet per view, once all five worlds are there.
for (const view of ["play", "wide", "wide-2"]) {
  const files = Object.keys(WORLDS).map((w) => `${OUT}/${w}-${view}.jpg`);
  if (files.every((f) => existsSync(f))) {
    const row = (fs) => ["(", ...fs, "-resize", "720x450", "+append", ")"];
    execFileSync("magick", [...row(files.slice(0, 3)), ...row(files.slice(3)), "-background", "#2a1e30", "-append", "-quality", "84", `${OUT}/${view}-sheet.jpg`]);
    console.log("sheet", view);
  }
}
