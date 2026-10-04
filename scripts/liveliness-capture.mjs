// The liveliness pass: how much ambient life each level has, and how much of it moves in view.
//   node scripts/liveliness-capture.mjs <pass> sample [level,level…|set]   (60 s in the opening view, the level running)
//   node scripts/liveliness-capture.mjs <pass> count [level,level…|all]    (what's on the island, every level)
// Writes docs/liveliness/<pass>/sample.json or count.json, and for each sampled level the busiest
// moment's frame (<level>-busiest.jpg) and the opening view (<level>-play.jpg). Needs the dev
// server (BASE, default :5173).
//
// What counts as life: the critters (world/critters.ts: every kind but the lily pads and the
// glow-worm threads, which only bob), the butterflies, the swifts circling over the island
// (world/birds.ts), the forest's snails and moths, the Cloud Sea's balloons, airship and kites.
// Petals and flakes are counted apart ("drift"). Each half second: how many are out, how many are
// in view (in the frame, between the HUD's bands, within 60 units), how many of those moved since
// the last look, and how many of the moving ones are over the paths (within 2 units of one, and
// less than 4 above the ground).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const [pass = "before", mode = "sample", which = "set"] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const SECS = Number(process.env.SECS ?? 60);
const OUT = `docs/liveliness/${pass}`;
mkdirSync(OUT, { recursive: true });
const SET = ["first-steps", "brookside-stroll", "lantern-terraces", "glimmer-mine", "geode-deeps", "updraft-steps", "temple-of-winds", "lantern-glade", "glowcap-village", "cove-low-tide", "cove-coral-crown"];
const ALL = [
  "first-steps", "mind-the-gap", "up-and-over", "brookside-stroll", "three-hollows", "crumbling-crossing", "garden-gate", "wisp-lights", "knock-and-dig", "lantern-terraces",
  "glimmer-mine", "prism-hall", "rune-hollow", "geode-deeps", "updraft-steps", "kite-hill", "temple-of-winds", "windward-spire",
  "lantern-glade", "moonlit-spires", "glowcap-village", "hollow-lanterns", "cove-low-tide", "cove-switch-islet", "cove-low-water-blast", "cove-coral-crown",
];
const LEVELS = which === "set" ? SET : which === "all" ? ALL : which.split(",");
const file = `${OUT}/${mode}.json`;
const results = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: false } };

/** Every living thing's place now, by kind (null while hidden), and what's drawn in the shaders (counts only). */
const LOOK = () => {
  const v = window.__v2, d = v.world.dressing, out = {}, fixed = {};
  for (const [k, ps] of Object.entries(d.critters?.snapshot() ?? {})) if (k !== "lilypad" && k !== "glowworm") out[k] = ps;
  const herdOf = (h) => (h ? Array.from({ length: h.count }, (_, i) => h.positionOf(i)) : []);
  out["swift (circling)"] = herdOf(v.birds?.herd);
  out.butterfly = (d.butterflies?.flies ?? []).map((f) => (f.root.visible ? f.root.getWorldPosition(f.root.position.clone()).toArray() : null));
  const life = v.scene.getObjectByName("forest-life");
  if (life) {
    out.snail = life.children.filter((c) => c.name === "snail").map((c) => c.position.toArray());
    out.frog = life.children.filter((c) => c.name === "frog").map((c) => c.position.toArray());
    const moths = life.children.find((c) => c.isInstancedMesh);
    if (moths) out.moth = Array.from({ length: moths.count }, (_, i) => {
      const m = moths.instanceMatrix.array;
      return [m[i * 16 + 12], m[i * 16 + 13], m[i * 16 + 14]];
    });
    fixed.spores = life.children.filter((c) => !c.isInstancedMesh && c.geometry?.isInstancedBufferGeometry).reduce((a, c) => a + (c.geometry.instanceCount ?? 0), 0);
  }
  const sky = v.scene.getObjectByName("cloud-sky");
  if (sky) {
    const petals = sky.children.find((c) => c.isMesh && c.geometry?.getAttribute("petal"));
    out["balloon/airship/kite"] = sky.children.filter((c) => c !== petals).map((c) => (c.visible ? c.position.toArray() : null));
    if (petals) fixed["cloud petals"] = petals.geometry.getAttribute("position").count / 4;
  }
  fixed.fireflies = d.fireflies?.shown ?? 0;
  return { out, fixed };
};

/**
 * Sample the life for `secs` seconds (carrying on from the last call's look): one row per half
 * second.
 */
const SAMPLE = async (secs) => {
  const v = window.__v2, d = v.world.dressing, cam = v.rig.camera, look = window.__look;
  const pathDist = (x, z) => d.critters?.field.pathDist(x, z) ?? 99, ground = (x, z) => v.gen.terrain.heightAt(x, z);
  const DRIFT = new Set(["petal"]);
  const p = cam.position.clone();
  let prev = window.__prev ?? null;
  const rows = [];
  for (let s = 0; s < secs * 2; s++) {
    await new Promise((r) => setTimeout(r, 500));
    cam.updateMatrixWorld();
    const { out } = look();
    const row = { alive: 0, drift: 0, inView: 0, moving: 0, overPaths: 0, kinds: {} };
    for (const [k, ps] of Object.entries(out)) {
      ps.forEach((q, i) => {
        if (!q) return;
        if (DRIFT.has(k)) row.drift++;
        else row.alive++;
        if (DRIFT.has(k)) return;
        p.set(q[0], q[1], q[2]);
        const dist = p.distanceTo(cam.position);
        p.project(cam);
        const seen = Math.abs(p.x) < 1 && p.y > -0.6 && p.y < 0.52 && p.z < 1 && dist < 60;
        if (!seen) return;
        row.inView++;
        const was = prev?.[k]?.[i];
        if (was && Math.hypot(q[0] - was[0], q[1] - was[1], q[2] - was[2]) > 0.03) {
          row.moving++;
          row.kinds[k] = (row.kinds[k] ?? 0) + 1;
          if (pathDist(q[0], q[2]) < 2 && q[1] - ground(q[0], q[2]) < 4) row.overPaths++;
        }
      });
    }
    if (prev) rows.push(row);
    prev = out;
  }
  window.__prev = prev;
  return { rows, finished: !!v.sim.finished };
};

/** The means and shares over all the rows. */
function summary(rows) {
  const mean = (f) => +(rows.reduce((a, r) => a + f(r), 0) / rows.length).toFixed(2);
  const share = (f) => +(rows.filter(f).length / rows.length).toFixed(3);
  const kinds = {};
  for (const r of rows) for (const [k, n] of Object.entries(r.kinds)) kinds[k] = (kinds[k] ?? 0) + n / rows.length;
  for (const k of Object.keys(kinds)) kinds[k] = +kinds[k].toFixed(2);
  return {
    alive: mean((r) => r.alive), drift: mean((r) => r.drift), inView: mean((r) => r.inView), moving: mean((r) => r.moving), overPaths: mean((r) => r.overPaths),
    anyMoving: share((r) => r.moving > 0), fiveMoving: share((r) => r.moving >= 5), peakMoving: Math.max(...rows.map((r) => r.moving)), movingByKind: kinds,
    timeline: rows.map((r) => r.moving),
  };
}
const jpg = (png) => {
  execFileSync("magick", [png, "-quality", "84", png.replace(/\.png$/, ".jpg")]);
  execFileSync("rm", [png]);
};

for (const lv of LEVELS) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log("[error] " + m.text()); });
  await page.goto(`${BASE}/play.html?level=${lv}&noauto`);
  await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 180000 });
  await page.evaluate(`window.__look = ${LOOK.toString()}`);
  // The level solving itself at half speed: the Driftlings walk the whole time, and even the
  // shortest level is still running when the sampling ends (no results card over the shots).
  await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(0.5); });
  if (mode === "count") {
    await page.waitForTimeout(3000);
    results[lv] = await page.evaluate(() => {
      const { out, fixed } = window.__look();
      const n = {};
      for (const [k, ps] of Object.entries(out)) n[k] = { total: ps.length, out: ps.filter(Boolean).length };
      return { kinds: n, fixed };
    });
    console.log("counted", lv);
  } else {
    await page.waitForTimeout(6000);
    await page.screenshot({ path: `${OUT}/${lv}-play.png` });
    jpg(`${OUT}/${lv}-play.png`);
    // Five seconds at a time; after any stretch busier than all before it (and while the level
    // still runs: no results card over it), a shot of the moment.
    const rows = [];
    let best = -1;
    for (let s = 0; s < SECS; s += 5) {
      const { rows: more, finished } = await page.evaluate(SAMPLE, 5);
      rows.push(...more);
      const peak = Math.max(...more.map((r) => r.moving));
      if (peak > best && !finished) {
        best = peak;
        await page.screenshot({ path: `${OUT}/${lv}-busiest.png` });
        jpg(`${OUT}/${lv}-busiest.png`);
      }
    }
    const r = summary(rows);
    r.busiestShot = best;
    const counted = await page.evaluate(() => {
      const { out, fixed } = window.__look();
      const n = {};
      for (const [k, ps] of Object.entries(out)) n[k] = ps.length;
      return { kinds: n, fixed };
    });
    results[lv] = { ...r, ...counted };
    console.log(lv, `alive ${r.alive}  in view ${r.inView}  moving ${r.moving}  over paths ${r.overPaths}  any ${(r.anyMoving * 100).toFixed(0)}%  5+ ${(r.fiveMoving * 100).toFixed(0)}%  peak ${r.peakMoving}`);
  }
  await ctx.close();
  writeFileSync(file, JSON.stringify(results, null, 1));
}
await browser.close();
