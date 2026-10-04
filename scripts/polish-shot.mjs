// Shots for the polish pass (docs/polish/): one headless browser, a list of pages at the sizes
// asked for, each shot after the page is ready (and a script, if given, has run).
//   node scripts/polish-shot.mjs <jobs.json>     (BASE=http://localhost:5201)
// jobs.json: [{ url, out, size: "1280x720", wait: 6000, js?: "…", after?: 1500, person?: true,
//               settings?: {…}, storage?: {…}, touch?: false, clear?: true, mock?: true | "me" }]
// `person`: the page isn't told it's driven by a script (the intro card and the calm start show).
// `settings`: stored as the player's settings before the page loads; `storage`: other saved keys.
// `clear`: a fresh profile. `mock`: a community server that answers, with a full leaderboard
// ("me": the player on it too).
// Prints each job's console errors and what its `js` returned.
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const jobs = JSON.parse(readFileSync(process.argv[2], "utf8"));
const BASE = process.env.BASE ?? "http://localhost:5201";
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
for (const j of jobs) {
  const [W, H] = (j.size ?? "1440x900").split("x").map(Number);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: !!j.touch, isMobile: !!j.touch });
  await ctx.addInitScript((o) => {
    if (o.person) Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
    if (o.clear && !sessionStorage.getItem("polish.cleared")) {
      localStorage.clear();
      sessionStorage.setItem("polish.cleared", "1");
    }
    const st = o.settings ?? { graphics: { preset: "high" } };
    if (!localStorage.getItem("driftlings.settings")) localStorage.setItem("driftlings.settings", JSON.stringify(st));
    for (const [k, v] of Object.entries(o.storage ?? {})) localStorage.setItem(k, v);
  }, { person: !!j.person, clear: !!j.clear, settings: j.settings, storage: j.storage });
  const page = await ctx.newPage();
  // `mock`: a community server that answers (a full leaderboard for every level), without running one.
  if (j.mock) {
    const names = ["Mossbottom", "Pip & Bramble", "Lanternfox", "Willowisp", "Thimble"];
    await page.route("**/api/**", (route) => {
      const url = new URL(route.request().url());
      const json = (body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
      if (url.pathname === "/api/health") return json({ ok: true, simVersion: String(j.simVersion ?? 4), rules: "pathsim", time: Date.now() });
      if (url.pathname.startsWith("/api/leaderboard/")) {
        const row = (rank, k) => ({ rank, playerId: `p${rank}`, name: names[k % names.length], score: 12400 - rank * 380, ticks: 2400 + rank * 90, saved: 12 });
        return json({ levelKey: decodeURIComponent(url.pathname.slice(17)), total: 214, top: [row(1, 0), row(2, 1), row(3, 2)], ...(j.mock === "me" ? { me: { ...row(17, 3), name: "You" } } : {}) });
      }
      return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found" }) });
    });
  }
  const logs = [];
  page.on("console", (m) => { if (m.type() === "error" && !/rtt\(\)|status of|favicon|ERR_CONNECTION/.test(m.text())) logs.push(`[error] ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
  await page.goto(BASE + j.url, { waitUntil: "load" });
  await page.waitForFunction(() => !document.getElementById("loading"), null, { timeout: 180000 }).catch(() => logs.push("[wait] loading screen still up"));
  await page.waitForTimeout(j.wait ?? 4000);
  let ret;
  if (j.js) {
    try { ret = await page.evaluate(j.js); } catch (e) { logs.push(`[eval] ${e.message.split("\n")[0]}`); }
    await page.waitForTimeout(j.after ?? 1000);
  }
  const out = resolve(j.out);
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out, type: out.endsWith(".png") ? "png" : "jpeg", ...(out.endsWith(".png") ? {} : { quality: 84 }) });
  console.log(`${j.out} (${j.size ?? "1440x900"})${ret !== undefined ? ` → ${JSON.stringify(ret)}` : ""}${logs.length ? `\n  ${logs.slice(0, 6).join("\n  ")}` : ""}`);
  await ctx.close();
}
await browser.close();
