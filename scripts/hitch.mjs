// Mid-game hitches: the longest frames around things that happen during play (the first
// Driftlings walking out, planting a guide's signpost, pulling it up again).
//   node scripts/hitch.mjs [level] [extra query, e.g. classiclights]   (BASE=https://… to test a deploy; MOMENTS=<s> to idle that long at the end)
// Needs the dev server on :5173. Prints the worst frame (ms) in the second after each event.
import { chromium } from "playwright-core";

const [level = "1", extra = ""] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await ctx.addInitScript(() => {
  localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "ultra", renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4, fpsCap: 0, stats: "off" }, gameplay: { hints: false } }));
  // Every frame's length, from requestAnimationFrame.
  window.__frames = [];
  let last = 0;
  const tick = (t) => {
    if (last) window.__frames.push([t, t - last]);
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // New GPU pipelines (= shader compiles): there should be none once the game is on screen.
  window.__pipelines = 0;
  for (const name of ["createRenderPipeline", "createRenderPipelineAsync", "createComputePipeline", "createComputePipelineAsync"]) {
    const orig = GPUDevice.prototype[name];
    GPUDevice.prototype[name] = function (...a) {
      window.__pipelines++;
      return orig.apply(this, a);
    };
  }
});
const page = await ctx.newPage();
await page.goto(`${process.env.BASE ?? "http://localhost:5173"}/play.html?level=${level}${extra ? `&${extra}` : ""}`);
await page.waitForFunction(() => window.__v2 && window.__v2.sim && window.__perf && window.__perf().load.total > 0, null, { timeout: 180000 });
await page.waitForTimeout(3000);
// A level that waits at the portal (the calm start: ?calm, or the first lesson's ?prologue) is let out first.
await page.evaluate(() => {
  window.__coach?.jump("letout");
  window.__v2.letOut?.();
});

/** Run `js` in the page, then report the longest frame in the following `ms`. */
async function around(label, js, ms = 1200) {
  const [t0, p0] = await page.evaluate(() => [performance.now(), window.__pipelines]);
  if (js) await page.evaluate(js);
  await page.waitForTimeout(ms);
  const worst = await page.evaluate((t0) => Math.max(0, ...window.__frames.filter(([t]) => t >= t0).map(([, d]) => d)), t0);
  const typical = await page.evaluate((t0) => {
    const d = window.__frames.filter(([t]) => t < t0).slice(-120).map(([, d]) => d).sort((a, b) => a - b);
    return d[Math.floor(d.length / 2)] ?? 0;
  }, t0);
  const compiled = (await page.evaluate(() => window.__pipelines)) - p0;
  console.log(`${label.padEnd(32)} worst frame ${worst.toFixed(0).padStart(4)} ms   (typical ${typical.toFixed(0)} ms)   new shaders ${compiled}`);
}

// Nothing at all (a baseline: nothing should compile while the game just runs).
await around("idle, paused", "window.__v2.setSpeed(0.0001)", 3000);
await around("idle, running", "window.__v2.setSpeed(1)", 3000);
// The first Driftlings: start the release and let a few walk out.
await around("first Driftlings walk out", "window.__v2.setSpeed(2)", 4000);
// Plant a guide's signpost at the first junction, then pull it up (as the guide skill would).
const plant = `(() => {
  const v = window.__v2, L = v.gen.level;
  for (let n = 0; n < L.nodes.length; n++) {
    const out = L.edges.map((e, k) => [e, k]).filter(([e]) => e.a === n || e.b === n);
    if (out.length >= 3) { window.__junction = [n, out[1][1]]; v.send({ tick: v.sim.tick, kind: "post", node: n, edge: out[1][1] }); return n; }
  }
  return -1;
})()`;
await around("plant a signpost", plant);
await around("pull the signpost up", `(() => { const v = window.__v2, [n] = window.__junction; v.send({ tick: v.sim.tick, kind: "unpost", node: n }); })()`);
// Every other skill the level has, on the first Driftling that can take it.
const skills = await page.evaluate(() => Object.keys(window.__v2.gen.level.skills).filter((k) => k !== "guide"));
for (const skill of skills) {
  const ok = await page.evaluate(async (skill) => {
    const v = window.__v2;
    for (let tries = 0; tries < 60; tries++) {
      for (let i = 0; i < v.sim.stats.spawned; i++) if (v.sim.canAssign(i, skill)) return i;
      await new Promise((r) => setTimeout(r, 100));
    }
    return -1;
  }, skill);
  if (ok < 0) {
    console.log(`${skill.padEnd(32)} (no Driftling could take it)`);
    continue;
  }
  await around(`assign ${skill}`, `window.__v2.send({ tick: window.__v2.sim.tick, kind: "assign", driftling: ${ok}, skill: "${skill}" })`, 2500);
}
// MOMENTS=<seconds>: then just let the island live that long (the critters' moments come and go:
// a rabbit out of its burrow, the flock, the sky whale), slowed so the level doesn't end.
if (process.env.MOMENTS) await around(`ambient moments (${process.env.MOMENTS} s)`, "window.__v2.setSpeed(0.3)", Number(process.env.MOMENTS) * 1000);
await browser.close();
