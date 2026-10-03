// Mushroom Forest art pass: find open spots on a level's island for hand-placed hero props (well
// off the paths, level, clear of the giants, the homes and each other).
//   node scripts/mushart-spots.mjs <level> [count] [minPath] [radius]
// Prints [x, z, height, distance to path, yaw towards the nearest path] per spot. Needs the dev server (BASE).
import { chromium } from "playwright-core";

const [level, count = "6", minPath = "3.2", radius = "2"] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.goto(`${BASE}/play.html?level=${level}&noauto`);
await page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 120000 });
const out = await page.evaluate(([count, minPath, R]) => {
  const v = window.__v2, def = v.world.dressing.def, Q = 1024;
  const pts = v.gen.compiled.edges.flatMap((e) => e.pts);
  const pathDist = (x, z) => Math.sqrt(Math.min(...pts.map((p) => (p[0] - x) ** 2 + (p[2] - z) ** 2)));
  const homes = v.gen.level.nodes.filter((n) => n.exit || n.entrance).map((n) => [n.pos[0] / Q, n.pos[2] / Q]);
  const nodes = v.gen.level.nodes.map((n) => [n.pos[0] / Q, n.pos[2] / Q]);
  const { cx, cz, rx, rz } = def.island;
  const found = [];
  for (let gx = -1; gx <= 1; gx += 0.04) for (let gz = -1; gz <= 1; gz += 0.04) {
    const x = cx + gx * rx, z = cz + gz * rz;
    if (def.onLand && !def.onLand(x, z)) continue;
    const pd = pathDist(x, z);
    if (pd < minPath || pd > minPath + 6) continue;
    const h = def.heightAt(x, z);
    let ok = true;
    for (let a = 0; a < 8 && ok; a++) {
      const dx = Math.cos(a * Math.PI / 4) * R, dz = Math.sin(a * Math.PI / 4) * R;
      if ((def.onLand && !def.onLand(x + dx, z + dz)) || Math.abs(def.heightAt(x + dx, z + dz) - h) > 0.4) ok = false;
    }
    if (!ok) continue;
    if (def.trees.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < R + 2.5)) continue;
    if (homes.some(([hx, hz]) => Math.hypot(hx - x, hz - z) < R + 4)) continue;
    if (nodes.some(([nx, nz]) => Math.hypot(nx - x, nz - z) < R + 1.5)) continue;
    found.push({ x, z, h, pd });
  }
  // Spread them out: greedy, farthest from the paths first.
  found.sort((a, b) => b.pd - a.pd);
  const pick = [];
  for (const f of found) {
    if (pick.length >= count) break;
    if (pick.some((p) => Math.hypot(p[0] - f.x, p[1] - f.z) < 7)) continue;
    const e = 0.5, gx = pathDist(f.x + e, f.z) - pathDist(f.x - e, f.z), gz = pathDist(f.x, f.z + e) - pathDist(f.x, f.z - e);
    pick.push([+f.x.toFixed(1), +f.z.toFixed(1), +f.h.toFixed(2), +f.pd.toFixed(1), Math.round((Math.atan2(-gx, -gz) * 180) / Math.PI)]);
  }
  return { island: def.island, trees: def.trees.length, pick };
}, [Number(count), Number(minPath), Number(radius)]);
console.log(JSON.stringify(out));
await browser.close();
