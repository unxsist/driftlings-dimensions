// Touch check: real touch events (Chrome DevTools protocol) on a tablet-sized play page.
// node scripts/touch-check.mjs [level] [out.png] — taps a Driftling with a skill in hand, then
// pinches and twists, and reports what each gesture did. BASE=http://localhost:5174 for another
// dev server (default :5173).
import { chromium } from "playwright-core";
const [level = "1", out = "/tmp/touch.png"] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const cdp = await page.context().newCDPSession(page);
const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
const sleep = (ms) => page.waitForTimeout(ms);

await page.goto(`${process.env.BASE ?? "http://localhost:5173"}/play.html?level=${level}`, { waitUntil: "load" });
await page.waitForFunction(() => window.__v2?.sim, null, { timeout: 30000 });
await sleep(3000);
const report = {};

// 1. A tap on a walking Driftling with the builder in hand gives it planks.
await page.evaluate(() => { window.__v2.setSpeed(4); window.__v2.select("builder"); });
await page.waitForFunction(() => { const s = window.__v2.sim; return s.stats.spawned > 0 && s.lem.state[0] === 1; }, null, { timeout: 20000 }).catch(() => {});
await page.evaluate(() => window.__v2.setSpeed(1));
const spot = await page.evaluate(() => {
  const v = window.__v2, p = v.driftlings.positionOf(0).clone();
  p.y += 0.5;
  p.project(v.cam.rig.camera);
  return [(p.x * 0.5 + 0.5) * innerWidth, (-p.y * 0.5 + 0.5) * innerHeight];
});
const before = await page.evaluate(() => window.__v2.inputs.length);
await touch("touchStart", [spot]);
await sleep(60);
await touch("touchEnd", []);
await sleep(300);
report.tap = { at: spot.map(Math.round), inputsAdded: (await page.evaluate(() => window.__v2.inputs.length)) - before };

// 2. Pinch outwards zooms in.
const cx = 590, cy = 410;
const zoom0 = await page.evaluate(() => window.__v2.cam.rig.zoomGoal);
await touch("touchStart", [[cx - 60, cy], [cx + 60, cy]]);
for (let i = 1; i <= 10; i++) { await touch("touchMove", [[cx - 60 - i * 15, cy], [cx + 60 + i * 15, cy]]); await sleep(16); }
await touch("touchEnd", []);
await sleep(200);
report.pinch = { zoomBefore: +zoom0.toFixed(3), zoomAfter: +(await page.evaluate(() => window.__v2.cam.rig.zoomGoal)).toFixed(3) };

// 3. A clockwise twist turns the world clockwise: a point right of centre moves down the screen.
const probe = () => page.evaluate(() => {
  const v = window.__v2, r = v.cam.rig;
  // A fixed spot on the ground right of centre (found once, then followed).
  if (!window.__probe) {
    const c = r.target.clone(), side = r.camera.position.clone().sub(c);
    window.__probe = c.clone().add({ x: -side.z, y: 0, z: side.x, isVector3: true }.x !== undefined ? new c.constructor(-side.z, 0, side.x).normalize().multiplyScalar(-4) : c);
  }
  const p = window.__probe.clone().project(r.camera);
  return { yaw: r.yaw, x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight };
}).catch((e) => ({ err: e.message }));
const t0 = await probe();
await touch("touchStart", [[cx - 100, cy], [cx + 100, cy]]);
for (let i = 1; i <= 10; i++) {
  const a = (i / 10) * 0.6;
  await touch("touchMove", [[cx - 100 * Math.cos(a), cy - 100 * Math.sin(a)], [cx + 100 * Math.cos(a), cy + 100 * Math.sin(a)]]);
  await sleep(16);
}
await touch("touchEnd", []);
await sleep(600);
const t1 = await probe();
report.twist = { yawBefore: +t0.yaw?.toFixed(3), yawAfter: +t1.yaw?.toFixed(3), probeMovedDown: t1.y > t0.y, t0, t1 };

// 4. A one-finger drag orbits without clicking anything.
const in0 = await page.evaluate(() => window.__v2.inputs.length);
const y0 = await page.evaluate(() => window.__v2.cam.rig.yaw);
await touch("touchStart", [[cx, cy]]);
for (let i = 1; i <= 10; i++) { await touch("touchMove", [[cx + i * 20, cy]]); await sleep(16); }
await touch("touchEnd", []);
await sleep(300);
report.drag = { yawChange: +((await page.evaluate(() => window.__v2.cam.rig.yaw)) - y0).toFixed(3), inputsAdded: (await page.evaluate(() => window.__v2.inputs.length)) - in0 };

await page.screenshot({ path: out });
console.log(JSON.stringify(report, null, 1));
console.log(errors.length ? errors.join("\n") : "no page errors");
await browser.close();
