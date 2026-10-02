// Hitches around the teaching demos: the intro card's live demo playing and looping, going to its
// next demo, closing the card into play, and "How it works" from the pause card.
//   node scripts/teach-hitch.mjs [level=1]   (BASE=http://localhost:5173)
// Prints the worst frame and the new GPU pipelines (shader compiles) after each step: the intro's
// demos are warmed while the level loads, so its steps should compile nothing.
import { chromium } from "playwright-core";

const [level = "1"] = process.argv.slice(2);
const base = process.env.BASE ?? "http://localhost:5173";
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await page.addInitScript(() => {
  localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "ultra", renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8, dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4, fpsCap: 0, stats: "off" }, gameplay: { hints: false } }));
  window.__frames = [];
  let last = 0;
  const tick = (t) => {
    if (last) window.__frames.push([t, t - last]);
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.__pipelines = 0;
  for (const name of ["createRenderPipeline", "createRenderPipelineAsync", "createComputePipeline", "createComputePipelineAsync"]) {
    const orig = GPUDevice.prototype[name];
    GPUDevice.prototype[name] = function (...a) {
      window.__pipelines++;
      (window.__pipeLabels ??= []).push(`${window.__pipelines} ${a[0]?.label ?? "?"} ${a[0]?.fragment?.targets?.map((t) => t?.format).join("+") ?? ""} x${a[0]?.multisample?.count ?? 1}`);
      return orig.apply(this, a);
    };
  }
});
await page.goto(`${base}/play.html?level=${level}&intro`);
await page.waitForFunction(() => window.__v2?.session?.debug?.teacher?.player?.drawn, null, { timeout: 180000 });
await page.waitForTimeout(2500);

async function around(label, js, ms = 1500) {
  const [t0, p0] = await page.evaluate(() => [performance.now(), window.__pipelines]);
  if (js) await page.evaluate(js);
  await page.waitForTimeout(ms);
  const worst = await page.evaluate((t0) => Math.max(0, ...window.__frames.filter(([t]) => t >= t0).map(([, d]) => d)), t0);
  const compiled = (await page.evaluate(() => window.__pipelines)) - p0;
  console.log(`${label.padEnd(34)} worst frame ${worst.toFixed(0).padStart(4)} ms   new shaders ${compiled}`);
  if (compiled && process.env.WHY) console.log(await page.evaluate((n) => window.__pipeLabels.slice(-n).join("\n"), compiled));
}

await around("intro demo plays (and loops)", "", 14000);
await around("next demo in the carousel", "window.__v2.session.debug.teacher.top?.select(1)", 9000);
await around("Let's go: into play", "document.querySelector('.c-go')?.click()", 4000);
await around("How it works from the pause card", "(() => { const c = window.__v2.session.debug.cards; c.showPause(); document.querySelector('.c-how-p')?.click(); })()", 5000);
await around("back to the game", "document.querySelector('.library .c-back')?.click()", 3000);
await browser.close();
