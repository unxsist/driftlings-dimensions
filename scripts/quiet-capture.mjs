// A tour of the UI: every screen a player meets, shot, with the text on screen printed per shot (how much it says).
//   node scripts/quiet-capture.mjs <label> [WxH]   (TOUCH=1 for a tablet) → docs/polish/quiet/<label>/<WxH>/
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";

const [label = "after", size = "1440x900"] = process.argv.slice(2);
const OUT = new URL(`../docs/polish/quiet/${label}/${size}`, import.meta.url).pathname;
const [W, H] = size.split("x").map(Number);
const BASE = "http://localhost:5173";
mkdirSync(OUT, { recursive: true });
const touch = process.env.TOUCH === "1";
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
await ctx.addInitScript(() => {
  Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
  if (!localStorage.getItem("driftlings.settings")) localStorage.setItem("driftlings.settings", JSON.stringify({ graphics: { preset: "medium" } }));
});
const page = await ctx.newPage();
if (touch) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: "coarse" }, { name: "any-pointer", value: "coarse" }, { name: "hover", value: "none" }, { name: "any-hover", value: "none" }] });
}
page.on("pageerror", (e) => console.log("pageerror", e.message));
let n = 0;
/** What each shot had on screen, in words. */
const said = [];
const snap = async (name) => {
  const f = `${OUT}/${String(++n).padStart(2, "0")}-${name}.jpg`;
  await page.screenshot({ path: f, type: "jpeg", quality: 80 });
  const texts = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05; };
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walk.nextNode())) {
      const s = node.textContent.replace(/\s+/g, " ").trim();
      if (s && node.parentElement && vis(node.parentElement) && !["SCRIPT", "STYLE"].includes(node.parentElement.tagName)) out.push(s);
    }
    return out;
  }).catch(() => []);
  console.log(`\n== ${f} (${texts.length} texts)\n  ${texts.join(" | ")}`);
  said.push({ shot: f.split("/").pop(), count: texts.length, texts });
};
const waitPlay = () => page.waitForFunction(() => window.__v2?.sim && !document.getElementById("loading"), null, { timeout: 180000 });
const click = async (sel) => { const el = await page.waitForSelector(sel, { timeout: 20000 }); if (touch) await el.tap({ force: true }); else await el.click({ force: true }); };

// The menu, a first launch.
await page.goto(`${BASE}/`);
await page.waitForFunction(() => window.__menu && !document.getElementById("loading"), null, { timeout: 120000 });
await page.waitForTimeout(2500);
await snap("menu");

// The galaxy, fresh.
await page.goto(`${BASE}/galaxy.html`);
await page.waitForFunction(() => window.__galaxy && !document.getElementById("loading"), null, { timeout: 120000 });
await page.waitForTimeout(3000);
await snap("galaxy-fresh");
const at = await page.evaluate(() => window.__galaxy.shrineAt("first-steps"));
if (at) { await page.mouse.click(at.x, at.y); await page.waitForTimeout(1500); await snap("galaxy-shrine-l1"); }

// Level 1, as someone new arriving from the galaxy.
await page.goto(`${BASE}/play.html?level=1`);
await waitPlay();
await page.waitForTimeout(2000);
await snap("l1-intro");
await click(".card-wrap.intro .c-go");
await page.waitForTimeout(1500);
await snap("l1-waiting+1");
await page.waitForTimeout(8000);
await snap("l1-waiting+9");
await page.evaluate(() => window.__v2.letOut());
await page.waitForTimeout(3000);
await snap("l1-out+3");
await page.waitForTimeout(9000);
await snap("l1-out+12");
await page.keyboard.press("Space");
await page.waitForTimeout(1200);
await snap("l1-paused");
await page.keyboard.press("Escape");
await page.waitForTimeout(600);
await page.keyboard.press("Space");
await page.waitForTimeout(25000);
await snap("l1-out+40");

// Level 1 solved: the end card.
await page.goto(`${BASE}/play.html?level=1&nointro`);
await waitPlay();
await page.waitForTimeout(1500);
await page.evaluate(() => { window.__v2.solve(); window.__v2.setSpeed(8); });
await page.waitForFunction(() => window.__v2.sim.finished, null, { timeout: 120000 }).catch(() => {});
await page.waitForTimeout(3500);
await snap("l1-end");

// Later levels: new skills on the card.
for (const lv of [4, 9, 15]) {
  await page.goto(`${BASE}/play.html?level=${lv}`);
  await waitPlay();
  await page.waitForTimeout(2000);
  await snap(`l${lv}-intro`);
  await click(".card-wrap.intro .c-go");
  await page.waitForTimeout(2000);
  await snap(`l${lv}-waiting`);
  await page.evaluate(() => window.__v2.letOut());
  await page.waitForTimeout(6000);
  await snap(`l${lv}-out+6`);
}

// The galaxy again, after some play, with a shrine card.
await page.goto(`${BASE}/galaxy.html`);
await page.waitForFunction(() => window.__galaxy && !document.getElementById("loading"), null, { timeout: 120000 });
await page.waitForTimeout(3000);
await snap("galaxy-after");
const at2 = await page.evaluate(() => window.__galaxy.shrineAt("mind-the-gap"));
if (at2) { await page.mouse.click(at2.x, at2.y); await page.waitForTimeout(1800); await snap("galaxy-shrine-l2"); }

writeFileSync(`${OUT}/texts.json`, JSON.stringify(said, null, 1));
await browser.close();
