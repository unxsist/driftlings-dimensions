// How well the Driftlings stand out: a level from every world at the opening view (the default
// zoom) on 1280×720 and 1180×820, a moment with several Driftlings out. Each moment is drawn four
// times, still (sim paused, wind stopped): as it is; without the Driftlings; and both again
// without the grass, flowers and buds. From those, per Driftling:
//   - its silhouette as drawn (where the picture changes when it's taken away), and as it would be
//     with nothing in front (the same without the grass and flowers): the share hidden;
//   - its contrast with what's behind it, at the same pixels (Weber, of luminance), and the
//     colour difference (in a rough Lab), averaged over the visible silhouette;
//   - how big it is on screen (its silhouette's height in pixels).
//   node scripts/visibility-capture.mjs [--out docs/visibility/before] [--levels a,b] [--base …]
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, def) => {
  const k = process.argv.indexOf(`--${name}`);
  return k >= 0 ? process.argv[k + 1] : def;
};
const base = arg("base", "http://localhost:5201");
const out = resolve(root, arg("out", "docs/visibility/before"));
const levels = arg("levels", "brookside-stroll,glimmer-mine,kite-hill,moonlit-spires,cove-low-tide").split(",");
const sizes = arg("sizes", "1280x720,1180x820").split(",").map((s) => s.split("x").map(Number));
const at = Number(arg("tick", "900"));
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const results = [];
for (const [w, h] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "high", antialias: "smaa", dof: "tilt" }, gameplay: { hints: false, autoPause: false }, audio: { master: 0 } }));
  });
  for (const name of levels) {
    const page = await ctx.newPage();
    await page.goto(`${base}/play.html?level=${name}&nointro&noauto&critters=0`);
    await page.waitForFunction(() => window.__v2 && window.__v2.sim && window.__perf && window.__perf().load.total > 0, null, { timeout: 240000 });
    await page.addStyleTag({ content: "body > *:not(canvas):not(#c) { visibility: hidden !important; }" });
    await page.evaluate(() => window.__v2.setSpeed(3));
    await page.waitForFunction((t) => window.__v2.sim.tick >= t, at, { timeout: 120000 });
    // Still: the sim paused, the grass's wind stopped.
    await page.evaluate(() => {
      const v = window.__v2;
      v.session.debug.paused = true;
      v.world.grass.wind.value = 0;
    });
    await page.waitForTimeout(700);
    const shot = async (o) => {
      await page.evaluate((o) => {
        const v = window.__v2, d = v.world.dressing;
        v.driftlings.group.visible = o.driftlings;
        for (const g of [d.grass?.mesh, d.flowers, d.buds?.group, d.mushrooms?.group]) if (g) g.visible = o.grass;
      }, o);
      await page.waitForTimeout(450);
      return (await page.screenshot({ type: "png" })).toString("base64");
    };
    const A = await shot({ driftlings: true, grass: true });
    const B = await shot({ driftlings: false, grass: true });
    const C = await shot({ driftlings: true, grass: false });
    const D = await shot({ driftlings: false, grass: false });
    await page.evaluate(() => {
      const v = window.__v2, d = v.world.dressing;
      v.driftlings.group.visible = true;
      for (const g of [d.grass?.mesh, d.flowers, d.buds?.group, d.mushrooms?.group]) if (g) g.visible = true;
    });
    // Where each Driftling is on screen: a box from its feet to over its head.
    const boxes = await page.evaluate(() => {
      const v = window.__v2, D = v.driftlings, cam = v.rig.camera;
      const out = [];
      for (let i = 0; i < D.actors.length; i++) {
        const p = D.positionOf(i);
        if (!p) continue;
        const f = p.clone().project(cam), t = p.clone().setY(p.y + 1.1).project(cam);
        if (f.z > 1 || Math.abs(f.x) > 1 || Math.abs(f.y) > 1) continue;
        const fx = (f.x * 0.5 + 0.5) * innerWidth, fy = (-f.y * 0.5 + 0.5) * innerHeight, ty = (-t.y * 0.5 + 0.5) * innerHeight;
        const hgt = Math.max(4, fy - ty);
        out.push({ id: i, x0: Math.floor(fx - hgt * 0.45), x1: Math.ceil(fx + hgt * 0.45), y0: Math.floor(ty - hgt * 0.1), y1: Math.ceil(fy + hgt * 0.08), hgt });
      }
      return out;
    });
    const file = `${name}-${w}x${h}.png`;
    writeFileSync(join(out, file), Buffer.from(A, "base64"));
    // The pictures compared in a plain page (2D canvas).
    const m = await browser.newPage({ viewport: { width: 400, height: 300 } });
    const stats = await m.evaluate(async ({ shots, boxes }) => {
      const load = (b64) => new Promise((res) => {
        const i = new Image();
        i.onload = () => {
          const c = document.createElement("canvas");
          c.width = i.width;
          c.height = i.height;
          const g = c.getContext("2d");
          g.drawImage(i, 0, 0);
          res(g.getImageData(0, 0, i.width, i.height));
        };
        i.src = `data:image/png;base64,${b64}`;
      });
      const [A, B, C, D] = await Promise.all(shots.map(load));
      const W = A.width;
      const lum = (d, k) => (0.2126 * (d[k] / 255) ** 2.2 + 0.7152 * (d[k + 1] / 255) ** 2.2 + 0.0722 * (d[k + 2] / 255) ** 2.2);
      const lab = (d, k) => {
        const [r, g, b] = [d[k], d[k + 1], d[k + 2]].map((v) => (v / 255) ** 2.2);
        const X = 0.4124 * r + 0.3576 * g + 0.1805 * b, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
        const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
        return [116 * f(Y) - 16, 500 * (f(X / 0.9505) - f(Y)), 200 * (f(Y) - f(Z / 1.089))];
      };
      const diff = (P, Q, k) => Math.max(Math.abs(P.data[k] - Q.data[k]), Math.abs(P.data[k + 1] - Q.data[k + 1]), Math.abs(P.data[k + 2] - Q.data[k + 2]));
      return boxes.map((b) => {
        let full = 0, seen = 0, lb = 0, lg = 0, de = 0;
        for (let y = Math.max(0, b.y0); y < Math.min(A.height, b.y1); y++) for (let x = Math.max(0, b.x0); x < Math.min(W, b.x1); x++) {
          const k = (y * W + x) * 4;
          const inFull = diff(C, D, k) > 28, inSeen = diff(A, B, k) > 28;
          if (inFull) full++;
          if (inFull && inSeen) {
            seen++;
            lb += lum(A.data, k);
            lg += lum(B.data, k);
            const p = lab(A.data, k), q = lab(B.data, k);
            de += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
          }
        }
        if (!full) return null;
        const Lb = lb / Math.max(1, seen), Lg = lg / Math.max(1, seen);
        return { id: b.id, hgt: Math.round(b.hgt), full, hidden: 1 - seen / full, contrast: seen ? Math.abs(Lb - Lg) / Math.max(0.02, Math.min(Lb, Lg)) : 0, dE: seen ? de / seen : 0 };
      }).filter(Boolean);
    }, { shots: [A, B, C, D], boxes });
    await m.close();
    const avg = (k) => stats.reduce((s, x) => s + x[k], 0) / Math.max(1, stats.length);
    const r = { level: name, size: `${w}x${h}`, file, n: stats.length, height: +avg("hgt").toFixed(1), hidden: +avg("hidden").toFixed(3), mostlyHidden: stats.filter((s) => s.hidden > 0.5).length, contrast: +avg("contrast").toFixed(3), dE: +avg("dE").toFixed(1), lowContrast: stats.filter((s) => s.dE < 15).length };
    results.push(r);
    console.log(JSON.stringify(r));
    await page.close();
  }
  await ctx.close();
}
writeFileSync(join(out, "visibility.json"), JSON.stringify(results, null, 1));
await browser.close();
