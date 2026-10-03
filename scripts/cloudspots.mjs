// Open ground on a level's island, for placing props by hand: node scripts/cloudspots.mjs <level> [radius] [count]
// Lists spots (x, z, ground height) with at least `radius` of flat land round them, clear of every way the
// Driftlings go, the homes, portals, trees and what the Cloud Sea decor placed — roomiest first.
// Needs the dev server (BASE, default http://localhost:5173).
import { chromium } from "playwright-core";

const [level, radius = "2.5", count = "12"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await (await browser.newContext({ viewport: { width: 800, height: 500 } })).newPage();
await page.goto(`${process.env.BASE ?? "http://localhost:5173"}/play.html?level=${level}&noauto`);
await page.waitForFunction(() => window.__v2?.dressing?.def && !document.getElementById("loading"), null, { timeout: 120000 });
const spots = await page.evaluate(([R, N]) => {
  const v = window.__v2, def = v.dressing.def, m = def.landmarks ?? {};
  const avoid = [];
  for (const w of m.ways ?? []) avoid.push([w.x, w.z, 1.4]);
  for (const h of m.homes ?? []) avoid.push([h.x, h.z, 3.5]);
  for (const e of m.entrances ?? []) avoid.push([e.x, e.z, 3]);
  for (const [x, z] of def.trees) avoid.push([x, z, 1.6]);
  for (const s of v.scene.getObjectByName("cloud-gardens")?.userData.placed ?? []) {
    const [, xz] = s.split(" ");
    const [x, z] = xz.split(",").map(Number);
    avoid.push([x, z, 1.4]);
  }
  for (const p of def.props ?? []) avoid.push([p.at[0], p.at[1], 1.5]);
  const { cx, cz, rx, rz } = def.island;
  const out = [];
  for (let x = cx - rx * 1.3; x <= cx + rx * 1.3; x += 0.75) {
    for (let z = cz - rz * 1.3; z <= cz + rz * 1.3; z += 0.75) {
      if (def.onLand && !def.onLand(x, z)) continue;
      const h = def.heightAt(x, z);
      let ok = true;
      for (let a = 0; a < 8 && ok; a++) {
        const px = x + Math.cos(a * 0.785) * R, pz = z + Math.sin(a * 0.785) * R;
        if ((def.onLand && !def.onLand(px, pz)) || Math.abs(def.heightAt(px, pz) - h) > 0.35) ok = false;
      }
      if (!ok) continue;
      let clear = Infinity;
      for (const [ax, az, ar] of avoid) clear = Math.min(clear, Math.hypot(ax - x, az - z) - ar);
      if (clear < R) continue;
      out.push({ x: +x.toFixed(1), z: +z.toFixed(1), h: +h.toFixed(1), clear: +clear.toFixed(1) });
    }
  }
  out.sort((a, b) => b.clear - a.clear);
  const picked = [];
  for (const s of out) if (picked.every((p) => Math.hypot(p.x - s.x, p.z - s.z) > R * 2)) picked.push(s);
  return picked.slice(0, N);
}, [Number(radius), Number(count)]);
for (const s of spots) console.log(`at [${s.x}, ${s.z}]  ground ${s.h}  clear ${s.clear}`);
await browser.close();
