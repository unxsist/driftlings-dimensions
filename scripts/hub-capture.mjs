// Screenshots of the community hub and the moderation page, in every state, for review:
//   node scripts/hub-capture.mjs [shot ...]
// Env: BASE (the game's dev server, default http://localhost:5173), OUT (folder, default
// docs/hub), SEED_STATE (seed-community.json, for the moderator's token; default
// apps/api/data/seed-community.json). With no shots named, it takes them all.
//
// `backdrop` re-renders the hub's sky (apps/game/public/ui/hub_sky.webp) from the galaxy map.
//
// Needs the API (pnpm dev:api) and a seeded hub (pnpm seed:community) for the online shots.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const BASE = (process.env.BASE || "http://localhost:5173").replace(/\/+$/, "");
const OUT = process.env.OUT || join(root, "docs/hub");
const SEED = process.env.SEED_STATE || join(root, "apps/api/data/seed-community.json");
mkdirSync(OUT, { recursive: true });

const VIEW = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  tablet: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  portrait: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const seed = existsSync(SEED) ? JSON.parse(readFileSync(SEED, "utf8")) : null;
const tokenOf = (who) => seed?.players?.[who]?.token ?? null;

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});

/** Open a page with the given view, localStorage and network tweaks; returns the page. */
async function open(path, { view = "desktop", token = null, storage = {}, route, reduced = false, wait = 1800 } = {}) {
  const ctx = await browser.newContext({ ...VIEW[view], reducedMotion: reduced ? "reduce" : "no-preference" });
  await ctx.addInitScript(([t, s]) => {
    if (sessionStorage.getItem("__seeded")) return;
    sessionStorage.setItem("__seeded", "1");
    localStorage.removeItem("driftlings.net.token");
    if (t) localStorage.setItem("driftlings.net.token", t);
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, [token, storage]);
  const page = await ctx.newPage();
  const logs = [];
  page.on("console", (m) => m.type() === "error" && logs.push(m.text()));
  page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
  if (route) await route(page);
  await page.goto(`${BASE}${path}`, { waitUntil: "load" });
  await page.waitForFunction(() => !document.getElementById("loading"), null, { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(wait);
  page.logs = logs;
  return page;
}

async function snap(page, name) {
  const file = join(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  const errs = page.logs.filter((l) => !/Failed to load resource/.test(l));
  console.log(`✓ ${name}${errs.length ? `  (console: ${errs.slice(0, 3).join(" | ")})` : ""}`);
  await page.context().close();
}

const firstCard = (page) => page.click(".hb .card:not(.skeleton)").then(() => page.waitForTimeout(1200));

const SHOTS = {
  async backdrop() {
    const page = await open("/galaxy.html?unlockAll", { view: "desktop", wait: 9000 });
    await page.setViewportSize({ width: 1920, height: 1200 });
    await page.waitForTimeout(2500);
    await page.evaluate(() => {
      for (const el of document.body.children) if (el.tagName !== "CANVAS") el.style.visibility = "hidden";
      // The far-off dark castle is a story for the galaxy map, not a backdrop.
      const mystery = window.__galaxy?.scene?.children.find((c) => c.position.z === -165);
      if (mystery) mystery.visible = false;
    });
    await page.waitForTimeout(600);
    const png = join(OUT, "hub_sky.png");
    await page.screenshot({ path: png });
    await page.context().close();
    execFileSync("magick", [png, "-quality", "72", join(root, "apps/game/public/ui/hub_sky.webp")]);
    console.log("✓ backdrop → apps/game/public/ui/hub_sky.webp");
  },
  async desktop() {
    await snap(await open("/community.html", { token: tokenOf("clover") }), "hub-desktop");
  },
  async top() {
    await snap(await open("/community.html?tab=top&world=cloud", { token: tokenOf("clover") }), "hub-top-cloud");
  },
  async tablet() {
    await snap(await open("/community.html", { view: "tablet", token: tokenOf("clover") }), "hub-tablet");
  },
  async portrait() {
    await snap(await open("/community.html", { view: "portrait", token: tokenOf("clover") }), "hub-portrait");
  },
  async phone() {
    await snap(await open("/community.html", { view: "phone", token: tokenOf("clover") }), "hub-phone");
  },
  async loading() {
    // The first page waits behind the loading screen; the felt shimmer shows when switching tabs.
    const page = await open("/community.html");
    await page.route((u) => u.pathname === "/api/levels", async (r) => {
      await new Promise((ok) => setTimeout(ok, 5000));
      await r.continue().catch(() => {});
    });
    await page.click("#tab-top");
    await page.waitForTimeout(700);
    await snap(page, "hub-loading");
  },
  async sheet() {
    const page = await open("/community.html?tab=top", { token: tokenOf("wren") });
    await firstCard(page);
    await snap(page, "hub-sheet");
  },
  async sheetTablet() {
    const page = await open("/community.html?tab=top", { view: "portrait", token: tokenOf("wren") });
    await firstCard(page);
    await snap(page, "hub-sheet-portrait");
  },
  async report() {
    const page = await open("/community.html?tab=new", { token: tokenOf("sorrel") });
    await firstCard(page);
    await page.click(".hb-sheet .report-link");
    await page.click(".hb-sheet .report .chip >> nth=1");
    await page.fill(".hb-sheet .report .note", "The second bridge never seems to open.");
    await page.waitForTimeout(300);
    await snap(page, "hub-report");
  },
  async account() {
    const page = await open("/community.html", { token: tokenOf("pip") });
    await page.click(".hb-chip");
    await page.waitForTimeout(900);
    await snap(page, "hub-account");
  },
  async guest() {
    const page = await open("/community.html");
    await page.click(".hb-chip");
    await page.waitForTimeout(900);
    await snap(page, "hub-account-guest");
  },
  async empty() {
    await snap(await open("/community.html?q=zebra%20xylophone", { token: tokenOf("clover") }), "hub-empty");
  },
  async offline() {
    await snap(await open("/community.html", { storage: { "driftlings.net.api": "http://127.0.0.1:9" }, wait: 2500 }), "hub-offline");
  },
  async offlineTablet() {
    await snap(await open("/community.html", { view: "portrait", storage: { "driftlings.net.api": "http://127.0.0.1:9" }, wait: 2500 }), "hub-offline-portrait");
  },
  async outdated() {
    const page = await open("/community.html", {
      route: (p) => p.route("**/api/health", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, simVersion: "999", rules: "pathsim", time: Date.now() }) })),
    });
    await snap(page, "hub-outdated");
  },
  async still() {
    await snap(await open("/community.html", { reduced: true, token: tokenOf("clover") }), "hub-reduced-motion");
  },
  async mod() {
    await snap(await open("/mod.html", { token: tokenOf("hazel"), wait: 2000 }), "mod-desktop");
  },
  async modTablet() {
    await snap(await open("/mod.html", { view: "tablet", token: tokenOf("hazel"), wait: 2000 }), "mod-tablet");
  },
  async modDenied() {
    await snap(await open("/mod.html", { token: tokenOf("clover"), wait: 2000 }), "mod-denied");
  },
};

const want = process.argv.slice(2);
for (const name of want.length ? want : Object.keys(SHOTS).filter((n) => n !== "backdrop")) {
  if (!SHOTS[name]) {
    console.error(`no shot called ${name}: ${Object.keys(SHOTS).join(", ")}`);
    continue;
  }
  try {
    await SHOTS[name]();
  } catch (e) {
    console.error(`✗ ${name}: ${e.message.split("\n")[0]}`);
  }
}
await browser.close();
console.log(`→ ${OUT}`);
