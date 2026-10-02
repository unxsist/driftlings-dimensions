// Create on a tablet, with real touch (CDP): draw a path, lift a point, place a prop, a long-press
// menu, two-finger pinch and twist (which never edit), a one-finger drag on open ground (which
// orbits), and a test play. Landscape (1180×820) by default; `portrait` for the upright drawer.
//
//   node scripts/create-touch.mjs [landscape|portrait] [outdir]
//   BASE=http://localhost:5182 node scripts/create-touch.mjs portrait
import { mkdirSync } from "node:fs";
import { openCreate, toWebp } from "./create-lib.mjs";

const [mode = "landscape", OUT = "docs/gateE/create"] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const c = await openCreate({ query: "?world=meadow", device: mode === "portrait" ? "portrait" : "tablet" });
const { page, sleep } = c;
const tag = mode === "portrait" ? "portrait" : "tablet";
const shot = (n) => c.shot(`${OUT}/${tag}-${n}.png`);
const report = {};
const spec = () => c.spec();
const cdp = await page.context().newCDPSession(page);
const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });

await page.evaluate(() => window.__create.ed.frameIsland(true));
await sleep(800);
await shot("01-start");

// 1. Draw a path: tap the ground, tap a bend, tap the bend again to end there.
await c.tool("paths");
const before = Object.keys((await spec()).nodes).length;
for (const [x, z] of [[20, 31], [26, 33.5], [26, 33.5]]) {
  const p = await c.ground(x, z);
  await c.tap(...p);
  await sleep(150);
}
await sleep(300);
let s = await spec();
report.drawPath = { pointsBefore: before, pointsAfter: Object.keys(s.nodes).length, edges: s.edges.length };
// Join it to the main path: tap its new end point, then the main path.
const newEnd = Object.keys(s.nodes).find((n) => n.startsWith("point2")) ?? Object.keys(s.nodes).at(-1);
await c.tap(...(await c.nodeAt(newEnd)));
const onPath = await c.edgeAt(0, 0.55);
await c.tap(...onPath);
await sleep(400);
s = await spec();
report.joined = { edges: s.edges.length, nodes: Object.keys(s.nodes) };
await c.settle(1500);
await shot("02-paths");

// 2. Lift a point: drag the home knob up.
await c.tool("shape");
await c.settle(300);
const k = await c.nodeAt("home", "knob");
const h0 = (await spec()).nodes.home.h;
await c.drag(c.line(k, [k[0], k[1] - 60], 10), { hold: 200, beforeUp: () => shot("03-shape-lift") });
report.lift = { before: h0, after: (await spec()).nodes.home.h };
await c.settle(1500);

// 3. Place a prop: Dress, a sheep, tap the ground; then pick it and turn it with the slider.
await c.tool("dress");
await c.click('.ce-chip:has-text("Creatures")');
await c.click('.ce-part:has-text("Sheep")');
const sp = await c.ground(18, 27);
await c.tap(...sp);
await page.keyboard.press("Escape").catch(() => {});
await c.click('.ce-pill:has-text("Done placing")').catch(() => {});
await sleep(300);
const propAt = await page.evaluate(() => {
  const pr = window.__create.spec.props?.[0];
  return pr ? window.__create.screen(pr.at[0], window.__create.ed.groundAt(pr.at[0], pr.at[1]) + 0.5, pr.at[1]) : null;
});
report.prop = { placed: (await spec()).props?.length ?? 0 };
if (propAt) {
  await c.tap(...propAt);
  await sleep(300);
  report.prop.selected = await page.evaluate(() => window.__create.ed.sel?.kind);
}
await shot("04-dress");

// 4. A long-press opens the menu (and doesn't edit).
await c.tool("paths");
const lp = await c.edgeAt(0, 0.3);
const n0 = JSON.stringify(await spec());
await c.longPress(...lp);
report.longPress = { menu: await page.evaluate(() => !document.querySelector(".ce-menu").hidden), unchanged: JSON.stringify(await spec()) === n0 };
await shot("05-menu");
await page.evaluate(() => document.querySelector(".ce-menu").hidden = true);

// 5. Two fingers: pinch zooms, twist turns, and nothing is edited or drawn.
const cx = mode === "portrait" ? 410 : 560, cy = mode === "portrait" ? 420 : 420;
const z0 = await page.evaluate(() => window.__create.world.rig.zoomGoal);
const y0 = await page.evaluate(() => window.__create.world.rig.yaw);
const before2 = JSON.stringify(await spec());
await touch("touchStart", [[cx - 60, cy], [cx + 60, cy]]);
for (let i = 1; i <= 10; i++) {
  const a = (i / 10) * 0.5;
  const r = 60 + i * 12;
  await touch("touchMove", [[cx - r * Math.cos(a), cy - r * Math.sin(a)], [cx + r * Math.cos(a), cy + r * Math.sin(a)]]);
  await sleep(16);
}
await touch("touchEnd", []);
await sleep(400);
report.twoFinger = {
  zoomIn: (await page.evaluate(() => window.__create.world.rig.zoomGoal)) > z0,
  turned: Math.abs((await page.evaluate(() => window.__create.world.rig.yaw)) - y0) > 0.05,
  nothingEdited: JSON.stringify(await spec()) === before2,
  notDrawing: !(await page.evaluate(() => window.__create.ed.tools.paths.drawing)),
};

// 6. One finger dragged across open sky orbits (and doesn't edit).
const y1 = await page.evaluate(() => window.__create.world.rig.yaw);
// Somewhere with nothing under the finger: no island, no handle, no board.
const empty = await page.evaluate(() => {
  const ed = window.__create.ed;
  for (let y = 180; y < innerHeight - 160; y += 20) for (let x = 160; x < innerWidth - 400; x += 20) {
    const el = document.elementFromPoint(x, y);
    if (el?.tagName !== "CANVAS") continue;
    if (ed.pick.ground(x, y, 14)?.onIsland) continue;
    if (ed.pick.handle(x, y, ["node", "via", "knob", "viaKnob"], true) || ed.pick.edge(x, y, true)) continue;
    if (x + 170 > innerWidth - 400) continue;
    return [x, y];
  }
  return [200, 200];
});
await c.drag(c.line(empty, [empty[0] + 160, empty[1]], 10));
report.orbit = { turned: Math.abs((await page.evaluate(() => window.__create.world.rig.yaw)) - y1) > 0.05, nothingEdited: JSON.stringify(await spec()) === before2 };

// 7. Portrait: the drawer opens and closes.
if (mode === "portrait") {
  await c.tool("rules");
  await sleep(400);
  report.drawer = { open: await page.evaluate(() => document.querySelector(".ce").classList.contains("drawer-open")) };
  await shot("06-drawer");
  await c.click(".ce-grip");
  await sleep(400);
  report.drawer.closed = !(await page.evaluate(() => document.querySelector(".ce").classList.contains("drawer-open")));
  await shot("07-drawer-closed");
}

// 8. Test-play: tap Test, then tap a Driftling with a guide (it plays in place), and back.
await page.evaluate(() => window.__create.ed.frameIsland(true));
await c.click(".b-test");
await page.waitForFunction(() => window.__create.tester.running, null, { timeout: 30000 }).catch(() => {});
await sleep(3000);
report.test = { running: await page.evaluate(() => window.__create.tester.running) };
await shot("08-test");
await page.evaluate(() => window.__create.tester.stop());
await sleep(1200);
report.test.back = await page.evaluate(() => window.__create.ed.mode === "edit");
await shot("09-back");

// Every target at least 44 px.
report.smallTargets = await page.evaluate(() => [...document.querySelectorAll(".ce button, .ce input, .ce select")].filter((b) => {
  const r = b.getBoundingClientRect();
  return r.width && r.height && (r.width < 43.5 || r.height < 43.5) && getComputedStyle(b).visibility !== "hidden" && b.offsetParent;
}).map((b) => `${b.className || b.tagName} ${Math.round(b.getBoundingClientRect().width)}×${Math.round(b.getBoundingClientRect().height)}`).slice(0, 20));

console.log(JSON.stringify(report, null, 2));
console.log(c.errors().filter((l) => !l.includes("rtt()")).join("\n") || "no errors");
await c.browser.close();
toWebp(OUT);
