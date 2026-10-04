// Path readability review: a level from each world at the four screen sizes the game is made for
// (1440×900, 1280×720, 1180×820 and 820×1180 portrait), a few seconds in at the opening view, and
// with the guide in hand and the pointer at a junction (where each way out leads).
//   node scripts/paths-capture.mjs [--out docs/paths/before] [--levels a,b] [--sizes 1440x900,820x1180] [--base http://localhost:5201]
// Needs the dev server. Writes <out>/<level>-<w>x<h>[-junction].jpg and a contact sheet.
import { chromium } from "playwright-core";
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, def) => {
  const k = process.argv.indexOf(`--${name}`);
  return k >= 0 ? process.argv[k + 1] : def;
};
const base = arg("base", "http://localhost:5201");
const out = resolve(root, arg("out", "docs/paths/before"));
const levels = arg("levels", "first-steps,three-hollows,garden-gate,glimmer-mine,kite-hill,moonlit-spires,cove-low-tide").split(",");
const sizes = arg("sizes", "1440x900,1280x720,1180x820,820x1180").split(",").map((s) => s.split("x").map(Number));
const hints = arg("hints", null);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const shots = [];
for (const [w, h] of sizes) {
  // Tablets are touch screens; the laptop sizes have a mouse.
  const touch = w < 1300 && h > 700 && w !== 1280;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: touch });
  await ctx.addInitScript((hints) => {
    localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "high" }, gameplay: { hints: true, autoPause: false, ...(hints ? { pathHints: hints } : {}) }, audio: { master: 0 } }));
  }, hints);
  for (const name of levels) {
    const page = await ctx.newPage();
    await page.goto(`${base}/play.html?level=${name}&nointro&noauto`);
    try {
      await page.waitForFunction(() => window.__v2 && window.__v2.sim && window.__perf && window.__perf().load.total > 0, null, { timeout: 240000 });
    } catch {
      console.log(`${name} ${w}x${h}: didn't load`);
      await page.close();
      continue;
    }
    // A few seconds in: the first Driftlings out on the paths.
    await page.evaluate(() => window.__v2.setSpeed(3));
    await page.waitForFunction(() => window.__v2.sim.tick > 560, null, { timeout: 60000 });
    await page.evaluate(() => window.__v2.setSpeed(0.0001));
    await page.waitForTimeout(900);
    const file = `${name}-${w}x${h}.jpg`;
    await page.screenshot({ path: join(out, file), type: "jpeg", quality: 78 });
    shots.push({ file, label: `${name} · ${w}×${h}` });
    // The guide in hand, the pointer at the first junction on screen.
    const at = await page.evaluate(() => {
      const v = window.__v2;
      if (!v.gen.level.skills.guide) return null;
      v.select("guide");
      const j = v.arrows.junctionsOnScreen(v.rig.camera)[0];
      if (!j) return null;
      v.mouseAt(j.x + 30, j.y + 10);
      return [j.x + 30, j.y + 10];
    });
    if (at) {
      await page.mouse.move(at[0], at[1]);
      await page.waitForTimeout(900);
      const jf = `${name}-${w}x${h}-junction.jpg`;
      await page.screenshot({ path: join(out, jf), type: "jpeg", quality: 78 });
      shots.push({ file: jf, label: `${name} · ${w}×${h} · guide at a junction` });
    }
    console.log(`${name} ${w}x${h}`);
    await page.close();
  }
  await ctx.close();
}
const sheet = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const html = `<html><body style="margin:0;background:#2b1f1a;font:13px system-ui;color:#f3e6cf"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:6px;align-items:start">${shots.map((s) => `<div><img src="file://${join(out, s.file)}" style="width:100%;display:block"><div>${s.label}</div></div>`).join("")}</div></body></html>`;
writeFileSync(join(out, "contact.html"), html);
await sheet.goto(`file://${join(out, "contact.html")}`);
await sheet.waitForTimeout(800);
await sheet.screenshot({ path: join(out, "contact.jpg"), type: "jpeg", quality: 72, fullPage: true });
unlinkSync(join(out, "contact.html"));
await browser.close();
