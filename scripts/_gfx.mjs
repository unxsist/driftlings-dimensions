import { chromium } from "playwright-core";
const OUT = process.argv[2];
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const base = { preset: "custom", renderScale: 1, upscaler: "fsr", antialias: "smaa", shadows: "high", softShadows: true, ao: true, bloom: 0.75, dof: "tilt", dofStrength: 1, godrays: 0.35, vignette: 0.55, sharpen: 0, grain: 0, exposure: 1.05, saturation: 0.18, contrast: 1, warmth: 0.06, grass: 1, haze: 1, wind: 1, fpsCap: 0, showFps: true };
const cases = { taa_lens: { antialias: "taa", dof: "lens" }, msaa_noao: { antialias: "msaa", ao: false }, low: { renderScale: 0.6, antialias: "fxaa", shadows: "low", softShadows: false, ao: false, bloom: 0.55, dof: "off", godrays: 0, sharpen: 0.3, grass: 0.3 }, off_grain: { antialias: "off", shadows: "off", ao: false, grain: 0.2, contrast: 1.3, saturation: 0.6 } };
for (const [name, c] of Object.entries(cases)) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript((g) => localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: g })), { ...base, ...c });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()") && !m.text().includes("status of")) errs.push(m.text().slice(0, 160)); });
  await page.goto("http://localhost:5173/play.html?level=2");
  try { await page.waitForFunction(() => window.__v2 && window.__v2.sim, null, { timeout: 60000 }); } catch { errs.push("timeout"); }
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${OUT}/gfx-${name}.png` });
  console.log(name, errs.length ? errs.slice(0, 3).join(" | ") : "ok");
  await ctx.close();
}
await browser.close();
