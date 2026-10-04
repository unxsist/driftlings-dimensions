// The liveliness pass's moments, caught on camera: waits in the opening view for a kind to show
// (a rabbit out of its burrow, the sky whale surfacing, a flock crossing) and shoots it, the whole
// frame and a close crop round the creature.
//   node scripts/liveliness-moments.mjs <out dir> <level> <kind> [kind…]
// Prints when each first showed (seconds after the level started). Needs the dev server (BASE).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const [out = "docs/liveliness/moments", level = "brookside-stroll", ...kinds] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const WAIT = Number(process.env.WAIT ?? 150);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "high" }, gameplay: { hints: false } })));
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
await page.goto(`${BASE}/play.html?level=${level}&noauto`);
await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 180000 });
await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(0.5); });
const t0 = Date.now();
for (const kind of kinds.length ? kinds : ["rabbit"]) {
  // Where it shows on screen once it's out (and has been for a moment, so it's doing something).
  const at = await page.evaluate(async ([kind, wait]) => {
    const v = window.__v2, cam = v.rig.camera;
    for (let s = 0; s < wait * 4; s++) {
      await new Promise((r) => setTimeout(r, 250));
      const ps = v.world.dressing.critters?.where(kind) ?? [];
      const p = ps[0];
      if (!p) continue;
      await new Promise((r) => setTimeout(r, kind === "rabbit" ? 1600 : kind === "whale" ? 40000 : 12000));
      const q = (v.world.dressing.critters.where(kind)[0] ?? p);
      const w = cam.position.clone().set(q[0], q[1] + 0.3, q[2]).project(cam);
      return { x: (w.x + 1) / 2, y: (1 - w.y) / 2, on: Math.abs(w.x) < 1 && Math.abs(w.y) < 1 };
    }
    return null;
  }, [kind, WAIT]);
  if (!at) {
    console.log(kind, "didn't show in", WAIT, "s");
    continue;
  }
  console.log(kind, "showed by", ((Date.now() - t0) / 1000).toFixed(0), "s", at.on ? "in view" : "out of view");
  const png = `${out}/${level}-${kind}.png`;
  await page.screenshot({ path: png });
  const W = 1440, H = 900, cw = 480, ch = 300;
  const x = Math.round(Math.min(W - cw, Math.max(0, at.x * W - cw / 2))), y = Math.round(Math.min(H - ch, Math.max(0, at.y * H - ch / 2)));
  execFileSync("magick", [png, "-quality", "84", png.replace(".png", ".jpg")]);
  execFileSync("magick", [png, "-crop", `${cw}x${ch}+${x}+${y}`, "+repage", "-resize", "200%", "-quality", "86", png.replace(".png", "-close.jpg")]);
  execFileSync("rm", [png]);
  // And the camera brought down to it (then back where it was).
  if (process.env.ZOOM !== "0") {
    const was = await page.evaluate((kind) => {
      const v = window.__v2, r = v.rig, q = v.world.dressing.critters.where(kind)[0];
      if (!q) return null;
      const was = { goal: r.goal.toArray(), zoom: r.zoomGoal, follow: v.cam.follow };
      v.cam.follow = null;
      r.goal.set(q[0], q[1] + 0.3, q[2]);
      r.zoomGoal = kind === "whale" || kind === "swift" ? 0.25 : 0.9;
      return was;
    }, kind);
    if (was) {
      await page.waitForTimeout(2200);
      await page.screenshot({ path: png });
      execFileSync("magick", [png, "-quality", "84", png.replace(".png", "-cam.jpg")]);
      execFileSync("rm", [png]);
      await page.evaluate((was) => {
        const v = window.__v2;
        v.rig.goal.fromArray(was.goal);
        v.rig.zoomGoal = was.zoom;
        v.cam.follow = was.follow;
      }, was);
      await page.waitForTimeout(1500);
    }
  }
}
await browser.close();
