// Crystal Caverns look development: each crystal level at the opening camera and as a whole floating
// island (the diorama framing of lookdev-capture.mjs).
//   node scripts/crystal-capture.mjs <pass> [level,level…] [open,diorama,camp,door,arch,fall,pool,roost]
// Writes docs/crystalart/<pass>/<level>-<view>.jpg. Needs the dev server (BASE).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const [pass = "before", onlyLevels, onlyViews] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = `docs/crystalart/${pass}`;
mkdirSync(OUT, { recursive: true });
const LEVELS = (onlyLevels || "glimmer-mine,prism-hall,rune-hollow,geode-deeps").split(",");
const VIEWS = (onlyViews || "open,diorama").split(",");
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: false } };

const jpg = async (page, name) => {
  const png = `${OUT}/${name}.png`;
  await page.screenshot({ path: png });
  execFileSync("magick", [png, "-quality", "86", `${OUT}/${name}.jpg`]);
  execFileSync("rm", [png]);
  console.log("shot", name);
};

for (const lv of LEVELS) {
  for (const view of VIEWS) {
    const ctx = await browser.newContext({ viewport: { width: 1536, height: 1024 } });
    await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
    page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log("[error] " + m.text()); });
    await page.goto(`${BASE}/play.html?level=${lv}&noauto`);
    await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 120000 });
    if (view === "open") {
      // Headless pages skip the intro card: this is the camera play starts with.
      await page.waitForTimeout(9000);
    } else if (view === "diorama") {
      await page.evaluate(() => {
        const v = window.__v2, i = v.gen.decor.island;
        v.cam.follow = null;
        // (at the island's middle height: its path nodes' mean, as the middle itself may be a gap)
        const ys = v.gen.level.nodes.map((n) => n.pos[1] / 1024);
        v.rig.goal.set(i.cx, ys.reduce((a, b) => a + b, 0) / ys.length - 2, i.cz);
        v.rig.target.copy(v.rig.goal);
        v.rig.yaw = 0.8; v.rig.pitchBias = -0.22; v.rig.zoom = v.rig.zoomGoal = 0.02;
      });
      await page.waitForTimeout(5000);
    } else {
      // A close look at one of the caverns' set pieces (camp, door, arch, fall, pool, roost), as
      // world/crystalDecor.ts recorded them in window.__caverns.
      const r = await page.evaluate((what) => {
        const v = window.__v2, p = window.__caverns?.[what];
        if (!p) return `no ${what}`;
        v.cam.follow = null;
        v.rig.goal.set(p[0], p[1] + 0.5, p[2]);
        v.rig.target.copy(v.rig.goal);
        v.rig.yaw = 0.8; v.rig.zoom = v.rig.zoomGoal = 0.85;
        return p;
      }, view);
      console.log(view, JSON.stringify(r));
      await page.waitForTimeout(5000);
    }
    await jpg(page, `${lv}-${view}`);
    await ctx.close();
  }
}
await browser.close();
