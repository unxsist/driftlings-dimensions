// What world/crystalDecor.ts placed on each crystal level (window.__caverns.placed), and where its
// set pieces went.   node scripts/crystal-census.mjs [level,level…]   (needs the dev server: BASE)
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:5173";
const LEVELS = (process.argv[2] || "glimmer-mine,prism-hall,rune-hollow,geode-deeps").split(",");
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
for (const lv of LEVELS) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
  await page.goto(`${BASE}/play.html?level=${lv}&noauto`);
  await page.waitForFunction(() => window.__caverns && !document.getElementById("loading"), null, { timeout: 120000 });
  const c = await page.evaluate(() => window.__caverns);
  const { placed, ...spots } = c;
  const n = Object.values(placed).reduce((a, b) => a + b, 0);
  console.log(`${lv}: ${n} props`);
  console.log("  " + Object.entries(placed).map(([k, v]) => `${k} ${v}`).join(", "));
  console.log("  set pieces: " + Object.keys(spots).filter((k) => spots[k]).join(", "));
  await page.close();
}
await browser.close();
