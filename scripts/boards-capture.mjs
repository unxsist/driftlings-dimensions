// Review captures for the leaderboards (hub tab, intro card, galaxy shrine card), the privacy
// setting and the owner's insights page, at the tablet-and-up sizes, in English and Dutch.
//   node scripts/boards-capture.mjs <batch> [<batch>…]
// Batches: hub, hubnl, offline, intro, galaxy, settings, insights, denied. Writes docs/boards/<name>.jpg.
// Needs the dev server (BASE, default http://localhost:5173) proxying to a seeded API
// (pnpm seed:community, pnpm seed:insights); tokens come from apps/api/data/seed-community.json.
// One browser at a time; don't edit source files while it runs.
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, readFileSync } from "node:fs";

const BASE = (process.env.BASE || "http://localhost:5173").replace(/\/+$/, "");
const OUT = "docs/boards";
mkdirSync(OUT, { recursive: true });
const seedFile = process.env.SEED_STATE || "apps/api/data/seed-community.json";
const seed = existsSync(seedFile) ? JSON.parse(readFileSync(seedFile, "utf8")).players : {};
const token = (who) => seed[who]?.token ?? null;
const SIZES = [[1440, 900], [1280, 720], [1180, 820]];

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});

/** A page at a size with this device's storage set up first (a token, an API override, settings). */
async function open(path, o = {}) {
  const [w, h] = o.size ?? SIZES[0];
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`[pageerror] ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource|ERR_CONNECTION_REFUSED|net::/.test(m.text()) && errors.push(`[console] ${m.text()}`));
  await page.addInitScript((s) => {
    try {
      if (s.token) localStorage.setItem("driftlings.net.token", s.token);
      if (s.api) localStorage.setItem("driftlings.net.api", s.api);
      // Settings saved already (so the first-launch quality probe stays out of the way).
      if (!localStorage.getItem("driftlings.settings")) localStorage.setItem("driftlings.settings", JSON.stringify({ gameplay: { language: s.lang } }));
      // A little local progress, so the boards show the player's stars.
      localStorage.setItem("driftlings.progress", JSON.stringify({ levels: { "first-steps": { stars: 3, score: 9000, saved: 10 }, "mind-the-gap": { stars: 2, score: 8000, saved: 9 }, "up-and-over": { stars: 1, score: 6000, saved: 8 } } }));
    } catch {}
  }, { token: o.token ?? null, api: o.api ?? null, lang: o.lang ?? "en" });
  await page.goto(`${BASE}${path}`, { waitUntil: "load" });
  return { page, errors };
}

async function shot(page, name, errors, full = false) {
  await page.screenshot({ path: `${OUT}/${name}.jpg`, fullPage: full, quality: 86 });
  console.log(`${name}.jpg${errors.length ? `  ${errors.slice(0, 4).join(" | ")}` : ""}`);
  await page.close();
}

const waitGone = (page, ms = 60_000) => page.waitForFunction(() => !document.getElementById("loading") || document.getElementById("loading").classList.contains("gone"), null, { timeout: ms }).catch(() => {});

const batches = {
  async hub(lang = "en") {
    for (const [i, size] of SIZES.entries()) {
      const { page, errors } = await open(`/community.html?tab=boards&lang=${lang}`, { size, token: token("clover"), lang });
      await waitGone(page);
      await page.waitForSelector(".bd-board .lf-board, .bd-board .bd-empty", { timeout: 15_000 }).catch(() => {});
      await page.waitForTimeout(600);
      await shot(page, `hub-overall-${lang}-${size[0]}x${size[1]}`, errors);
      if (i > 0) continue;
      for (const board of ["world:crystal", "c:mind-the-gap"]) {
        const p2 = await open(`/community.html?tab=boards&board=${encodeURIComponent(board)}&lang=${lang}`, { size, token: token("clover"), lang });
        await waitGone(p2.page);
        await p2.page.waitForSelector(".bd-board .lf-board, .bd-board .bd-empty", { timeout: 15_000 }).catch(() => {});
        await p2.page.waitForTimeout(600);
        await shot(p2.page, `hub-${board.replace(":", "-")}-${lang}-${size[0]}x${size[1]}`, p2.errors);
      }
    }
  },
  async hubnl() {
    await batches.hub("nl");
  },
  async offline() {
    for (const lang of ["en", "nl"]) {
      const { page, errors } = await open(`/community.html?tab=boards&lang=${lang}`, { size: SIZES[2], api: "http://127.0.0.1:9", lang });
      await waitGone(page, 30_000);
      await page.waitForTimeout(800);
      await shot(page, `hub-offline-${lang}-1180x820`, errors);
    }
  },
  async intro() {
    for (const [lang, size] of [["en", SIZES[0]], ["nl", SIZES[2]], ["en", SIZES[1]]]) {
      const { page, errors } = await open(`/play.html?level=mind-the-gap&intro&lang=${lang}`, { size, token: token("pip"), lang });
      await waitGone(page, 90_000);
      await page.waitForSelector(".intro-board .lf-board, .intro-board .ib-line", { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(2500);
      await shot(page, `intro-${lang}-${size[0]}x${size[1]}`, errors);
    }
  },
  async galaxy() {
    for (const [lang, size, level] of [["en", SIZES[0], "mind-the-gap"], ["nl", SIZES[2], "first-steps"]]) {
      const { page, errors } = await open(`/galaxy.html?unlockAll&lang=${lang}`, { size, token: token("wren"), lang });
      await waitGone(page, 90_000);
      await page.waitForTimeout(3000);
      await page.evaluate(() => window.__galaxy.flyTo("meadow"));
      await page.waitForTimeout(6000);
      // Rest the pointer on the shrine (a little search round where it should be: the isles bob).
      for (const [dx, dy] of [[0, 0], [0, -12], [0, 12], [-12, 0], [12, 0], [0, -24], [0, 24]]) {
        const p = await page.evaluate((l) => window.__galaxy.shrineAt(l), level);
        if (!p) break;
        await page.mouse.move(p.x + dx, p.y + dy);
        await page.waitForTimeout(400);
        if (await page.evaluate(() => !document.querySelector(".gx .card")?.hidden)) break;
      }
      await page.waitForTimeout(1800);
      await shot(page, `galaxy-${lang}-${size[0]}x${size[1]}`, errors);
    }
  },
  async settings() {
    for (const [lang, size] of [["en", SIZES[0]], ["nl", SIZES[2]]]) {
      const { page, errors } = await open(`/community.html?lang=${lang}`, { size, token: token("sorrel"), lang });
      await waitGone(page);
      await page.waitForTimeout(500);
      await page.evaluate(async () => {
        const { openSettings } = await import("/src/v2/ui/settingsPanel.ts");
        openSettings();
      });
      await page.waitForTimeout(500);
      await page.click('[data-tab="account"]').catch(() => {});
      await page.waitForTimeout(1200);
      await shot(page, `settings-privacy-${lang}-${size[0]}x${size[1]}`, errors);
    }
  },
  async insights() {
    for (const size of SIZES) {
      const { page, errors } = await open("/insights.html?range=30d", { size, token: token("hazel") });
      await page.waitForSelector(".in-sec", { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(1200);
      await shot(page, `insights-30d-${size[0]}x${size[1]}`, errors);
    }
    for (const r of ["24h", "90d"]) {
      const { page, errors } = await open(`/insights.html?range=${r}`, { size: SIZES[0], token: token("hazel") });
      await page.waitForSelector(".in-sec", { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(1200);
      await shot(page, `insights-${r}-full`, errors, true);
    }
  },
  async denied() {
    const { page, errors } = await open("/insights.html", { size: SIZES[2], token: token("bramble") });
    await page.waitForTimeout(2500);
    await shot(page, "insights-denied-1180x820", errors);
  },
};

for (const b of process.argv.slice(2)) {
  if (!batches[b]) {
    console.error(`no batch "${b}" (${Object.keys(batches).join(", ")})`);
    continue;
  }
  await batches[b]();
}
await browser.close();
