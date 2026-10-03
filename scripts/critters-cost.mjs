// The critters' cost (apps/game/src/v2/world/critters.ts): the draw calls they add (their group
// shown and hidden by turns in the same page, averaged, since a frame's draws swing with what's
// on screen), and their own CPU time per frame (critters.update plus the grass's trampler list),
// on the ultra preset. Steadier than whole-frame timings on a busy machine.
//   node scripts/critters-cost.mjs [scene,scene…]   (BASE=http://localhost:<port>)
import { chromium } from "playwright-core";
const BASE = process.env.BASE ?? "http://localhost:5173";
const SCENES = {
  menu: ["/?noauto", "window.__menu?.world"],
  l1: ["/play.html?level=brookside-stroll&noauto", "window.__v2"],
  l5: ["/play.html?level=geode-deeps&noauto", "window.__v2"],
  l8: ["/play.html?level=lantern-glade&noauto", "window.__v2"],
  meadow: ["/play.html?file=sunset-meadow&noauto", "window.__v2"],
  brook: ["/play.html?level=first-steps&noauto", "window.__v2"],
  cloud: ["/play.html?level=temple-of-winds&noauto", "window.__v2"],
  cove: ["/play.html?file=cove-low-tide&noauto", "window.__v2"],
};
const only = process.argv[2]?.split(",");
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "ultra", renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4, fpsCap: 0, stats: "off" }, gameplay: { hints: false } };
for (const [key, [path, world]] of Object.entries(SCENES)) {
  if (only && !only.includes(key)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
  const page = await ctx.newPage();
  page.setDefaultTimeout(240000);
  await page.goto(`${BASE}${path}&perf`, { timeout: 240000 });
  await page.waitForFunction(`${world}?.dressing?.critters && window.__perf && window.__perf().firstFrame > 0`, null, { timeout: 240000 });
  await page.waitForTimeout(5000);
  const row = await page.evaluate(async (world) => {
    const w = eval(world), c = w.dressing.critters;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    // Draws: shown and hidden by turns, a frame's worth each, many times over.
    let on = 0, off = 0;
    for (let k = 0; k < 40; k++) {
      c.group.visible = true;
      await frame();
      on += window.__perf().drawCalls;
      c.group.visible = false;
      await frame();
      off += window.__perf().drawCalls;
    }
    c.group.visible = true;
    // CPU: time the critters' own work for a few seconds.
    const orig = c.update.bind(c), origT = c.tramplers.bind(c);
    const times = [];
    let acc = 0;
    c.tramplers = (...a) => { const t0 = performance.now(); const r = origT(...a); acc += performance.now() - t0; return r; };
    c.update = (...a) => { const t0 = performance.now(); orig(...a); times.push(performance.now() - t0 + acc); acc = 0; };
    await new Promise((r) => setTimeout(r, 5000));
    c.update = orig;
    c.tramplers = origT;
    times.sort((a, b) => a - b);
    const mean = times.reduce((s, x) => s + x, 0) / Math.max(1, times.length);
    return { kinds: c.where().length, draws: +((on - off) / 40).toFixed(1), cpuMean: +mean.toFixed(3), cpuP95: +(times[Math.floor(times.length * 0.95)] ?? 0).toFixed(2), frames: times.length };
  }, world);
  console.log(JSON.stringify({ key, ...row }));
  await ctx.close();
}
await browser.close();
