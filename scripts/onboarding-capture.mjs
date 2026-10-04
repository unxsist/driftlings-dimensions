// A newcomer's first minutes, from a cleared profile: the main menu, Play, whatever comes next
// (the first lesson, the intro card, the level), with a shot at each step and a log of what moves
// when. Writes docs/onboarding/<label>/ (shots, timeline.json, and with VIDEO=1 a webm).
//   node scripts/onboarding-capture.mjs <label> [WxH]      (BASE=http://localhost:5201)
// The page is told it isn't driven by a script (so the intro card and the calm start show, as
// they do for a person).
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync, readdirSync, renameSync } from "node:fs";

const [label = "before", size = "1440x900"] = process.argv.slice(2);
const [W, H] = size.split("x").map(Number);
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = new URL(`../docs/onboarding/${label}/`, import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const touch = process.env.TOUCH === "1";

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = await browser.newContext({
  viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch,
  ...(process.env.VIDEO === "1" ? { recordVideo: { dir: OUT, size: { width: W, height: H } } } : {}),
});
await ctx.addInitScript(() => {
  // A person, not a script: the intro card and the calm start show as they would.
  Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
  // The graphics preset stays as a first launch on a fast machine picks it, so shots compare.
  if (!localStorage.getItem("driftlings.settings")) localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "high" } }));
  // New GPU pipelines (shader compiles), counted per page: none should come after the first frame.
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
// A tablet: only a coarse pointer, no hover (the host's own mouse would otherwise count as a fine one).
const touchCdp = touch ? await ctx.newCDPSession(page) : null;
if (touchCdp) await touchCdp.send("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "coarse" }, { name: "any-pointer", value: "coarse" }, { name: "hover", value: "none" }, { name: "any-hover", value: "none" }] });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !/rtt\(\)|status of|favicon/.test(m.text())) errors.push(m.text().slice(0, 200)); });

const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(1);
const log = [];
let shot = 0;
async function snap(name, note = "") {
  const file = `${String(++shot).padStart(2, "0")}-${name}.jpg`;
  await page.screenshot({ path: OUT + file, type: "jpeg", quality: 82 });
  const state = await page.evaluate(() => {
    const v = window.__v2;
    const txt = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null && !e.hidden).map((e) => e.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
    return {
      url: location.pathname + location.search,
      tick: v?.sim?.tick ?? null, spawned: v?.sim?.stats.spawned ?? null, saved: v?.sim?.stats.saved ?? null, lost: v?.sim?.stats.dead ?? null,
      clock: txt(".lh .clock .t")[0] ?? null,
      card: txt(".card-wrap:not(.closing) .card .title")[0] ?? null,
      hint: txt(".lh .hint:not(.gone)")[0] ?? null,
      coach: txt(".coach .cm-text")[0] ?? null,
      ready: txt(".ready-go")[0] ?? null,
      step: window.__coach?.step ?? null,
      pipelines: window.__pipelines ?? null,
    };
  }).catch(() => ({}));
  log.push({ t: Number(secs()), shot: file, note, ...state });
  console.log(`${secs().padStart(6)} s  ${file.padEnd(30)} ${note}  ${JSON.stringify(state)}`);
}
const waitPlay = () => page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 180000 });
/** A click on the page, or with TOUCH=1 a tap. */
const press = async (x, y) => {
  if (touch) await page.touchscreen.tap(x, y);
  else {
    await page.mouse.move(x, y);
    await page.waitForTimeout(300);
    await page.mouse.click(x, y);
  }
};
const click = async (sel) => {
  const el = await page.waitForSelector(sel, { timeout: 20000 });
  // (Hung signs sway: they're never "stable", so the click doesn't wait for that.)
  if (touch) await el.tap({ force: true });
  else await el.click({ force: true });
};

// ─── The menu ───────────────────────────────────────────────────────────────
await page.goto(`${BASE}/`);
await page.waitForFunction(() => window.__menu && !document.getElementById("loading"), null, { timeout: 120000 });
await page.waitForTimeout(2500);
await snap("menu", "the main menu, first launch");
await click('.tag[data-id="play"]');
await page.waitForURL(/play\.html|play\?/, { timeout: 30000 });
await waitPlay();
await page.waitForTimeout(1500);

const prologue = await page.evaluate(() => location.search.includes("prologue"));
if (prologue) {
  // ─── The first lesson ─────────────────────────────────────────────────────
  await snap("prologue-open", "the first lesson opens");
  const step = () => page.evaluate(() => window.__coach?.step ?? null);
  // A finger (TOUCH=1, real touch events) or the mouse: never both, so the page keeps seeing one kind of pointer.
  const cdp = touchCdp;
  const fingers = async (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const drag = async (dx, dy) => {
    const x0 = W * 0.5, y0 = H * 0.55;
    if (touch) {
      await fingers("touchStart", [[x0, y0]]);
      for (let k = 1; k <= 12; k++) await fingers("touchMove", [[x0 + (dx * k) / 12, y0 + (dy * k) / 12]]);
      await fingers("touchEnd", []);
      return;
    }
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    for (let k = 1; k <= 12; k++) await page.mouse.move(x0 + (dx * k) / 12, y0 + (dy * k) / 12);
    await page.mouse.up();
  };
  const zoomIn = async () => {
    if (touch) {
      // Two fingers spreading apart: a pinch out.
      const cx = W * 0.5, cy = H * 0.5;
      await fingers("touchStart", [[cx - 40, cy], [cx + 40, cy]]);
      for (let k = 1; k <= 10; k++) await fingers("touchMove", [[cx - 40 - k * 9, cy], [cx + 40 + k * 9, cy]]);
      await fingers("touchEnd", []);
      return;
    }
    for (let k = 0; k < 2; k++) {
      await page.mouse.move(W * 0.5, H * 0.5);
      await page.mouse.wheel(0, -120);
      await page.waitForTimeout(90);
    }
  };
  const until = async (want, ms = 30000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (want.includes(await step())) return true;
      await page.waitForTimeout(250);
    }
    return false;
  };
  await until(["look"]);
  await drag(260, 30);
  await page.waitForTimeout(800);
  await snap("prologue-looked", "dragged to look around");
  await until(["zoom"]);
  await zoomIn();
  await page.waitForTimeout(900);
  await snap("prologue-zoomed", "scrolled to zoom");
  for (const s of ["portal", "home"]) {
    await until([s]);
    await page.waitForTimeout(900);
    await snap(`prologue-${s}`, `the coach points at the ${s}`);
    await click(".coach .cm-next");
  }
  await until(["letout"]);
  await page.waitForTimeout(700);
  await snap("prologue-letout", "asked to let one out");
  await click(".ready-go");
  await page.waitForTimeout(3000);
  await snap("prologue-walking", "the Driftling walks out");
  await until(["plant"], 60000);
  await page.waitForTimeout(1200);
  await snap("prologue-fork", "paused at the fork: plant a signpost");
  // Click the glowing arrow (its spot on screen, as the coach shows it).
  const at = await page.evaluate(() => window.__coach?.spot ?? null);
  if (at) await press(at.x, at.y);
  await page.waitForTimeout(1500);
  await snap("prologue-planted", "the signpost is planted");
  await until(["guide"], 60000);
  await page.waitForTimeout(1200);
  await snap("prologue-guide", "held again: let the guide go");
  const g = await page.evaluate(() => window.__coach?.spot ?? null);
  if (g) await press(g.x, g.y);
  await until(["homeward", "end"], 30000);
  await page.waitForTimeout(1500);
  await snap("prologue-homeward", "the guide follows the others home");
  await until(["end"], 60000);
  await page.waitForSelector(".card-wrap.lesson .c-onward", { timeout: 30000 });
  await page.waitForTimeout(800);
  await snap("prologue-done", "home: the celebration");
  await click(".card-wrap.lesson .c-onward");
  await page.waitForURL(/level=1/, { timeout: 30000 });
  await waitPlay();
  await page.waitForTimeout(1500);
}

// ─── First Steps ────────────────────────────────────────────────────────────
await snap("intro-card", "level 1's intro card");
const goAt = Date.now();
await click(".card-wrap.intro .c-go");
const after = async (s, name, note) => {
  const wait = goAt + s * 1000 - Date.now();
  if (wait > 0) await page.waitForTimeout(wait);
  await snap(name, note);
};
await after(1, "go+1s", "1 s after Let's go");
await after(4, "go+4s", "4 s after");
await after(8, "go+8s", "8 s after");
const calm = await page.evaluate(() => !!document.querySelector(".ready-go"));
if (calm) {
  await after(15, "waiting+15s", "15 s after Let's go, nothing done: still waiting?");
  await click(".ready-go");
  const outAt = Date.now();
  for (const s of [2, 6, 12, 20, 30]) {
    const wait = outAt + s * 1000 - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
    await snap(`out+${s}s`, `${s} s after letting them out, nothing done`);
  }
} else {
  for (const s of [12, 16, 20, 24, 30, 40]) await after(s, `go+${s}s`, `${s} s after, nothing done`);
}
// The level played to its end by doing nothing (how long until the first falls).
const firstLoss = await page.evaluate(async () => {
  const v = window.__v2;
  const t = performance.now();
  while (performance.now() - t < 60000) {
    if (v.sim.stats.dead > 0) return { tick: v.sim.tick, secs: v.sim.tick / 60 };
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
});
log.push({ firstLoss });
// Shader compiles after each page's first shot (there should be none: everything is warmed up).
const pages = new Map();
for (const e of log) if (e.url && e.pipelines != null) {
  const k = e.url.split("&")[0];
  if (!pages.has(k)) pages.set(k, { first: e.pipelines, last: e.pipelines });
  else pages.get(k).last = e.pipelines;
}
const compiles = Object.fromEntries([...pages].map(([k, v]) => [k, v.last - v.first]));
log.push({ compilesAfterFirstShot: compiles });
console.log("new shaders after each page's first shot:", JSON.stringify(compiles));
console.log("first Driftling lost at", JSON.stringify(firstLoss));
writeFileSync(OUT + "timeline.json", JSON.stringify({ label, size, errors, log }, null, 2));
console.log(errors.length ? `errors:\n${errors.slice(0, 12).join("\n")}` : "no errors");
await ctx.close();
if (process.env.VIDEO === "1") {
  const webm = readdirSync(OUT).find((f) => f.endsWith(".webm") && f !== "first-minutes.webm");
  if (webm) renameSync(OUT + webm, OUT + "first-minutes.webm");
}
await browser.close();
