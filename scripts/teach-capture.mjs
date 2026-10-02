// Gate E teaching captures: the intro card's live demos, the carousel, "How it works", the
// reduced-motion stills, desktop and tablet, and every demo island in one sheet.
//   node scripts/teach-capture.mjs [base=http://localhost:5173] [only]
// Writes docs/gateE/teaching/*.png (and demos/<key>.png for the sheet). Needs the dev server.
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const base = process.argv[2] ?? "http://localhost:5173";
const only = process.argv[3] ?? "";
const out = "docs/gateE/teaching";
mkdirSync(`${out}/demos`, { recursive: true });

const SKILLS = ["guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern", "prism", "kite"];
const MECHS = ["drop", "stone", "bounce", "cart", "gust", "crumble", "gate", "rune", "spirit"];
const ALL = [...SKILLS.map((s) => `skill:${s}`), ...MECHS.map((m) => `mech:${m}`)];
const DEMOS = ["guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern", "prism", "kite",
  "drop", "stone-lift", "bounce", "cart", "gust", "crumble", "gate", "door", "rune", "spirit", "updraft"];
/** Which lesson shows each demo (the library opens at it), and its place among the lesson's demos. */
const LESSON = { door: ["prism", 1], updraft: ["kite", 1], spirit: ["lantern", 1], "stone-lift": ["stone-lift", 0] };

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});

/** A page with these lessons already met (and reduced motion, if asked). */
async function open(path, { seen = [], still = false, tablet = false, wait = 11000 } = {}) {
  const page = await browser.newPage(tablet ? { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("rtt()")) console.log("  [error]", m.text()); });
  await page.addInitScript(([seen, still]) => {
    localStorage.setItem("driftlings.seen", JSON.stringify(seen));
    const k = "driftlings.settings";
    const s = JSON.parse(localStorage.getItem(k) ?? "{}");
    s.access = { ...(s.access ?? {}), reduceMotion: still };
    localStorage.setItem(k, JSON.stringify(s));
  }, [seen, still]);
  await page.goto(base + path, { waitUntil: "load" });
  await page.waitForTimeout(wait);
  return page;
}
const shot = async (page, name, sel) => {
  if (sel) await page.locator(sel).first().screenshot({ path: `${out}/${name}.png` });
  else await page.screenshot({ path: `${out}/${name}.png` });
  console.log("  wrote", `${out}/${name}.png`);
};
const want = (name) => !only || name.startsWith(only);
const except = (...ids) => ALL.filter((i) => !ids.includes(i));

if (want("intro")) {
  console.log("intro cards");
  let p = await open("/play.html?level=1&intro");
  await shot(p, "intro-guide-desktop");
  await p.close();
  p = await open("/play.html?file=mind-the-gap&intro", { seen: ["skill:guide", "mech:drop"] });
  await p.waitForTimeout(2500);
  await shot(p, "intro-builder-desktop");
  await shot(p, "intro-builder-window", ".card .demo-slot");
  await p.close();
  p = await open("/play.html?file=prism-hall&intro", { seen: except("skill:prism", "mech:rune") });
  await p.waitForTimeout(3000);
  await shot(p, "intro-prism-desktop");
  // The carousel: the prism's second demo (the crystal door).
  await p.evaluate(() => window.__v2.session.debug.teacher.top.select(1));
  await p.waitForTimeout(4500);
  await shot(p, "intro-prism-carousel");
  await p.close();
  p = await open("/play.html?file=mind-the-gap&intro", { seen: ["skill:guide", "mech:drop"], tablet: true });
  await p.waitForTimeout(2500);
  await shot(p, "intro-builder-tablet");
  await p.close();
}

if (want("library")) {
  console.log("How it works");
  let p = await open("/play.html?level=1", { seen: ALL.slice(0, 12) });
  await p.evaluate(() => window.__v2.session.debug.cards.showLibrary("basher"));
  await p.waitForTimeout(4000);
  await shot(p, "library-desktop");
  await p.close();
  p = await open("/play.html?level=1", { seen: ALL.slice(0, 12), tablet: true });
  await p.evaluate(() => window.__v2.session.debug.cards.showLibrary("floater"));
  await p.waitForTimeout(4000);
  await shot(p, "library-tablet");
  await p.close();
  // From the pause card.
  p = await open("/play.html?level=1", { seen: ALL.slice(0, 4) });
  await p.evaluate(() => window.__v2.session.debug.cards.showPause());
  await p.waitForTimeout(1500);
  await shot(p, "pause-how-it-works");
  await p.close();
}

if (want("still")) {
  console.log("reduced motion");
  let p = await open("/play.html?file=mind-the-gap&intro", { seen: ["skill:guide", "mech:drop"], still: true });
  await shot(p, "still-intro-builder");
  await p.locator(".dw-on").first().click();
  await p.waitForTimeout(1500);
  await shot(p, "still-intro-builder-step", ".intro-demo");
  await p.close();
  p = await open("/play.html?level=1", { seen: ALL, still: true, tablet: true });
  await p.evaluate(() => window.__v2.session.debug.cards.showLibrary("bomber"));
  await p.waitForTimeout(3000);
  await shot(p, "still-library-tablet");
  await p.close();
}

if (want("demos")) {
  console.log("every demo");
  const p = await open("/play.html?level=1", { seen: ALL });
  for (const key of process.env.KEYS ? process.env.KEYS.split(",") : DEMOS) {
    const [thing, at] = LESSON[key] ?? [key, 0];
    await p.evaluate(([thing, at]) => {
      const c = window.__v2.session.debug.cards;
      c.libraryOpen?.();
      c.showLibrary(thing);
      if (at) setTimeout(() => window.__v2.session.debug.teacher.top.select(at, false), 400);
    }, [thing, at]);
    // Shoot at the demo's poster moment (the thing happening), live.
    await p.waitForTimeout(1500);
    await p.waitForFunction(() => { const pl = window.__v2.session.debug.teacher.player; return pl.sim && pl.sim.tick >= (pl.frames[pl.frame] ?? 0) - 10; }, null, { timeout: 30000 }).catch(() => console.log("  (poster moment not reached)"));
    const st = await p.evaluate(() => { const pl = window.__v2.session.debug.teacher.player; return `${pl.isl?.key} tick ${pl.sim?.tick} out ${pl.sim?.stats.spawned} home ${pl.sim?.stats.saved}`; });
    console.log(" ", key, "→", st);
    await p.locator(".library .demo-slot").first().screenshot({ path: `${out}/demos/${key}.png` });
  }
  await p.close();
  if (!process.env.KEYS) {
  // Rows of four (plain appends: montage needs a font this machine may not have).
  const rows = [];
  for (let k = 0; k < DEMOS.length; k += 4) {
    const row = `${out}/demos/_row${k / 4}.png`;
    execFileSync("magick", [...DEMOS.slice(k, k + 4).map((d) => `${out}/demos/${d}.png`), "-bordercolor", "#f3e3c8", "-border", "6", "+append", row]);
    rows.push(row);
  }
  execFileSync("magick", [...rows, "-background", "#f3e3c8", "-append", `${out}/demos-sheet.png`]);
  execFileSync("rm", rows);
  }
  console.log("  wrote", `${out}/demos-sheet.png`);
}

await browser.close();
