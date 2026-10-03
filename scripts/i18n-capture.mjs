// Every screen in every language, at desktop and tablet sizes, to check that the words fit:
//   node scripts/i18n-capture.mjs [--langs=en,nl,fr,de] [--sizes=desktop,small,tablet,portrait] [--parts=menu,galaxy,…] [--port=5173]
// parts: menu, galaxy, intro (loading, intro, pause, How it works), play (HUD, aim, results,
// settings tabs), hub (with a stand-in community server: page.route), create (every tool, My
// islands, the share card), light (the Light tool, in the Crystal Caverns).
// Writes docs/i18n/shots/<lang>/<size>/<part>.jpg and a contact sheet per language and size
// (docs/i18n/contact-<lang>-<size>.jpg). One browser, one page at a time.
import { chromium } from "playwright-core";
import { mkdirSync, existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const flag = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split("=")[1];
const LANGS = flag("langs", "en,nl,fr,de").split(",");
const SIZES = flag("sizes", "desktop,small,tablet,portrait").split(",");
const PARTS = flag("parts", "menu,galaxy,intro,play,hub,create,light").split(",");
const BASE = `http://localhost:${flag("port", "5173")}`;
const OUT = "docs/i18n/shots";

const VIEW = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  small: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
  tablet: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  portrait: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});

// ─── A stand-in community server ────────────────────────────────────────────
const player = { id: "p1", name: "Mossy Wanderer", role: "player", createdAt: 1, linked: false, banned: false };
const day = 86_400_000;
const card = (code, title, author, world, o = {}) => ({
  code, title, author: { id: `a-${code}`, name: author }, world, likes: 0, plays: 0, clears: 0, clearRate: null, difficulty: null, thumb: null, featured: false, publishedAt: Date.now() - 2 * day, ...o,
});
const CARDS = [
  card("7VR946CF", "Lantern Hollow", "Clover Moth", "mushroom", { likes: 42, plays: 318, clears: 140, difficulty: "tricky", featured: true }),
  card("K3M9QXAB", "Tij en Tuin", "Zandkasteel", "cove", { likes: 7, plays: 51, clears: 40, difficulty: "gentle", publishedAt: Date.now() - day / 2 }),
  card("PZ8L2W4D", "La Tour des Vents", "Brise Légère", "cloud", { likes: 1234, plays: 9876, clears: 1200, difficulty: "tough" }),
  card("Q2H7RT9M", "Kristallgrotte", "Funkelfee", "crystal", { likes: 3, plays: 9, clears: 2 }),
  card("B6N4XC8E", "Sunny Steps", "Honey Fern", "meadow", { likes: 88, plays: 610, clears: 500, difficulty: "gentle" }),
  card("W9T3KD7J", "The Long Way Round", "Dewy Thistle", "meadow", { likes: 19, plays: 120, clears: 33, difficulty: "tricky" }),
];
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
/** `empty`: the server has no islands to list (the board's quiet-corner card). */
async function standInServer(page, state = { empty: false }) {
  await page.route("**/api/**", (route) => {
    const u = new URL(route.request().url());
    const p = u.pathname, m = route.request().method();
    if (p === "/api/health") return json(route, { ok: true, simVersion: "4", rules: "pathsim", time: Date.now() });
    if (p === "/api/auth/anon") return json(route, { token: "tok", player });
    if (p === "/api/me") return json(route, { player, identities: [] });
    if (p === "/api/auth/providers") return json(route, { email: true, google: true, discord: true });
    if (p === "/api/levels" && m === "GET") return json(route, { levels: state.empty ? [] : CARDS, next: null });
    const lv = p.match(/^\/api\/levels\/([A-Z0-9]+)$/);
    if (lv) {
      const c = CARDS.find((x) => x.code === lv[1]) ?? CARDS[0];
      return json(route, { level: { ...c, about: "", status: "live", reviewed: true }, spec: {}, compiled: {}, fingerprint: "x", simVersion: "4", authorScore: 9000, myLike: false, myBest: null });
    }
    if (p.startsWith("/api/leaderboard/")) {
      const names = ["Mossy Wanderer", "Clover Moth", "Glimmer Wren", "Breezy Fox", "Coral Pebble", "Dusky Owl", "Fern Hopper", "Amber Bee"];
      const top = names.map((name, i) => ({ rank: i + 1, playerId: i === 0 ? "p1" : `x${i}`, name, score: 12450 - i * 830, ticks: 3000 + i * 200, saved: 10 - (i >> 1) }));
      return json(route, { levelKey: "u:7VR946CF", total: 128, top, me: top[0], around: [] });
    }
    return json(route, { error: "not_found", message: "Not here." }, 404);
  });
}

async function newPage(size, lang, { touchAware = true } = {}) {
  const ctx = await browser.newContext(VIEW[size]);
  // Fixed, high settings (no first-launch auto quality), tips on; the language from the address.
  await ctx.addInitScript(() => {
    if (!localStorage.getItem("driftlings.settings")) localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "high" }, gameplay: { hints: true } }));
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`  [pageerror ${lang}/${size}] ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/rtt\(\)|Failed to load resource|ERR_|status of 404/.test(m.text())) console.log(`  [console ${lang}/${size}] ${m.text().slice(0, 200)}`); });
  void touchAware;
  return { ctx, page };
}
const url = (path, lang) => `${BASE}${path}${path.includes("?") ? "&" : "?"}lang=${lang}`;
const shot = async (page, lang, size, name) => {
  mkdirSync(`${OUT}/${lang}/${size}`, { recursive: true });
  await page.screenshot({ path: `${OUT}/${lang}/${size}/${name}.jpg`, type: "jpeg", quality: 82 });
  // Words that overflow their box (cut off, or poking out), for the report.
  const over = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll("button, .lb, .nm, .tag, .sp-pill, .sp-tag, h1, h2, h3, .title, .name, .world, .plq, .tab, .sub, .lbl, small, label")) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === "hidden") continue;
      const cs = getComputedStyle(el);
      const clips = cs.overflow !== "visible" || cs.textOverflow === "ellipsis";
      if ((el.scrollWidth > el.clientWidth + 2 && clips) || (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth)) {
        out.push(`${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 3).join(".")} "${el.textContent.trim().slice(0, 40)}" ${el.scrollWidth}>${el.clientWidth}`);
      }
    }
    return out.slice(0, 12);
  }).catch(() => []);
  console.log(`  shot ${lang}/${size}/${name}${over.length ? `  ⚠ ${over.join(" | ")}` : ""}`);
};
const settle = (page, ms) => page.waitForTimeout(ms);
const ready = (page, global) => page.waitForFunction((g) => window[g] && !document.getElementById("loading"), global, { timeout: 120000 });

for (const lang of LANGS) for (const size of SIZES) {
  console.log(`── ${lang} · ${size}`);
  if (PARTS.includes("menu")) {
    const { ctx, page } = await newPage(size, lang);
    await page.goto(url("/", lang));
    await ready(page, "__menu");
    await settle(page, 4500);
    await shot(page, lang, size, "menu");
    await page.evaluate(() => document.querySelector('.tag[data-id="credits"]')?.click());
    await settle(page, 800);
    await shot(page, lang, size, "credits");
    await ctx.close();
  }
  if (PARTS.includes("galaxy")) {
    const { ctx, page } = await newPage(size, lang);
    await page.goto(url("/galaxy.html?unlockAll", lang));
    await ready(page, "__galaxy");
    await settle(page, 6000);
    await shot(page, lang, size, "galaxy");
    const at = await page.evaluate(() => window.__galaxy.shrineAt("crumbling-crossing"));
    if (at) {
      await page.mouse.move(at.x ?? at[0], at.y ?? at[1]);
      await settle(page, 900);
      await shot(page, lang, size, "galaxy-card");
    }
    await ctx.close();
  }
  if (PARTS.includes("intro")) {
    const { ctx, page } = await newPage(size, lang);
    await page.goto(url("/play.html?level=crumbling-crossing&intro", lang));
    await settle(page, 900);
    await shot(page, lang, size, "loading");
    await ready(page, "__v2");
    await settle(page, 3000);
    await shot(page, lang, size, "intro");
    await page.evaluate(() => document.querySelector(".c-go")?.click());
    await settle(page, 2500);
    await page.keyboard.press("Escape");
    await settle(page, 1200);
    await shot(page, lang, size, "pause");
    await page.evaluate(() => document.querySelector(".c-how-p")?.click());
    await settle(page, 2500);
    await shot(page, lang, size, "how-it-works");
    await ctx.close();
  }
  if (PARTS.includes("play")) {
    const { ctx, page } = await newPage(size, lang);
    await page.goto(url("/play.html?level=lantern-terraces", lang));
    await ready(page, "__v2");
    await settle(page, 2500);
    await page.evaluate(() => window.__v2.setSpeed(2));
    await settle(page, 3500);
    await page.evaluate(() => { window.__v2.setSpeed(1); window.__v2.select("climber"); });
    await settle(page, 600);
    await shot(page, lang, size, "hud");
    // A skill over a Driftling: what it will do, on the plaque over the shelf.
    await page.evaluate(() => { const v = window.__v2; v.setSpeed(0.15); v.cam.follow = () => { const p = v.driftlings.positionOf(1); return p ? p.clone() : null; }; v.rig.zoom = v.rig.zoomGoal = 0.6; });
    await settle(page, 3000);
    await page.evaluate(() => {
      const v = window.__v2;
      for (let i = 0; i < 40; i++) {
        const p = v.driftlings.positionOf?.(i);
        if (!p) continue;
        const q = p.clone().setY(p.y + 0.3).project(v.rig.camera);
        const x = (q.x * 0.5 + 0.5) * innerWidth, y = (-q.y * 0.5 + 0.5) * innerHeight;
        if (x > 80 && x < innerWidth - 80 && y > 120 && y < innerHeight - 200) {
          v.mouseAt(x, y);
          window.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, pointerType: "mouse" }));
          return;
        }
      }
    });
    await settle(page, 800);
    await shot(page, lang, size, "aim");
    await page.evaluate(() => { window.__v2.cam.follow = null; window.__v2.solve(); window.__v2.setSpeed(8); });
    await page.waitForFunction(() => document.querySelector(".lh .card-wrap .r-retry"), null, { timeout: 240000 });
    await settle(page, 3200);
    await shot(page, lang, size, "results");
    await page.evaluate(() => document.querySelector(".lh .card-wrap")?.remove());
    await page.evaluate(() => window.__v2.showSettings());
    await settle(page, 900);
    for (const tab of ["graphics", "audio", "controls", "gameplay", "access", "account"]) {
      await page.evaluate((t) => document.querySelector(`[data-tab="${t}"]`)?.click(), tab);
      await settle(page, tab === "account" ? 1500 : 500);
      await shot(page, lang, size, `settings-${tab}`);
    }
    await ctx.close();
  }
  if (PARTS.includes("hub")) {
    const { ctx, page } = await newPage(size, lang);
    const server = { empty: false };
    await standInServer(page, server);
    await page.goto(url("/community.html", lang));
    await page.waitForFunction(() => !document.getElementById("loading"), null, { timeout: 60000 });
    await settle(page, 2000);
    await shot(page, lang, size, "hub");
    await page.evaluate(() => document.querySelector('.card[data-code="7VR946CF"]')?.click());
    await settle(page, 1500);
    await shot(page, lang, size, "hub-sheet");
    await page.evaluate(() => document.querySelector(".report-link")?.click());
    await settle(page, 600);
    await shot(page, lang, size, "hub-report");
    await page.keyboard.press("Escape");
    await settle(page, 500);
    await page.evaluate(() => document.querySelector(".hb-chip")?.click());
    await settle(page, 1200);
    await shot(page, lang, size, "hub-account");
    await page.keyboard.press("Escape");
    server.empty = true;
    await page.evaluate(() => document.querySelector('[data-tab="hot"]')?.click());
    await settle(page, 1200);
    await shot(page, lang, size, "hub-empty");
    await ctx.close();
    // No server at all: the community is out of reach.
    const off = await newPage(size, lang);
    await off.page.route("**/api/**", (r) => r.abort());
    await off.page.goto(url("/community.html", lang));
    await off.page.waitForFunction(() => !document.getElementById("loading"), null, { timeout: 60000 });
    await settle(off.page, 1500);
    await shot(off.page, lang, size, "hub-offline");
    await off.ctx.close();
  }
  if (PARTS.includes("create")) {
    const { ctx, page } = await newPage(size, lang);
    await page.goto(url("/create.html?world=meadow", lang));
    await page.waitForFunction(() => window.__create, null, { timeout: 120000 });
    await page.waitForFunction(() => !document.getElementById("loading"), null, { timeout: 120000 }).catch(() => {});
    await settle(page, 3500);
    for (const tool of ["paths", "shape", "links", "ways", "land", "dress", "sky", "rules", "checklist"]) {
      await page.evaluate((t) => window.__create.tool(t), tool);
      // Upright: the panel is a drawer; open it.
      await page.evaluate(() => { const ui = window.__create.ui; if (ui.upright) ui.drawer(true); });
      await settle(page, 900);
      await shot(page, lang, size, `create-${tool}`);
    }
    // A path picked: the inspector.
    await page.evaluate(() => { const c = window.__create; c.tool("paths"); c.ed.doc.select({ kind: "edge", index: 0 }); if (c.ui.upright) c.ui.drawer(true); });
    await settle(page, 700);
    await shot(page, lang, size, "create-path-picked");
    await page.evaluate(() => window.__create.ui.openIslands());
    await settle(page, 1500);
    await shot(page, lang, size, "create-islands");
    await page.keyboard.press("Escape");
    await page.evaluate(() => void window.__create.ui.share());
    await settle(page, 900);
    await shot(page, lang, size, "create-share");
    await ctx.close();
  }
  if (PARTS.includes("light")) {
    const { ctx, page } = await newPage(size, lang);
    await page.goto(url("/create.html?world=crystal", lang));
    await page.waitForFunction(() => window.__create, null, { timeout: 120000 });
    await settle(page, 3500);
    await page.evaluate(() => { const c = window.__create; c.tool("light"); if (c.ui.upright) c.ui.drawer(true); });
    await settle(page, 900);
    await shot(page, lang, size, "create-light");
    await page.evaluate(() => { const c = window.__create; c.tool("links"); if (c.ui.upright) c.ui.drawer(true); });
    await settle(page, 700);
    await shot(page, lang, size, "create-links-crystal");
    await ctx.close();
  }
}
await browser.close();

// A contact sheet per language and size.
const FONT = "/System/Library/Fonts/Supplemental/Arial.ttf";
for (const lang of LANGS) for (const size of SIZES) {
  const dir = `${OUT}/${lang}/${size}`;
  if (!existsSync(dir)) continue;
  const all = readdirSync(dir).filter((f) => f.endsWith(".jpg")).sort().map((f) => `${dir}/${f}`);
  if (!all.length) continue;
  const portrait = size === "portrait";
  execFileSync("montage", ["-font", FONT, "-pointsize", "15", "-label", "%t", ...all, "-tile", portrait ? "8x" : "6x", "-geometry", portrait ? "300x432+5+5" : "480x300+5+5", "-background", "#2a2030", "-fill", "#fff", "-quality", "74", `docs/i18n/contact-${lang}-${size}.jpg`]);
  console.log("contact", `docs/i18n/contact-${lang}-${size}.jpg`);
}
