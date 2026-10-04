// The trailer's capture kit: a headless Chrome with WebGPU at 1920×1080, the game's settings on the
// ultra preset, the virtual clock (clock.js), and frame-by-frame recording into ffmpeg.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, "../..");
export const BASE = process.env.TRAILER_BASE ?? "http://localhost:5202";
export const W = 1920, H = 1080, FPS = 60;
/** Supersampling: the page draws at this many device pixels per CSS pixel; ffmpeg scales back to 1080p. */
export const DPR = Number(process.env.TRAILER_DPR ?? 1);

/** The game's settings for the trailer: the ultra preset, no stats, sound off (the music is rendered apart). */
export const SETTINGS = {
  graphics: {
    preset: "ultra", renderScale: 1, upscaler: "fsr", antialias: "taa", shadows: "ultra", softShadows: true, ao: true, bloom: 0.8,
    dof: "tilt", dofStrength: 1, godrays: 0.45, vignette: 0.55, sharpen: 0.1, grass: 1.4,
    exposure: 1.05, saturation: 0.18, contrast: 1, warmth: 0.06, haze: 1, wind: 1, grain: 0, fpsCap: 0, stats: "off",
  },
  audio: { master: 0, music: 0, sfx: 0, voices: 0, ambience: 0, muteInBackground: false, spatial: false, menuSounds: false },
  gameplay: { aimSlowmo: false, showDefaults: false, hints: false, autoPause: false, fastStart: false, startLevels: "now", pathHints: "off", language: "en" },
  access: { uiScale: 1, reduceMotion: false, screenShake: false, highContrast: false, colorSafe: false },
  privacy: { shareStats: false },
};

const CLOCK = readFileSync(join(here, "clock.js"), "utf8");

export async function launch() {
  return chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"],
  });
}

/**
 * A page on `path` (e.g. "/play.html?level=2&cinema"), with the clock and the settings in place
 * before the game's scripts run. `saves` adds other localStorage keys (progress, seen cards…).
 */
export async function open(browser, path, o = {}) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  const settings = Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, { ...v, ...(o.settings?.[k] ?? {}) }]));
  await ctx.addInitScript(({ settings, saves }) => {
    try {
      localStorage.setItem("driftlings.settings", JSON.stringify(settings));
      for (const [k, v] of Object.entries(saves ?? {})) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
    } catch { /* no storage */ }
  }, { settings, saves: o.saves ?? {} });
  await ctx.addInitScript(CLOCK);
  const page = await ctx.newPage();
  const logs = [];
  page.on("console", (m) => {
    const t = m.text();
    if ((m.type() === "error" || m.type() === "warning" || t.startsWith("[cinema]") || t.startsWith("[clock]")) && !t.includes("rtt()") && !t.includes("[vite]") && !t.includes("status of")) logs.push(`[${m.type()}] ${t.slice(0, 300)}`);
  });
  page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}\n${e.stack?.split("\n").slice(0, 4).join("\n")}`));
  // (A shot may answer the page's network calls itself: the hub's server, hubmock.mjs.)
  if (o.route) await o.route(page);
  const url = BASE + path + (path.includes("?") ? "&" : "?") + "noauto";
  await page.goto(url, { waitUntil: "load" });
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp, logs };
}

/** Wait for the page's game to be up (a predicate in the page), then let it draw a few real frames. */
export async function ready(page, predicate, settleMs = 2500) {
  await page.waitForFunction(predicate, null, { timeout: 180000, polling: 250 });
  // The loading screen goes once the first frame is drawn; let the shaders settle.
  await page.waitForFunction(() => !document.getElementById("loading") || document.getElementById("loading").classList.contains("gone"), null, { timeout: 180000, polling: 250 }).catch(() => {});
  await page.waitForTimeout(settleMs);
}

/** Stop real time: from here, frames come only from step(). CSS animations hold still too (the clock moves them). */
export async function freeze(page, cdp) {
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 });
  return page.evaluate(() => window.__clock.freeze());
}

/** Advance the game n frames without recording (pre-roll). `ms` per frame (bigger steps fast-forward). */
export async function advance(page, n, ms = 1000 / 60) {
  return page.evaluate(async ([n, ms]) => {
    for (let i = 0; i < n; i++) await window.__clock.step(ms);
    return window.__clock.now;
  }, [n, ms]);
}

/** An ffmpeg that takes JPEG frames on stdin and writes a high-quality 1080p60 intermediate. */
export function encoder(out) {
  mkdirSync(dirname(out), { recursive: true });
  const scale = DPR !== 1 ? ["-vf", `scale=${W}:${H}:flags=lanczos`] : [];
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", ...scale, "-c:v", "libx264", "-preset", "medium", "-crf", "8", "-pix_fmt", "yuv420p", "-r", String(FPS), out], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((res, rej) => ff.on("close", (c) => (c === 0 ? res() : rej(new Error("ffmpeg exited " + c)))));
  return {
    async write(buf) {
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    },
    async close() {
      ff.stdin.end();
      await done;
    },
  };
}

/** One frame's picture, straight from the compositor (the canvas and any HTML over it). */
export async function grab(cdp, quality = 94) {
  const r = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality, captureBeyondViewport: false, optimizeForSpeed: false });
  return Buffer.from(r.data, "base64");
}

/**
 * Record `frames` frames: before each, `before(i)` runs in Node (await page.evaluate(...) to
 * script the shot); then the clock steps 1/60 s and the frame is grabbed.
 */
export async function record(page, cdp, out, frames, before) {
  const enc = encoder(out);
  const t0 = Date.now();
  for (let i = 0; i < frames; i++) {
    if (before) await before(i);
    await page.evaluate(() => window.__clock.step());
    await enc.write(await grab(cdp));
    if (i % 60 === 59) process.stdout.write(`  ${out.split("/").pop()} ${i + 1}/${frames} (${((Date.now() - t0) / (i + 1)).toFixed(0)} ms/frame)\n`);
  }
  await enc.close();
  return (Date.now() - t0) / 1000;
}

/** A still (PNG) of the current frame. */
export async function still(cdp, path) {
  const r = await cdp.send("Page.captureScreenshot", { format: "png" });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(path, Buffer.from(r.data, "base64"));
}
