// Quick look: node scripts/shot.mjs <url-path> <out.png> [js to run before the shot] [wait ms]
import { chromium } from "playwright-core";
const [path, out, js, wait] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
page.on("pageerror", (e) => console.log("[pageerror] " + e.message));
let rtt = 0;
page.on("console", (m) => { if (m.text().includes("rtt()")) rtt++; if (m.type() === "error" && !m.text().includes("rtt()")) console.log("[console] " + m.text()); });
await page.goto(`http://localhost:5173${path}`);
await page.waitForTimeout(Number(wait ?? 9000));
if (js) console.log(await page.evaluate(js));
await page.waitForTimeout(800);
await page.screenshot({ path: out });
if (rtt) console.log(`[rtt warnings] ${rtt}`);
await browser.close();
