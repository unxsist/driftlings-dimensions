// Headless screenshot helper: node scripts/shot.mjs <url> <out.png> [waitMs] [jsToRunAfterLoad] [extraWaitMs]
import { chromium } from "playwright-core";
const [url, out, wait = "4000", js = "", wait2 = "0"] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
const mobile = process.env.MOBILE === "1";
const page = await browser.newPage(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const logs = [];
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning" || m.text().startsWith("[")) logs.push(`[${m.type()}] ${m.text()}`); });
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}\n${e.stack?.split("\n").slice(0, 4).join("\n")}`));
await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(Number(wait));
if (js) {
  try { console.log("js:", JSON.stringify(await page.evaluate(js))); } catch (e) { logs.push("[eval] " + e.message); }
  await page.waitForTimeout(Number(wait2));
}
await page.screenshot({ path: out });
const backend = await page.evaluate(() => window.__backend ?? "n/a").catch(() => "n/a");
console.log("backend:", backend);
console.log(logs.filter((l) => !l.includes("rtt()") && !l.includes("[vite]")).slice(0, 40).join("\n") || "no errors");
await browser.close();
