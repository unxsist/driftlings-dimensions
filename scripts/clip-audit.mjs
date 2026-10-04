// Clipping audit: plays every campaign level's solution and an idle run in headless Chrome and
// measures, in every drawn frame, how each Driftling sits against what is drawn under and around
// it: its feet against the surface it stands on (the terrain's own chunk meshes, the builders'
// planks, the crumbling bridges' boards, the water), and its body (fifteen points through its
// volume, plus the top of its head) against solid ground. Reports the worst float and sink, and
// the most of a body buried in rock, per state, with the tick, and shoots close-ups of the worst.
//
//   node scripts/clip-audit.mjs [--out docs/clipping/before] [--levels first-steps,geode-deeps]
//                               [--speed 4] [--idle 2400] [--shots 4] [--base http://localhost:5201]
//   node scripts/clip-audit.mjs --replay docs/clipping/before/audit.json --out docs/clipping/after
//       (also shoots the moments the earlier audit found worst, so they can be put side by side)
//
// Needs the dev server (`cd apps/game && npx vite --port 5201`). Writes <out>/audit.json,
// <out>/shots/*.jpg and <out>/contact.jpg; scripts/clip-report.mjs turns audits into markdown.
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { install } from "./clip-lib.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, def) => {
  const k = process.argv.indexOf(`--${name}`);
  return k >= 0 ? process.argv[k + 1] : def;
};
const base = arg("base", "http://localhost:5201");
const out = resolve(root, arg("out", "docs/clipping/before"));
const speed = Number(arg("speed", "4"));
const idleTicks = Number(arg("idle", "2400"));
const shotsPer = Number(arg("shots", "4"));
const replayFrom = arg("replay", null);
const campaign = readFileSync(join(root, "packages/levels3/src/index.ts"), "utf8").match(/CAMPAIGN3 = \[([\s\S]*?)\] as const/)[1].match(/"([a-z0-9-]+)"/g).map((s) => s.slice(1, -1));
const levels = arg("levels", null)?.split(",") ?? campaign;
mkdirSync(join(out, "shots"), { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "high", renderScale: 1, upscaler: "fsr", antialias: "smaa", shadows: "high", softShadows: true, ao: true, bloom: 0.75, dof: "off", dofStrength: 1, godrays: 0.35, vignette: 0.4, sharpen: 0, grass: 1, fpsCap: 0, stats: "off" }, gameplay: { hints: false, fastStart: false, aimSlowmo: false, autoPause: false }, audio: { master: 0 } }));
});

const results = replayFrom ? JSON.parse(readFileSync(resolve(root, replayFrom), "utf8")) : null;
const audit = { when: new Date().toISOString(), speed, idleTicks, levels: {} };
const sevOf = (r, kind) => (kind === "sink" ? r.v : kind === "float" ? r.v * 0.8 : kind === "body" ? r.v * 0.6 + Math.min(1, r.deep ?? 0) : kind === "wall" ? Math.min(1, Math.abs(r.v - 0.3)) * 0.5 : 0);

for (const name of levels) {
  const page = await ctx.newPage();
  const logs = [];
  page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") logs.push(`[error] ${m.text()}`); });
  const t0 = Date.now();
  await page.goto(`${base}/play.html?level=${name}&nointro&noauto`);
  try {
    await page.waitForFunction(() => window.__v2 && window.__v2.sim && window.__v2.terrain.chunks.length > 0 && window.__perf && window.__perf().load.total > 0, null, { timeout: 240000 });
  } catch (e) {
    console.log(`${name}: didn't load (${e.message.split("\n")[0]})`, logs.join(" | "));
    await page.close();
    continue;
  }
  await page.waitForTimeout(1500);
  await page.addStyleTag({ content: "body > *:not(canvas):not(#c) { visibility: hidden !important; }" });
  const idx = await page.evaluate(install);
  const lvl = { name, load: (Date.now() - t0) / 1000, terrain: idx, runs: {}, shots: [] };
  for (const m of ["solve", "idle"]) {
    const cap = m === "solve" ? 60 * 60 * 12 : idleTicks;
    await page.evaluate(([m, sp, cap]) => window.__clip.run(m, sp, cap), [m, speed, cap]);
    const r0 = Date.now();
    await page.waitForFunction(() => {
      const v = window.__v2;
      return v.sim.finished || v.sim.tick >= window.__clip.cap;
    }, null, { timeout: 900000, polling: 500 });
    const res = await page.evaluate(() => {
      const s = JSON.parse(JSON.stringify(window.__clip.stats));
      for (const k of Object.keys(window.__clip.stats)) delete window.__clip.stats[k];
      return { stats: s, tick: window.__v2.sim.tick, saved: window.__v2.sim.stats.saved, frames: window.__clip.frames() };
    });
    lvl.runs[m] = { ...res, secs: (Date.now() - r0) / 1000 };
  }
  // The worst moments: the deepest sinks, the highest floats and the most buried bodies.
  const cands = [];
  for (const [m, r] of Object.entries(lvl.runs)) for (const [c, s] of Object.entries(r.stats)) for (const kind of ["sink", "float", "body", "wall"]) {
    const w = s[kind];
    if (!w) continue;
    const sev = sevOf(w, kind);
    if ((kind === "sink" && w.v > 0.05) || (kind === "float" && w.v > 0.06) || (kind === "body" && w.v >= 0.1) || (kind === "wall" && Math.abs(w.v - 0.3) > 0.3)) cands.push({ cat: c, kind, ...w, mode: m, sev });
  }
  cands.sort((a, b) => b.sev - a.sev);
  const picked = [];
  // The two cases players see most come first: walking into rock where a link is to be opened
  // (and the work itself), and rising up through the lip of a ledge.
  const PRIORITY = /^(WALK@(tunnel|dig|blast)|WALK:tunnel|BASH|DIG|LIFT|SOAR|CLIMB|BOUNCE|GLIDE|FLOAT:drop|FALL:drop)$/;
  for (const c of cands.filter((c) => PRIORITY.test(c.cat) && (c.kind === "body" || c.kind === "sink"))) {
    if (picked.length >= Math.ceil(shotsPer / 2)) break;
    if (picked.some((p) => Math.hypot(p.at[0] - c.at[0], p.at[1] - c.at[1], p.at[2] - c.at[2]) < 1.2)) continue;
    picked.push(c);
  }
  for (const c of cands) {
    if (picked.includes(c)) continue;
    if (picked.length >= shotsPer) break;
    if (picked.some((p) => p.cat === c.cat && p.kind === c.kind)) continue;
    if (picked.some((p) => Math.hypot(p.at[0] - c.at[0], p.at[1] - c.at[1], p.at[2] - c.at[2]) < 1.2)) continue;
    picked.push(c);
  }
  // Replaying an earlier audit: shoot its moments too (for side-by-sides).
  const again = results?.levels?.[name]?.shots ?? [];
  const shoot = [...picked.map((p) => ({ ...p, tag: "worst" })), ...again.map((p) => ({ ...p, beforeFile: p.file, tag: "again" }))];
  for (const [k, c] of shoot.entries()) {
    const at = await page.evaluate(([m, tick, id, alpha]) => window.__clip.freeze(m, tick, id, alpha), [c.mode, c.tick, c.id, c.alpha]);
    if (!at) continue;
    await page.waitForTimeout(1600);
    const [sx, sy] = await page.evaluate((p) => window.__clip.screenOf(p), at);
    const w = 560, h = 400;
    const x = Math.max(0, Math.min(1280 - w, Math.round(sx - w / 2))), y = Math.max(0, Math.min(800 - h, Math.round(sy - h * 0.62)));
    const file = `shots/${name}-${c.tag}-${k}-${c.cat.replace(/[^A-Za-z0-9]+/g, "_")}-${c.kind}.jpg`;
    await page.screenshot({ path: join(out, file), type: "jpeg", quality: 82, clip: { x, y, width: w, height: h } });
    const shot = { file, beforeFile: c.beforeFile, cat: c.cat, kind: c.kind, v: c.v, deep: c.deep, mode: c.mode, tick: c.tick, id: c.id, alpha: c.alpha, at: c.at, tag: c.tag };
    if (c.tag === "worst") lvl.shots.push(shot);
    else (lvl.again ??= []).push(shot);
  }
  lvl.logs = logs.slice(0, 10);
  audit.levels[name] = lvl;
  writeFileSync(join(out, "audit.json"), JSON.stringify(audit, null, 1));
  const worst = Object.entries({ ...lvl.runs.solve.stats }).map(([c, s]) => `${c}:${s.sink ? "-" + s.sink.v.toFixed(2) : ""}${s.float ? "+" + s.float.v.toFixed(2) : ""}${s.body ? " b" + s.body.v.toFixed(2) : ""}`).join("  ");
  console.log(`${name}: load ${lvl.load.toFixed(0)}s, solve ${lvl.runs.solve.tick}t (${lvl.runs.solve.saved} home, ${lvl.runs.solve.secs.toFixed(0)}s, ${lvl.runs.solve.frames} frames), idle ${lvl.runs.idle.tick}t; ${lvl.shots.length} shots\n   ${worst}${logs.length ? `\n   ${logs.slice(0, 3).join(" | ")}` : ""}`);
  await page.close();
}

// A contact sheet of every close-up (and, replaying, each earlier moment beside its new look).
const sheet = await ctx.newPage();
const cells = Object.values(audit.levels).flatMap((l) => (replayFrom ? (l.again ?? []).map((s) => ({ ...s, level: l.name })) : l.shots.map((s) => ({ ...s, level: l.name }))));
const beforeDir = replayFrom ? dirname(resolve(root, replayFrom)) : null;
const html = `<html><body style="margin:0;background:#2b1f1a;font:12px system-ui;color:#f3e6cf"><div style="display:grid;grid-template-columns:repeat(${replayFrom ? 2 : 4},1fr);gap:6px;padding:6px">${cells.map((c) => {
  const label = `${c.level} · ${c.cat} · ${c.kind} ${c.kind === "body" ? `${Math.round(c.v * 100)}% inside` : `${c.v.toFixed(2)}`} · ${c.mode} t${c.tick}`;
  const img = (src) => `<img src="file://${src}" style="width:100%;display:block">`;
  return replayFrom
    ? `<div>${img(join(beforeDir, c.beforeFile))}<div>before: ${label}</div></div><div>${img(join(out, c.file))}<div>after</div></div>`
    : `<div>${img(join(out, c.file))}<div>${label}</div></div>`;
}).join("")}</div></body></html>`;
writeFileSync(join(out, "contact.html"), html);
await sheet.setViewportSize({ width: 1600, height: 900 });
await sheet.goto(`file://${join(out, "contact.html")}`);
await sheet.waitForTimeout(800);
await sheet.screenshot({ path: join(out, "contact.jpg"), type: "jpeg", quality: 78, fullPage: true });
unlinkSync(join(out, "contact.html"));
await browser.close();
console.log(`wrote ${join(out, "audit.json")} and ${join(out, "contact.jpg")}`);
