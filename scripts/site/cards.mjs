// The trailer's title cards as transparent PNGs, set in Fredoka like the website.
import { chromium } from "playwright-core";
const cards = { home: ["Every Driftling needs a way home.", 66], guide: ["Guide them", 76], worlds: ["Through every world", 76], galaxy: ["A galaxy of floating islands", 70], soon: ["Coming soon to Windows, macOS, Linux and iPad", 44] };
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });
const page = await browser.newPage({ viewport: { width: 1600, height: 220 } });
for (const [name, [text, size]] of Object.entries(cards)) {
  await page.setContent(`<link href="https://fonts.googleapis.com/css2?family=Fredoka:wght@600&display=block" rel="stylesheet">
<style>html,body{margin:0;background:transparent}div{height:220px;display:grid;place-items:center;font:600 ${size}px Fredoka;color:#fff6ea;letter-spacing:-0.01em;text-shadow:0 3px 0 rgba(40,16,50,.35),0 6px 30px rgba(20,8,40,.85),0 0 60px rgba(20,8,40,.6)}</style><div>${text}</div>`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.HOME}/.cache/site2/cards/${name}.png`, omitBackground: true });
}
await browser.close();
