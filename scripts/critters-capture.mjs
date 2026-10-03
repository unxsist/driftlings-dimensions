// The worlds' critters (apps/game/src/v2/world/critters.ts): an opening shot of each world, then
// close-ups of every kind there, each a short sequence (four frames, 0.6 s apart) laid side by side.
//   node scripts/critters-capture.mjs [scene,scene…] [kind,kind…]
//   scenes: menu, meadow (Sunset Meadow), brook (First Steps), cloud, crystal, mushroom, village, cove
// Writes docs/critters/<scene>-*.jpg. Needs the dev server (BASE, default http://localhost:5173).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const [onlyScenes, onlyKinds] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = "docs/critters";
mkdirSync(OUT, { recursive: true });
const SCENES = {
  menu: { url: "/?noauto", menu: true },
  meadow: { url: "/play.html?file=sunset-meadow&noauto" },
  brook: { url: "/play.html?level=first-steps&noauto" },
  cloud: { url: "/play.html?level=temple-of-winds&noauto" },
  crystal: { url: "/play.html?level=geode-deeps&noauto" },
  mushroom: { url: "/play.html?level=lantern-glade&noauto" },
  village: { url: "/play.html?level=glowcap-village&noauto" },
  cove: { url: "/play.html?file=cove-low-tide&noauto" },
};
/** How close to go for each kind (rig zoom), and whether it lives in the sky (seen from afar). */
const CLOSE = { rabbit: 1, duck: 1, duckling: 1.02, fox: 0.98, bee: 1.03, songbird: 1.02, chicken: 1, cat: 0.98, frog: 1.03, lilypad: 0.98, fish: 0.98, dragonfly: 1.02,
  dove: 1.01, moth: 1.01, beetle: 1.03, bat: 1, glowworm: 0.95, hedgehog: 1.02, crab: 1.02, petal: 0.95 };
const SKY = { balloon: 0.5, kite: 0.6, whale: 0.32, cloudlet: 0.35, swift: 0.5 };

const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: false } };

const jpg = async (page, name) => {
  const png = `${OUT}/${name}.png`;
  await page.screenshot({ path: png });
  execFileSync("magick", [png, "-quality", "84", `${OUT}/${name}.jpg`]);
  execFileSync("rm", [png]);
  return `${OUT}/${name}.jpg`;
};
/** Four frames over two seconds, side by side (each cropped to the middle of the view). */
const sequence = async (page, name) => {
  const frames = [];
  for (let k = 0; k < 4; k++) {
    const png = `${OUT}/_${name}-${k}.png`;
    await page.screenshot({ path: png, clip: { x: 300, y: 180, width: 840, height: 560 } });
    frames.push(png);
    await page.waitForTimeout(600);
  }
  execFileSync("magick", [...frames, "-resize", "640x427", "+append", "-quality", "84", `${OUT}/${name}.jpg`]);
  execFileSync("rm", frames);
  console.log("seq", name);
};

for (const [key, sc] of Object.entries(SCENES)) {
  if (onlyScenes && !onlyScenes.split(",").includes(key)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${key}] pageerror ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("rtt()") && console.log(`[${key}] ${m.text()}`));
  await page.goto(BASE + sc.url);
  const world = sc.menu ? "window.__menu?.world" : "window.__v2";
  await page.waitForFunction(`${world}?.dressing?.critters && !document.getElementById("loading")`, null, { timeout: 180000 });
  if (!sc.menu) await page.evaluate(() => { window.__v2.solve?.(); window.__v2.setSpeed?.(1); });
  await page.waitForTimeout(7000);
  console.log(key, "kinds:", JSON.stringify(await page.evaluate(`${world}.dressing.critters.where()`)));
  await jpg(page, `${key}-opening`);
  if (sc.menu) {
    await sequence(page, `${key}-sequence-a`);
    await page.waitForTimeout(5000);
    await sequence(page, `${key}-sequence-b`);
    await ctx.close();
    continue;
  }
  // Close-ups: the HUD hidden, the camera on one of each kind.
  await page.addStyleTag({ content: "body > *:not(#c) { visibility: hidden !important; }" });
  const kinds = await page.evaluate(() => window.__v2.dressing.critters.where());
  for (const kind of kinds) {
    if (onlyKinds && !onlyKinds.split(",").includes(kind)) continue;
    const pick = await page.evaluate((kind) => {
      const v = window.__v2, ps = v.dressing.critters.where(kind);
      if (!ps.length) return null;
      // The one nearest the island's middle (more likely in the clear).
      const i = v.gen.decor.island;
      ps.sort((a, b) => Math.hypot(a[0] - i.cx, a[2] - i.cz) - Math.hypot(b[0] - i.cx, b[2] - i.cz));
      return { p: ps[0], c: [i.cx, i.cz] };
    }, kind);
    if (!pick) continue;
    await page.evaluate(({ kind, pick, close, sky }) => {
      const v = window.__v2, r = v.rig, [x, y, z] = pick.p;
      v.cam.follow = null;
      if (sky !== undefined) {
        // From the island's far side, looking out at it.
        r.goal.set(x, y, z);
        r.yaw = Math.atan2(pick.c[0] - x, pick.c[1] - z) + 0.5;
        r.zoom = r.zoomGoal = sky;
        r.pitchBias = -0.15;
      } else {
        // The rig looks a little above its target when close: aim low so the critter's in the middle.
        const zz = close ?? 1, dy = 0.5 * Math.min(1, zz) - 0.12;
        r.goal.set(x, y - dy, z);
        r.zoom = r.zoomGoal = zz;
        r.pitchBias = 0.32;
        // Keep it in view as it moves: follow whichever of its kind is nearest where it was.
        const last = r.goal.clone().set(x, y, z);
        v.cam.follow = () => {
          let best = null, bd = Infinity;
          for (const p of v.dressing.critters.where(kind)) {
            const d = (p[0] - last.x) ** 2 + (p[1] - last.y) ** 2 + (p[2] - last.z) ** 2;
            if (d < bd) (bd = d), (best = p);
          }
          if (best && bd < 4) last.set(best[0], best[1], best[2]);
          return last.clone().setY(last.y - dy);
        };
      }
      r.target.copy(r.goal);
    }, { kind, pick, close: CLOSE[kind], sky: SKY[kind] });
    await page.waitForTimeout(1500);
    await sequence(page, `${key}-${kind}`);
  }
  await ctx.close();
}
await browser.close();
