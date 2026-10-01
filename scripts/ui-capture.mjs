// The UI pass: every screen at desktop and tablet sizes, plus side-by-side sheets against the
// three mockups (docs/art/ref/ui-*-lantern-felt.png).
//   node scripts/ui-capture.mjs <round> [part,part…] [--sizes=desktop,tablet,portrait] [--port=5175]
//   parts: loading, menu, galaxy, hud, aim, markers, results, settings, intro, pause
// Writes docs/ui-pass/<round>/<size>/<part>.jpg and docs/ui-pass/<round>/vs-*.jpg.
import { chromium } from "playwright-core";
import { mkdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const flag = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split("=")[1];
const pos = args.filter((a) => !a.startsWith("--"));
const ROUND = pos[0] ?? "round-0";
const only = pos[1];
const want = (k) => !only || only.split(",").includes(k);
const PORT = flag("port", "5175");
const BASE = `http://localhost:${PORT}`;
const SIZES = flag("sizes", "desktop,tablet").split(",");
const OUT = `docs/ui-pass/${ROUND}`;

const VIEW = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  tablet: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  portrait: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
// Captures run with fixed, high settings (no first-launch auto quality), tips on.
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: true } };

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});

async function newPage(size, extraSettings = {}) {
  const ctx = await browser.newContext(VIEW[size]);
  await ctx.addInitScript((s) => {
    if (!localStorage.getItem("driftlings.settings")) localStorage.setItem("driftlings.settings", JSON.stringify(s));
  }, { ...SETTINGS, ...extraSettings });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[pageerror ${size}] ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log(`[console ${size}] ${m.text().slice(0, 200)}`); });
  return { ctx, page };
}
const shot = async (page, size, name) => {
  mkdirSync(`${OUT}/${size}`, { recursive: true });
  await page.screenshot({ path: `${OUT}/${size}/${name}.jpg`, type: "jpeg", quality: 84 });
  console.log("shot", size, name);
};
async function level(page, n, extra = "") {
  await page.goto(`${BASE}/play.html?level=${n}${extra}`);
  await page.waitForFunction(() => window.__v2 && window.__v2.sim && !document.getElementById("loading"), null, { timeout: 120000 });
  await page.waitForTimeout(2500);
}
/** Frame the island so the HUD sits over a pretty view. */
const overview = (page, zoom = 0.12, yaw = 0.6) =>
  page.evaluate(([zoom, yaw]) => { const v = window.__v2, i = v.gen.decor.island; v.cam.follow = null; v.rig.goal.set(i.cx, v.gen.terrain.heightAt(i.cx, i.cz) || 14, i.cz); v.rig.target.copy(v.rig.goal); v.rig.yaw = yaw; v.rig.pitchBias = 0.18; v.rig.zoom = v.rig.zoomGoal = zoom; }, [zoom, yaw]);
/** Put the mouse over the first Driftling on screen (so the aim badge shows). */
const aimAtDriftling = (page) =>
  page.evaluate(() => {
    const v = window.__v2;
    for (let i = 0; i < 40; i++) {
      const p = v.driftlings.positionOf?.(i);
      if (!p) continue;
      const q = p.clone().setY(p.y + 0.3).project(v.rig.camera);
      const x = (q.x * 0.5 + 0.5) * innerWidth, y = (-q.y * 0.5 + 0.5) * innerHeight;
      if (x > 80 && x < innerWidth - 80 && y > 120 && y < innerHeight - 200) {
        v.mouseAt(x, y);
        window.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, pointerType: "mouse" }));
        return [i, Math.round(x), Math.round(y)];
      }
    }
    return null;
  });

const HUD_LEVEL = "lantern-terraces";

for (const size of SIZES) {
  if (want("loading")) {
    const { ctx, page } = await newPage(size);
    await page.goto(`${BASE}/play.html?level=${HUD_LEVEL}`);
    await page.waitForTimeout(900);
    await shot(page, size, "loading");
    await ctx.close();
  }
  if (want("menu")) {
    const { ctx, page } = await newPage(size);
    await page.goto(`${BASE}/`);
    await page.waitForFunction(() => window.__menu && !document.getElementById("loading"), null, { timeout: 120000 });
    await page.waitForTimeout(5000);
    await shot(page, size, "menu");
    await ctx.close();
  }
  if (want("galaxy")) {
    const { ctx, page } = await newPage(size);
    await page.goto(`${BASE}/galaxy.html?unlockAll`);
    await page.waitForFunction(() => window.__galaxy && !document.getElementById("loading"), null, { timeout: 120000 });
    await page.waitForTimeout(7000);
    await shot(page, size, "galaxy");
    await ctx.close();
  }
  if (want("hud") || want("aim") || want("markers") || want("results") || want("settings")) {
    const { ctx, page } = await newPage(size);
    await level(page, HUD_LEVEL);
    if (want("hud")) {
      await page.evaluate(() => window.__v2.setSpeed(2));
      await page.waitForTimeout(4000);
      await page.evaluate(() => window.__v2.setSpeed(1));
      await overview(page);
      await page.waitForTimeout(2500);
      await shot(page, size, "hud");
    }
    if (want("aim")) {
      await page.evaluate(() => { window.__v2.select("climber"); window.__v2.setSpeed(0.15); });
      await page.evaluate(() => { const v = window.__v2; v.cam.follow = () => { const p = v.driftlings.positionOf(1); return p ? p.clone() : null; }; v.rig.zoom = v.rig.zoomGoal = 0.6; });
      await page.waitForTimeout(2500);
      const at = await aimAtDriftling(page);
      await page.waitForTimeout(700);
      console.log("aim at", at);
      await shot(page, size, "aim");
      await page.evaluate(() => { window.__v2.cam.follow = null; window.__v2.setSpeed(1); });
    }
    if (want("markers")) {
      await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(3); });
      await page.waitForFunction(() => document.querySelector(".lh-world .mk .fuse") || document.querySelectorAll(".lh-world .mk .badge").length >= 2, null, { timeout: 120000 }).catch(() => console.log("no markers seen"));
      await page.evaluate(() => window.__v2.setSpeed(0.2));
      await page.evaluate(() => {
        const v = window.__v2, m = document.querySelector(".lh-world .mk");
        if (!m) return;
        // Follow the Driftling under the first marker (nearest by screen position).
        const r = m.getBoundingClientRect();
        let best = -1, bd = 1e9;
        for (let i = 0; i < 40; i++) {
          const p = v.driftlings.positionOf?.(i); if (!p) continue;
          const q = p.clone().project(v.rig.camera);
          const d = Math.hypot((q.x * 0.5 + 0.5) * innerWidth - (r.left + r.width / 2), (-q.y * 0.5 + 0.5) * innerHeight - r.bottom);
          if (d < bd) { bd = d; best = i; }
        }
        v.cam.follow = () => { const p = v.driftlings.positionOf(best); return p ? p.clone() : null; };
        v.rig.zoom = v.rig.zoomGoal = 0.55;
      });
      await page.waitForTimeout(1800);
      await shot(page, size, "markers");
      await page.evaluate(() => { window.__v2.cam.follow = null; });
    }
    if (want("results")) {
      await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(8); });
      await page.waitForFunction(() => document.querySelector(".lh .card-wrap .r-retry"), null, { timeout: 240000 });
      await page.waitForTimeout(2600);
      await shot(page, size, "results");
      await page.evaluate(() => document.querySelector(".lh .card-wrap")?.remove());
    }
    if (want("settings")) {
      await page.evaluate(() => window.__v2.showSettings());
      await page.waitForTimeout(900);
      for (const tab of ["graphics", "audio", "controls", "gameplay", "access"]) {
        await page.evaluate((t) => document.querySelector(`[data-tab="${t}"]`)?.click(), tab);
        await page.waitForTimeout(500);
        await shot(page, size, `settings-${tab}`);
      }
    }
    await ctx.close();
  }
  if (want("intro") || want("pause")) {
    const { ctx, page } = await newPage(size);
    await page.goto(`${BASE}/play.html?level=crumbling-crossing&intro`);
    await page.waitForFunction(() => window.__v2 && !document.getElementById("loading"), null, { timeout: 120000 });
    await page.waitForTimeout(2500);
    if (want("intro")) await shot(page, size, "intro");
    if (want("pause")) {
      await page.evaluate(() => (document.querySelector(".c-go") ?? document.querySelector(".card-wrap button"))?.click());
      await page.waitForTimeout(2500);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(1200);
      await shot(page, size, "pause");
    }
    await ctx.close();
  }
}
await browser.close();

// Side-by-side sheets: our screen | the mockup (desktop).
const FONT = "/System/Library/Fonts/Supplemental/Arial.ttf";
const pairs = [
  ["hud", "docs/art/ref/ui-hud-lantern-felt.png"],
  ["menu", "docs/art/ref/ui-main-menu-lantern-felt.png"],
  ["settings-audio", "docs/art/ref/ui-settings-lantern-felt.png"],
];
for (const size of SIZES) for (const [name, ref] of pairs) {
  const ours = `${OUT}/${size}/${name}.jpg`;
  if (!existsSync(ours)) continue;
  const out = `${OUT}/vs-${name}-${size}.jpg`;
  execFileSync("montage", ["-font", FONT, "-pointsize", "22", "-label", "%t", ours, ref, "-tile", "2x1", "-geometry", "1200x800+8+8", "-background", "#2a2030", "-fill", "#fff", "-quality", "82", out]);
  console.log("sheet", out);
}
// A contact sheet of every screen (desktop).
for (const size of SIZES) {
  const dir = `${OUT}/${size}`;
  if (!existsSync(dir)) continue;
  const all = execFileSync("ls", [dir]).toString().trim().split("\n").filter((f) => f.endsWith(".jpg")).map((f) => `${dir}/${f}`);
  if (all.length) {
    execFileSync("montage", ["-font", FONT, "-pointsize", "16", "-label", "%t", ...all, "-tile", "4x", "-geometry", "640x400+6+6", "-background", "#2a2030", "-fill", "#fff", "-quality", "80", `${OUT}/contact-${size}.jpg`]);
    console.log("contact", `${OUT}/contact-${size}.jpg`);
  }
}
