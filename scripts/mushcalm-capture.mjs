// The Mushroom forest's calm pass: the four Mushroom levels and one level from each other world,
// in play and floating whole, at their default time of day, measured.
//   node scripts/mushcalm-capture.mjs <pass> [level,level…|all|mushroom] [play,diorama] [desk,tab] [--galaxy]
// Writes docs/mushroom-calm/<pass>/<level>-<view>[-tab].jpg and stats.json: the frame's mean luma,
// the share of blown-out (luma > 0.9) and near-black (< 0.06) pixels, how much of the frame the
// bloom lights (with and without bloom, the Driftlings paused), and the scene's census (local
// lights, glowing geometry, particles, props). Needs the dev server (BASE, default :5173).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const galaxy = process.argv.includes("--galaxy");
const [pass = "before", onlyLevels = "all", onlyViews = "play,diorama", onlySizes = "desk"] = args;
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = `docs/mushroom-calm/${pass}`;
mkdirSync(OUT, { recursive: true });
const MUSHROOM = ["lantern-glade", "moonlit-spires", "glowcap-village", "hollow-lanterns"];
const OTHERS = ["brookside-stroll", "prism-hall", "temple-of-winds", "cove-coral-crown"];
const LEVELS = onlyLevels === "all" ? [...MUSHROOM, ...OTHERS] : onlyLevels === "mushroom" ? MUSHROOM : onlyLevels === "none" ? [] : onlyLevels.split(",");
const VIEWS = onlyViews.split(",");
const SIZES = { desk: { width: 1440, height: 900 }, tab: { width: 1180, height: 820 } };
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: false } };
const statsFile = `${OUT}/stats.json`;
const stats = existsSync(statsFile) ? JSON.parse(readFileSync(statsFile, "utf8")) : {};

const magick = (...a) => execFileSync("magick", a).toString().trim();
/**
 * Luma statistics of a frame (0 … 1), and what the bloom adds to it (a frame without bloom). Only
 * the band between the HUD's top and bottom (24 % … 80 % of the height) is measured: the world.
 */
function measure(png, noBloom, band = true) {
  const [w, h] = magick(png, "-format", "%w %h", "info:").split(" ").map(Number);
  const luma = [...(band ? ["-crop", `${w}x${Math.round(h * 0.56)}+0+${Math.round(h * 0.24)}`, "+repage"] : []), "-grayscale", "Rec709Luma"];
  const m = {
    luma: Number(magick(png, ...luma, "-format", "%[fx:mean]", "info:")),
    blown: Number(magick(png, ...luma, "-threshold", "90%", "-format", "%[fx:mean]", "info:")),
    dark: Number(magick(png, ...luma, "-negate", "-threshold", "94%", "-format", "%[fx:mean]", "info:")),
  };
  if (noBloom) {
    m.lumaNoBloom = Number(magick(noBloom, ...luma, "-format", "%[fx:mean]", "info:"));
    // A − B, clamped at 0: where the bloom brightens the frame.
    const diff = [png, noBloom, ...luma, "-compose", "Minus_Src", "-composite"];
    m.bloomAdds = Number(magick(...diff, "-format", "%[fx:mean]", "info:"));
    m.bloomShare = Number(magick(...diff, "-threshold", "5%", "-format", "%[fx:mean]", "info:"));
  }
  for (const k of Object.keys(m)) m[k] = Math.round(m[k] * 10000) / 10000;
  return m;
}
const jpg = (png, name) => {
  execFileSync("magick", [png, "-quality", "86", `${OUT}/${name}.jpg`]);
  console.log("shot", name);
};

/** The scene's census: lights on, glowing geometry by material, particles, the dressing's props. */
const CENSUS = () => {
  const v = window.__v2, s = v.scene;
  let lights = 0;
  const glow = {};
  s.traverse((o) => {
    if (o.isLocalLight && o.intensity > 0) {
      let p = o, shown = true;
      while (p && p !== s) {
        if (!p.visible) shown = false;
        p = p.parent;
      }
      if (shown && p === s) lights++;
    }
    if (!o.isMesh || !o.visible) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const lit = m.emissiveNode || (m.emissive && m.emissive.r + m.emissive.g + m.emissive.b > 0.01 && (m.emissiveIntensity ?? 1) > 0);
      if (!lit) continue;
      const key = m.name || m.type;
      glow[key] = (glow[key] ?? 0) + (o.geometry.attributes.position?.count ?? 0) * (o.isInstancedMesh ? o.count : 1);
    }
  });
  const d = v.world.dressing;
  const life = s.getObjectByName("forest-life");
  let spores = 0;
  life?.traverse((o) => (o.isMesh && o.geometry?.isInstancedBufferGeometry ? (spores += o.geometry.instanceCount ?? 0) : null));
  return { lights, glowVerts: Object.values(glow).reduce((a, b) => a + b, 0), glow, fireflies: d.fireflies.shown, spores, census: d.census };
};

for (const lv of LEVELS) {
  for (const size of onlySizes.split(",")) {
    const ctx = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: 1 });
    await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
    page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log("[error] " + m.text()); });
    await page.goto(`${BASE}/play.html?level=${lv}&noauto`);
    await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 180000 });
    await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(1); });
    await page.waitForTimeout(8000);
    const suffix = size === "desk" ? "" : `-${size}`;
    const shoot = async (name) => {
      // Paused, so the frames with and without bloom differ only by the bloom.
      await page.evaluate(() => window.__v2.setSpeed(0));
      await page.waitForTimeout(700);
      const a = `${OUT}/${name}.png`, b = `${OUT}/${name}-nobloom.png`;
      await page.screenshot({ path: a });
      // The game's own copy of the module: after an edit, Vite serves it with a `?t=` stamp, and a
      // plain import would get a fresh copy whose `look` draws nothing.
      const was = await page.evaluate(async () => {
        const url = performance.getEntriesByType("resource").map((e) => e.name).find((n) => n.includes("/src/v2/gfx/pipeline.ts"));
        const { look } = await import(url);
        const w = look.bloomStrength.value;
        look.bloomStrength.value = 0;
        return w;
      });
      await page.waitForTimeout(700);
      await page.screenshot({ path: b });
      await page.evaluate(async (w) => {
        const url = performance.getEntriesByType("resource").map((e) => e.name).find((n) => n.includes("/src/v2/gfx/pipeline.ts"));
        const { look } = await import(url);
        look.bloomStrength.value = w;
        window.__v2.setSpeed(1);
      }, was);
      stats[name] = { ...measure(a, b), ...(await page.evaluate(CENSUS)) };
      jpg(a, name);
      execFileSync("rm", [a, b]);
    };
    if (VIEWS.includes("play")) await shoot(`${lv}-play${suffix}`);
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
      await shoot(`${lv}-diorama${suffix}`);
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
      await shoot(`${lv}-close${suffix}`);
    }
    await ctx.close();
    writeFileSync(statsFile, JSON.stringify(stats, null, 1));
  }
}

if (galaxy) {
  const ctx = await browser.newContext({ viewport: SIZES.desk, deviceScaleFactor: 1 });
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  await page.goto(`${BASE}/galaxy.html?unlockAll&noauto`);
  await page.waitForFunction(() => window.__galaxy && !document.getElementById("loading"), null, { timeout: 180000 });
  await page.waitForTimeout(6000);
  for (const w of ["mushroom", "meadow"]) {
    await page.evaluate((w) => window.__galaxy.flyTo(w), w);
    await page.waitForTimeout(5000);
    const a = `${OUT}/galaxy-${w}.png`;
    await page.screenshot({ path: a });
    stats[`galaxy-${w}`] = measure(a, null, false);
    jpg(a, `galaxy-${w}`);
    execFileSync("rm", [a]);
  }
  await ctx.close();
  writeFileSync(statsFile, JSON.stringify(stats, null, 1));
}
await browser.close();
