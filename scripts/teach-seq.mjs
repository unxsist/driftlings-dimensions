// Shots of a teaching demo over time: node scripts/teach-seq.mjs <url> <outPrefix> [n] [everyMs] [js]
// SEL=<css> shoots just that element (e.g. ".card .demo-slot"); STILL=1 turns reduced motion on;
// TABLET=1 an 11-inch iPad; WAIT=<ms> before the first shot. Prints the demo player's state.
import { chromium } from "playwright-core";
const [url, prefix, n = "4", every = "1500", js = ""] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const tablet = process.env.TABLET === "1";
const page = await browser.newPage(tablet ? { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log("[error]", m.text()); });
if (process.env.STILL === "1") {
  await page.addInitScript(() => {
    const k = "driftlings.settings";
    const s = JSON.parse(localStorage.getItem(k) ?? "{}");
    s.access = { ...(s.access ?? {}), reduceMotion: true };
    localStorage.setItem(k, JSON.stringify(s));
  });
}
// SEEN=1: every skill and mechanic met already (the library opens them all).
if (process.env.SEEN === "1") {
  await page.addInitScript(() => {
    const ids = ["guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern", "prism", "kite"].map((s) => `skill:${s}`)
      .concat(["drop", "stone", "bounce", "cart", "gust", "crumble", "gate", "rune", "spirit"].map((m) => `mech:${m}`));
    localStorage.setItem("driftlings.seen", JSON.stringify(ids));
  });
}
await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(Number(process.env.WAIT ?? 11000));
if (js) console.log("js:", JSON.stringify(await page.evaluate(js)));
for (let i = 0; i < Number(n); i++) {
  const sel = process.env.SEL;
  if (sel) await page.locator(sel).first().screenshot({ path: `${prefix}${i}.png` }).catch((e) => console.log(e.message));
  else await page.screenshot({ path: `${prefix}${i}.png` });
  const info = await page.evaluate(() => {
    const p = window.__v2?.session?.debug?.teacher?.player;
    return p ? { k: p.isl?.key, tick: p.sim?.tick, out: p.sim?.stats.spawned, home: p.sim?.stats.saved, phase: p.phase } : null;
  }).catch(() => null);
  console.log(i, JSON.stringify(info));
  await page.waitForTimeout(Number(every));
}
await browser.close();
