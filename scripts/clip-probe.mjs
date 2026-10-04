// Traces Driftlings through a stretch of a level's run, frame by frame, for working out a clipping
// case that scripts/clip-audit.mjs found: the sim's state, edge and height, where the Driftling is
// drawn, how it meets the ground (actors/footing.ts), the ground probe's floor under it, and the
// drawn terrain's surfaces in its column (from the meshes, as the audit measures).
//   node scripts/clip-probe.mjs <level> <solve|idle> <ids: 3 or 3,7 or all> <fromTick> <toTick> [--speed 1] [--every 1]
// Needs the dev server (BASE, default http://localhost:5201). Prints one line per frame and id.
import { chromium } from "playwright-core";
import { install } from "./clip-lib.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  if (i < 0) return d;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const speed = Number(opt("speed", "1"));
const every = Number(opt("every", "1"));
const [level, mode = "solve", idsArg = "all", from = "0", to = "999999"] = args;
const BASE = process.env.BASE ?? "http://localhost:5201";
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const ctx = await browser.newContext({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "low" }, gameplay: { hints: false }, audio: { master: 0 } })));
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("[pageerror]", e.message, (e.stack ?? "").split("\n").slice(1, 4).join(" / ")));
await page.goto(`${BASE}/play.html?level=${level}&nointro&noauto`);
await page.waitForFunction(() => window.__v2?.sim && window.__v2.terrain.chunks.length > 0 && window.__perf && window.__perf().load.total > 0, null, { timeout: 240000 });
await page.waitForTimeout(1000);
await page.evaluate(install);
const rows = await page.evaluate(async ([mode, idsArg, from, to, speed, every]) => {
  const v = window.__v2, S = v.session.debug, D = S.driftlings, C = window.__clip;
  const ids = idsArg === "all" ? null : idsArg.split(",").map(Number);
  const NAMES = { 0: "ARRIVE", 1: "WALK", 2: "GUIDE", 3: "BUILD", 4: "BASH", 5: "DIG", 6: "FALL", 7: "FLOAT", 8: "LIFT", 9: "CLIMB", 10: "EXITING", 11: "SAVED", 12: "DEAD", 13: "BOUNCE", 14: "RIDE", 15: "GLIDE", 16: "SOAR", 17: "WARP", 20: "WAIT", 21: "WASH", 22: "PADDLE" };
  const out = [];
  let frame = 0;
  const update = D.update.bind(D);
  D.update = (view, alpha, now, dt, sp) => {
    update(view, alpha, now, dt, sp);
    const sim = S.sim, t = sim.tick;
    if (t < from || t > to || frame++ % every) return;
    const L = sim.lem;
    C.sync();
    for (let i = 0; i < sim.stats.spawned; i++) {
      if (ids && !ids.includes(i)) continue;
      const a = D.actors[i];
      if (!a?.shown) continue;
      const st = L.state[i], E = S.level.edges[L.edge[i]];
      const p = a.root.position;
      const col = C.column(p.x, p.z).filter((c) => Math.abs(c.y - p.y) < 2.5).map((c) => `${(c.y - p.y).toFixed(2)}${c.up ? "^" : "v"}`).join(" ");
      // The audit's body test: three heights at the middle, front, back and either side (which are in rock, how deep).
      const fwx = Math.sin(a.yaw), fwz = Math.cos(a.yaw), body = [];
      for (const [f, sd, tag] of [[0, 0, "m"], [0.2, 0, "f"], [-0.2, 0, "b"], [0, 0.18, "l"], [0, -0.18, "r"]]) {
        const cx = p.x + fwx * f + fwz * sd, cz = p.z + fwz * f - fwx * sd, cl = C.column(cx, cz);
        for (const hgt of [0.15, 0.5, 0.85]) {
          const c = cl.find((c) => c.y > p.y + hgt);
          if (c?.up) body.push(`${tag}${hgt}:${(c.y - p.y - hgt).toFixed(2)}`);
        }
      }
      const [sx, sy, sz] = S.view.pos(i);
      const f = S.ground.floor(p.x, sy, p.z, 0.55, 0.95), vf = S.ground.floor(sx, sy, sz, 0.55, 0.95);
      // Under the path's own line (no sway), and how far down the ground is there (up to 3 units).
      const pts = E.pts, k = Math.min(pts.length - 1, Math.max(0, E.cum.findIndex((c) => c >= L.s[i])));
      const lx = pts[k][0] / 1024, ly = pts[k][1] / 1024, lz = pts[k][2] / 1024;
      const lf = S.ground.floor(lx, ly, lz, 0.55, 3);
      out.push(`t${t} #${i} ${NAMES[st] ?? st}/${E.kind}${E.cave ? "(cave)" : ""} s=${(L.s[i] / 1024).toFixed(2)}/${(E.cum[E.cum.length - 1] / 1024).toFixed(2)} view=(${sx.toFixed(2)},${sy.toFixed(2)},${sz.toFixed(2)}) drawn=(${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}) ground=${L.ground?.[i]} floor=${f === null ? "-" : (f - p.y).toFixed(2)} viewFloor=${vf === null ? "-" : (vf - sy).toFixed(2)} line=(${lx.toFixed(2)},${lz.toFixed(2)}) lineFloor=${lf === null ? "-" : (lf - ly).toFixed(2)} col[${col}]${body.length ? ` IN[${body.join(" ")}]` : ""}`);
    }
  };
  if (mode === "solve") S.solve();
  else S.start();
  S.letOut?.();
  S.speed = 8;
  while (S.sim.tick < from - 30 && !S.sim.finished) await new Promise((r) => setTimeout(r, 50));
  S.speed = speed;
  while (S.sim.tick < to && !S.sim.finished) await new Promise((r) => setTimeout(r, 50));
  D.update = update;
  return out;
}, [mode, idsArg, Number(from), Number(to), speed, every]);
console.log(rows.join("\n"));
await browser.close();
