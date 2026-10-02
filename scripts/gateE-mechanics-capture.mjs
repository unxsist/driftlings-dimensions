// Gate E, step 12: the mechanics' visuals in the real levels (light and prisms, crystal doors,
// teleport runes, kites and updrafts). Writes docs/gateE/mechanics/*.jpg.
//   node scripts/gateE-mechanics-capture.mjs [only-this-prefix]   (BASE=http://localhost:5179 for another port)
import { chromium } from "playwright-core";
import fs from "fs";

const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = "docs/gateE/mechanics";
const only = process.argv[2] ?? "";
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});

/** Helpers put in the page: frame the camera, hide the HUD, wait for a Driftling in a state. */
const HELPERS = () => {
  window.__look = (x, y, z, zoom, yaw, pitch = 0.1) => {
    const v = window.__v2;
    v.cam.follow = null;
    v.rig.goal.set(x, y, z);
    v.rig.target.copy(v.rig.goal);
    v.rig.yaw = yaw;
    v.rig.pitchBias = pitch;
    v.rig.zoom = v.rig.zoomGoal = zoom;
  };
  window.__node = (n) => window.__v2.gen.level.nodes[n].pos.map((q) => q / 1024);
  const s = document.createElement("style");
  s.textContent = "body > *:not(canvas) { opacity: 0 !important }";
  document.head.appendChild(s);
  /** Wait (real time) until `test(i)` holds for some Driftling; then set the speed. */
  window.__until = async (test, speed, ms = 60000) => {
    const v = window.__v2, t0 = performance.now();
    while (performance.now() - t0 < ms) {
      await new Promise((r) => setTimeout(r, 16));
      for (let i = 0; i < v.sim.stats.spawned; i++) if (test(i, v)) {
        v.setSpeed(speed);
        return i;
      }
    }
    return -1;
  };
};

async function level(name, fn) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => console.log(`[${name}] pageerror`, e.message));
  await page.goto(`${BASE}/play.html?level=${name}`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 120000 });
  await page.waitForTimeout(9000);
  await page.evaluate(HELPERS);
  const shot = async (file, wait = 1500) => {
    await page.waitForTimeout(wait);
    if (only && !file.startsWith(only)) return;
    await page.screenshot({ path: `${OUT}/${file}.jpg`, type: "jpeg", quality: 88 });
    console.log("wrote", file);
  };
  await fn(page, shot);
  await page.close();
}

// ─── Prism Hall: light, prisms, receivers, crystal doors ─────────────────────
await level("prism-hall", async (page, shot) => {
  // Before any prism: the lamp's beam runs to the first pedestal and straight on; doors shut.
  await page.evaluate(() => window.__look(20, 17.5, 25.5, 0.5, 0.75, 0.12));
  await shot("01-prism-hall-before");
  await page.evaluate(() => window.__look(28, 18.5, 20.5, 0.86, 0.9, 0.0));
  await shot("03a-receiver-unlit");
  // A Driftling carrying a prism (it bobs over its head).
  await page.evaluate(async () => {
    const v = window.__v2;
    v.start();
    v.setSpeed(1);
    await window.__until((i, v) => v.sim.canAssign(i, "prism"), 1);
    v.send({ tick: v.sim.tick, kind: "assign", driftling: 0, skill: "prism" });
    await new Promise((r) => setTimeout(r, 1500));
    v.setSpeed(0.05);
    const p = v.driftlings.positionOf(0);
    window.__look(p.x, p.y + 0.5, p.z, 0.97, 0.6, 0.0);
  });
  await shot("12-prism-carrier");
  // The level's own solution: a prism on the second pedestal lights the door's lamp.
  await page.evaluate(async () => {
    const v = window.__v2;
    v.solve();
    v.setSpeed(2);
    await window.__until((i, v) => v.sim.prisms[5] === 1, 1);
    const n = window.__node(5);
    window.__look(n[0] + 1.5, n[1] + 0.6, n[2] - 1, 0.84, 0.9, 0.02);
  });
  await shot("02a-prism-placed", 450);
  await page.evaluate(() => window.__look(30, 18, 23.5, 0.62, 0.95, 0.12));
  await shot("02b-beams-lit-door-open", 2600);
  await page.evaluate(() => window.__look(28, 18.5, 20.5, 0.86, 0.9, 0.0));
  await shot("03b-receiver-lit");
  await page.evaluate(() => window.__look(22, 17.5, 26, 0.45, 0.75, 0.15));
  await shot("04-prism-hall-after", 1500);
});

// ─── Rune Hollow: teleport runes, a powered pair, a powered lift ─────────────
await level("rune-hollow", async (page, shot) => {
  await page.evaluate(() => window.__look(25.2, 18.5, 21.5, 0.6, -2.27, 0.1));
  await shot("05-runes-hollow");
  await page.evaluate(() => window.__look(22.5, 18.5, 32, 0.8, -0.6, 0.08));
  await shot("08a-secret-runes-asleep");
  await page.evaluate(async () => {
    const v = window.__v2;
    v.solve();
    v.setSpeed(2);
    await window.__until((i, v) => v.sim.lem.state[i] === 17 && v.sim.lem.timer[i] <= 42 && v.sim.lem.timer[i] >= 38, 0.06);
    window.__look(21.5, 18.4, 26, 0.86, -2.27, 0.04);
  });
  await shot("06a-warp-sink", 400);
  await page.evaluate(async () => {
    const v = window.__v2;
    window.__look(25.2, 19.5, 21.5, 0.6, -2.27, 0.1);
    v.setSpeed(0.35);
    await window.__until((i, v) => v.sim.lem.state[i] === 17 && v.sim.lem.timer[i] <= 23 && v.sim.lem.timer[i] >= 20, 0.12);
  });
  await shot("06b-warp-midway", 350);
  await page.evaluate(async () => {
    const v = window.__v2;
    v.setSpeed(0.6);
    await window.__until((i, v) => v.sim.lem.state[i] === 17 && v.sim.lem.timer[i] <= 7 && v.sim.lem.timer[i] >= 4, 0.05);
    window.__look(29, 18.0, 17, 0.86, -1.6, 0.04);
  });
  await shot("06c-warp-rise", 400);
  await page.evaluate(async () => {
    const v = window.__v2;
    v.setSpeed(3);
    const E = v.gen.level.edges.find((e) => e.kind === "rune" && e.power !== undefined);
    await window.__until((i, v) => v.sim.powered(E.power), 3);
    window.__look(22.5, 18.5, 32, 0.8, -0.6, 0.08);
  });
  await shot("08b-secret-runes-awake", 3000);
  await page.evaluate(() => window.__look(40.5, 19.5, 19, 0.62, 2.6, 0.1));
  await shot("07-light-lift-lit", 1500);
});

// ─── Kite Hill: updrafts, kites ──────────────────────────────────────────────
await level("kite-hill", async (page, shot) => {
  await page.evaluate(() => window.__look(31, 21, 29, 0.68, -0.6, 0.12));
  await shot("09-updraft-vent-and-post");
  await page.evaluate(async () => {
    const v = window.__v2;
    v.start();
    v.setSpeed(1);
    await window.__until((i, v) => v.sim.canAssign(i, "kite"), 1);
    v.send({ tick: v.sim.tick, kind: "assign", driftling: 0, skill: "kite" });
    await window.__until((i, v) => i === 0 && v.sim.lem.state[0] === 1 && v.view.lem.x[0] > 12.5 * 1024, 0.05);
    const p = v.driftlings.positionOf(0);
    const h = (v.view.lem.heading[0] / 4096) * Math.PI * 2;
    window.__look(p.x, p.y + 0.5, p.z, 0.97, h + Math.PI - 0.7, 0.05);
  });
  await shot("10-kite-on-back");
  await page.evaluate(async () => {
    const v = window.__v2;
    v.setSpeed(1);
    await window.__until((i, v) => i === 0 && v.sim.lem.state[0] === 16 && v.view.lem.y[0] > 16.2 * 1024, 0.03);
    const p = v.driftlings.positionOf(0);
    window.__look(p.x, p.y + 0.7, p.z, 0.9, -0.3, 0.05);
  });
  await shot("11-kite-soaring");
});

await browser.close();
