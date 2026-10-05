// The web build's picture on this Linux machine, for side-by-side comparisons with the Godot
// port: headless Chromium with WebGPU on SwiftShader (no GPU here), at an exact size.
//   node scripts/port/web-shot.mjs "<url>" <out.png> [waitMs] [js]
import { chromium } from "playwright-core";

const [url, out, wait = "15000", js] = process.argv.slice(2);
const [w, h] = (process.env.SHOT_SIZE ?? "1440x900").split("x").map(Number);
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-webgpu-adapter=swiftshader", "--ignore-gpu-blocklist", "--disable-vulkan-surface"],
});
const page = await browser.newPage({ viewport: { width: w, height: h } });
page.on("console", (m) => (m.type() === "error" || m.text().includes("[terrain]")) && console.log(`[${m.type()}] ${m.text()}`));
await page.goto(url, { waitUntil: "commit", timeout: 300000 });
await page.waitForTimeout(Number(wait));
if (js) {
  console.log(await page.evaluate(js));
  await page.waitForTimeout(3000);
}
await page.screenshot({ path: out });
await browser.close();
console.log(out);
