// Click through the community hub against a running, seeded API (pnpm dev:api, pnpm
// seed:community) and the game's dev server:
//   node scripts/hub-check.mjs
// Env: BASE (game, default http://localhost:5173), API_URL (default http://localhost:8787),
// API_LOG (the API's console log, to pick up the magic link; the email step is skipped without
// it), SEED_STATE (seed-community.json, for the moderator), OUT (a folder for a screenshot of
// the linked account).
//
// Covers: browse, search, world filter, the sheet, like (and it sticks), rename, linking an email
// by magic link (#auth=<code>), the Mine tab, paging by cursor, report (mocked, so nothing is
// hidden), player text staying text, Escape to the menu, and featuring from mod.html.
import { chromium } from "playwright-core";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const BASE = (process.env.BASE || "http://localhost:5173").replace(/\/+$/, "");
const API = (process.env.API_URL || "http://localhost:8787").replace(/\/+$/, "");
const LOG = process.env.API_LOG;
const SEED = process.env.SEED_STATE || join(root, "apps/api/data/seed-community.json");
const seed = existsSync(SEED) ? JSON.parse(readFileSync(SEED, "utf8")) : null;

let n = 0;
const ok = (cond, what, extra) => {
  if (!cond) {
    console.error(`✗ ${what}${extra !== undefined ? `\n  ${JSON.stringify(extra)}` : ""}`);
    process.exitCode = 1;
  } else console.log(`✓ ${String(++n).padStart(2)} ${what}`);
};

const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const ready = () => page.waitForFunction(() => !document.getElementById("loading"), null, { timeout: 30_000 });
const cards = () => page.$$eval(".hb .card:not(.skeleton)", (cs) => cs.map((c) => ({ title: c.querySelector(".title")?.textContent, world: c.querySelector(".thumb")?.getAttribute("data-world") })));
const settle = () => page.waitForFunction(() => document.querySelector("#islands")?.getAttribute("aria-busy") === "false").then(() => page.waitForTimeout(150));

// --- Browse as a brand-new guest ---
await page.goto(`${BASE}/community.html`);
await ready();
await settle();
const first = await cards();
ok(first.length >= 8, `the New tab shows islands (${first.length})`);
ok((await page.evaluate(() => localStorage.getItem("driftlings.net.token"))) === null, "browsing makes no account");

await page.fill(".search-field", "glow");
await page.waitForTimeout(500);
await settle();
const found = await cards();
ok(found.some((c) => c.title === "Glowstone Galleries") && found.length < first.length, "search finds Glowstone (and blurbs that glow)", found);
ok(page.url().includes("q=glow"), "the search is in the address");
await page.click(".search .clear");
await page.waitForTimeout(100);
await settle();
await page.click('.world[data-world="crystal"]');
await settle();
const crystal = await cards();
ok(crystal.length >= 1 && crystal.every((c) => c.world === "crystal"), "the Crystal chip filters", crystal);
await page.click('.world[data-world="crystal"]');
await settle();

// --- The sheet: like, and it sticks ---
await page.click('.hb .card[aria-label^="Buttercup Landing"]');
await page.waitForSelector(".hb-sheet .lb-list, .hb-sheet .board-list .muted:not(:first-child)");
await page.waitForTimeout(600);
const before = await page.$eval(".hb-sheet .facts .fact b", (b) => Number(b.textContent));
await page.click(".hb-sheet .act.like");
await page.waitForTimeout(800);
ok((await page.getAttribute(".hb-sheet .act.like", "aria-pressed")) === "true", "Like presses");
ok((await page.$eval(".hb-sheet .facts .fact b", (b) => Number(b.textContent))) === before + 1, "the like count goes up");
ok(!!(await page.evaluate(() => localStorage.getItem("driftlings.net.token"))), "liking made an anonymous account");
await page.click(".hb-sheet .act.share");
await page.waitForTimeout(300);
const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
ok(/\/l\/[0-9A-Z]{8}$/.test(clip), `Share copies the link (${clip})`);
await page.keyboard.press("Escape");
await page.waitForTimeout(300);
ok(!(await page.$(".hb-sheet-wrap")), "Escape closes the sheet");
ok(page.url().includes("/community.html"), "…and stays on the hub");
await page.reload();
await ready();
await settle();
await page.click('.hb .card[aria-label^="Buttercup Landing"]');
await page.waitForTimeout(1200);
ok((await page.getAttribute(".hb-sheet .act.like", "aria-pressed")) === "true", "the like is still there after a reload");
await page.click(".hb-sheet .act.like");
await page.waitForTimeout(800);
ok((await page.getAttribute(".hb-sheet .act.like", "aria-pressed")) === "false", "…and unlikes");

// --- Report (mocked: nothing gets hidden) ---
await page.route((u) => /\/api\/levels\/[^/]+\/report$/.test(u.pathname), (r) => r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ reported: true, hidden: false }) }));
await page.click(".hb-sheet .report-link");
ok(await page.isDisabled(".hb-sheet .report .send"), "Send waits for a reason");
await page.click(".hb-sheet .report .chip >> nth=1");
await page.fill(".hb-sheet .report .note", "check");
await page.click(".hb-sheet .report .send");
await page.waitForSelector(".hb-sheet .report .thanks");
ok(true, "a report says thank you");
await page.unroute((u) => /\/api\/levels\/[^/]+\/report$/.test(u.pathname));
await page.keyboard.press("Escape");

// --- Rename and link an email ---
const name = `Check Wanderer ${Math.floor(1000 + Math.random() * 9000)}`;
await page.click(".hb-chip");
await page.fill(".hb-account .name-field", name);
await page.click(".hb-account .save");
await page.waitForTimeout(800);
ok((await page.textContent(".hb-chip .nm")) === name, `rename shows on the chip (${name})`);
if (LOG && existsSync(LOG)) {
  const addr = `check+${Date.now()}@example.com`;
  await page.waitForSelector(".hb-account .mail-field");
  await page.fill(".hb-account .mail-field", addr);
  await page.click(".hb-account .email button");
  await page.waitForSelector(".hb-account .sent");
  ok(true, "the magic link is on its way");
  await page.waitForTimeout(500);
  const lines = readFileSync(LOG, "utf8").split("\n");
  const at = lines.findLastIndex((l) => l.includes(addr));
  const link = lines.slice(at).join("\n").match(/\/api\/auth\/email\/verify\?token=([\w-]+)/);
  ok(!!link, "the API printed the link");
  if (link) {
    const res = await fetch(`${API}/api/auth/email/verify`, { method: "POST", body: `token=${link[1]}`, headers: { "content-type": "application/x-www-form-urlencoded" }, redirect: "manual" });
    const to = new URL(res.headers.get("location") ?? "");
    ok(to.hash.startsWith("#auth="), `the link leads back with a code (${to.pathname})`);
    await page.goto("about:blank");
    await page.goto(`${BASE}${to.pathname}${to.search}${to.hash}`);
    await ready();
    await page.waitForTimeout(1200);
    ok(!page.url().includes("#auth"), "the code is cleaned from the address");
    ok(/Linked|Signed in/.test((await page.textContent(".hb-toast")) ?? ""), "a toast says it's linked");
    await page.click(".hb-chip");
    await page.waitForTimeout(800);
    ok(((await page.textContent(".hb-account .linked")) ?? "").includes(addr), "the popover lists the email");
    ok((await page.textContent(".hb-chip .nm")) === name, "same player, same name");
    if (process.env.OUT) await page.screenshot({ path: join(process.env.OUT, "hub-account-linked.png") });
    await page.keyboard.press("Escape");
  }
} else console.log("  (no API_LOG: skipping the email link)");

// --- Mine ---
await page.click("#tab-mine");
await settle();
ok(((await page.textContent(".hb .state")) ?? "").includes("haven't shared"), "Mine is empty for a new player");

// --- Paging and player text staying text (mocked pages) ---
const fake = (k, title = `Island ${k}`) => ({ code: `PAGE${String(k).padStart(4, "0")}`, title, author: { id: "x", name: `<b>Maker</b> ${k}` }, world: "meadow", likes: k, plays: k, clears: 0, clearRate: null, difficulty: null, thumb: null, featured: false, publishedAt: Date.now() - 864e6 });
await page.route((u) => u.pathname === "/api/levels", (r) => {
  const cursor = new URL(r.request().url()).searchParams.get("cursor");
  const levels = cursor ? Array.from({ length: 5 }, (_, k) => fake(100 + k)) : [fake(0, '<img src=x onerror="window.__xss=1">Sly'), ...Array.from({ length: 23 }, (_, k) => fake(k + 1))];
  return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ levels, next: cursor ? null : "c1" }) });
});
await page.click("#tab-top");
await settle();
ok((await cards()).length === 24, "a first page of 24");
await page.$eval(".hb .board", (b) => b.scrollTo(0, b.scrollHeight));
await page.waitForTimeout(800);
await settle();
ok((await cards()).length === 29, "scrolling to the end fetches the next page");
ok(await page.isHidden(".hb .more"), "…and stops at the end");
ok((await page.evaluate(() => window.__xss)) === undefined && (await page.textContent(".hb .card .title")).startsWith("<img"), "a title with markup shows as text");
ok(!(await page.$(".hb .card .by b b")), "an author name with markup shows as text");
await page.unroute((u) => u.pathname === "/api/levels");

// --- Escape goes back to the menu ---
await page.keyboard.press("Escape");
await page.waitForURL((u) => u.pathname === "/" || u.pathname === "/index.html", { timeout: 5000 }).catch(() => {});
ok(new URL(page.url()).pathname === "/", "Escape leads back to the menu");

// --- Moderation: feature and unfeature ---
const hazel = seed?.players?.hazel?.token;
if (hazel) {
  const mod = await ctx.newPage();
  await mod.addInitScript((t) => localStorage.setItem("driftlings.net.token", t), hazel);
  await mod.goto(`${BASE}/mod.html?tab=feature`);
  await mod.waitForSelector(".mod-feat");
  const row = mod.locator(".mod-feat", { hasText: "Moonshroom Spires" });
  const was = await row.locator("button").getAttribute("aria-pressed");
  await row.locator("button").click();
  await mod.waitForTimeout(1000);
  ok((await mod.locator(".mod-feat", { hasText: "Moonshroom Spires" }).locator("button").getAttribute("aria-pressed")) !== was, "a moderator can feature an island");
  await mod.locator(".mod-feat", { hasText: "Moonshroom Spires" }).locator("button").click();
  await mod.waitForTimeout(1000);
  ok((await mod.locator(".mod-feat", { hasText: "Moonshroom Spires" }).locator("button").getAttribute("aria-pressed")) === was, "…and put it back");
  await mod.goto(`${BASE}/mod.html?tab=log`);
  await mod.waitForSelector(".mod-log");
  ok(((await mod.textContent(".mod-log tbody tr")) ?? "").includes("featured"), "the log shows it");
} else console.log("  (no seed state: skipping moderation)");

ok(errors.length === 0, "no page errors", errors);
await browser.close();
console.log(process.exitCode ? "\nSome checks failed." : `\nAll ${n} checks passed.`);
