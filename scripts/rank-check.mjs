// Ranked runs end to end, against the local API (pnpm dev:api) through the dev server's proxy.
//   node scripts/rank-check.mjs [play query, e.g. "level=first-steps" or "ugc=Q1YSWH30"] [out.png]
// Plays the level's own solution once (not ranked), then the same inputs again by "hand" (as a
// player's run: ranked), and prints the results card's ranking text.
import { chromium } from "playwright-core";
const [query = "level=first-steps", out = "/tmp/rank.png"] = process.argv.slice(2);
const BASE = process.env.BASE ?? "http://localhost:5173";
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${BASE}/play.html?${query}&noauto`);
await page.waitForFunction(() => window.__v2?.sim, null, { timeout: 60000 });
await page.waitForTimeout(2500);
const rankText = async () => {
  await page.waitForSelector(".rank-slot .rank-line", { timeout: 60000 });
  await page.waitForFunction(() => !document.querySelector(".rank-slot.busy"), null, { timeout: 30000 });
  return page.evaluate(() => ({ line: document.querySelector(".rank-slot .rank-line")?.textContent, rows: [...document.querySelectorAll(".rank-list li")].map((l) => l.textContent) }));
};
// 1. The level's own solution: not ranked.
await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(8); });
const solved = await rankText();
const inputs = await page.evaluate(() => window.__v2.inputs.map((i) => ({ ...i })));
// 2. The same inputs played as a player's run: ranked.
await page.evaluate(async (inputs) => {
  await window.__v2.reattach({ intro: false });
  for (const i of inputs) window.__v2.send(i);
  window.__v2.setSpeed(8);
}, inputs);
const ranked = await rankText();
await page.waitForTimeout(800);
await page.screenshot({ path: out });
console.log(JSON.stringify({ solved, ranked, errors }, null, 1));
await browser.close();
