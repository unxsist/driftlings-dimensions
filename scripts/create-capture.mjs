// Create, end to end (Gate E): authors a whole level with the editor the way a player would —
// paths, a fork and a cliff, heights, links, junction ways, a meadow and a brook, props, the sky,
// the rules — then tests it in place, keeps the clear and shares it with the local community
// server. Screenshots of every tool go to docs/gateE/create/.
//
//   node scripts/create-capture.mjs            (dev server on :5173, API on :8787)
//   BASE=http://localhost:5182 node scripts/create-capture.mjs
import { mkdirSync } from "node:fs";
import { openCreate, toWebp } from "./create-lib.mjs";

const OUT = process.env.OUT ?? "docs/gateE/create";
mkdirSync(OUT, { recursive: true });
const c = await openCreate({ query: "?world=meadow" });
const { page, sleep } = c;
const shot = (n) => c.shot(`${OUT}/${n}.png`);
const g = (x, z) => c.ground(x, z);
const step = (t) => console.log(`— ${t}`);
const fail = (t) => {
  console.error("FAIL:", t);
  process.exitCode = 1;
};

step("a fresh island: the portal, a path, the lantern-tree home");
await page.evaluate(() => window.__create.ed.frameIsland(true));
await sleep(800);
await shot("01-start");

step("Paths: branch off the path, out to a cliff edge");
await c.tool("paths");
let p = await g(24.5, 24.6);
await c.tap(...p);
await c.tap(...p);
for (const [x, z] of [[25, 18], [26.5, 13]]) {
  p = await g(x, z);
  await c.hover(...p);
  await c.tap(...p);
}
await shot("02-paths-drawing");
await c.tap(...p);
await sleep(400);
let s = await c.spec();
const fork = Object.keys(s.nodes).find((n) => n.startsWith("fork"));
const lip = Object.keys(s.nodes).find((n) => n.startsWith("point"));
if (!fork || !lip) fail(`no fork or lip: ${Object.keys(s.nodes)}`);
await c.settle(1200);

step("…and over the edge, into the open sky");
p = await c.nodeAt(lip);
await c.tap(...p);
const sky = await page.evaluate(([n]) => {
  const s = window.__create.spec.nodes[n];
  return window.__create.screen(s.at[0] + 2, 14 + s.h, s.at[1] - 9);
}, [lip]);
await c.hover(...sky);
await c.tap(...sky);
await c.tap(...sky);
await sleep(300);
s = await c.spec();
const fall = Object.keys(s.nodes).find((n) => n !== lip && n.startsWith("point"));
console.log(`  nodes: ${Object.keys(s.nodes)} · fork ${fork}, lip ${lip}, fall ${fall}`);
if (!fall) await shot("debug-fall");
// Make it open sky (the inspector), and the path a cliff drop (Links).
await page.evaluate((n) => window.__create.ed.doc.select({ kind: "node", name: n }), fall);
await sleep(300);
await page.locator(".ce-switch", { hasText: "Open sky" }).click();
await sleep(300);
await shot("03-paths-inspector");

step("Links: the cliff edge becomes a drop");
await c.tool("links");
await c.click('.ce-kind:has-text("Cliff drop")');
const dropK = (await c.spec()).edges.findIndex((e) => e.to === fall || e.from === fall);
let mid = await c.edgeAt(dropK, 0.3);
await c.tap(...mid);
await sleep(300);
s = await c.spec();
if (s.edges[dropK].kind !== "drop") fail(`not a drop: ${JSON.stringify(s.edges[dropK])}`);

step("Paths: split the home path twice (long-press menu), for a gap to bridge");
await c.tool("paths");
for (const t of [0.45, 0.6]) {
  // Along the path to home (the second split falls on its far half).
  const sp = await c.spec();
  const k = sp.edges.findIndex((e) => e.to === "home");
  p = await c.edgeAt(k, t === 0.45 ? 0.45 : 0.4);
  await c.longPress(...p);
  await sleep(200);
  if (t < 0.5) await shot("04-paths-menu");
  await c.click('.ce-mi:has-text("Split here")');
  await sleep(300);
}
s = await c.spec();
const gapK = s.edges.findIndex((e) => {
  const a = s.nodes[e.from], b = s.nodes[e.to];
  return a && b && e.from.startsWith("fork") && e.to.startsWith("fork") && e.from !== fork && e.to !== fork;
});
if (gapK < 0) fail("no gap piece");

step("Links: a bridge gap (a builder lays planks)");
await c.tool("links");
await c.click('.ce-kind:has-text("Bridge gap")');
mid = await c.edgeAt(gapK, 0.5);
console.log(`  gap ${gapK}: ${JSON.stringify(s.edges[gapK])}; panel: ${await page.locator(".ce-phead h2").textContent()}`);
await c.tap(...mid);
await sleep(400);
await c.settle(1500);
await shot("05-links");

step("Shape: lift home up a step, watch the path re-tint");
await c.tool("shape");
await c.settle(300);
p = await c.nodeAt("home", "knob");
await c.drag(c.line(p, [p[0], p[1] - 40], 8), { hold: 250, beforeUp: () => shot("06-shape-drag") });
await c.settle(1800);
await shot("07-shape");

step("Ways: send unguided Driftlings toward the cliff");
await c.tool("ways");
await sleep(300);
const arrow = await page.evaluate(([f, l]) => {
  const h = window.__create.ed.overlay.handles.find((x) => x.hit.kind === "arrow" && x.hit.node === f && (() => {
    const e = window.__create.spec.edges[x.hit.edge];
    return e.from === l || e.to === l;
  })());
  return h ? window.__create.screen(h.at.x, h.at.y, h.at.z) : null;
}, [fork, lip]);
if (!arrow) fail("no arrow");
else await c.tap(arrow[0], arrow[1]);
await sleep(500);
await shot("08-ways");

step("Land & Water: a meadow, and a brook to the edge");
await c.tool("land");
const m0 = await g(19, 31), m1 = await g(23.5, 31);
await c.drag(c.line(m0, m1, 10));
await sleep(300);
await c.click('.ce-chip:has-text("Brooks")');
for (const [x, z] of [[33, 31], [37, 34], [41, 37]]) {
  p = await g(x, z);
  await c.hover(...p);
  await c.tap(...p);
}
await shot("09-land-brook-drawing");
await c.tap(...p);
await c.settle(2000);
await shot("10-land");

step("Dress: a windmill, sheep, a boulder; a treasure and a lantern");
await c.tool("dress");
await c.click('.ce-chip:has-text("Buildings")');
await c.click('.ce-part:has-text("Windmill")');
p = await g(17, 30);
await c.hover(...p);
await shot("11-dress-ghost");
await c.tap(...p);
await c.click('.ce-chip:has-text("Creatures")');
await c.click('.ce-part:has-text("Sheep")');
for (const [x, z] of [[21, 33], [23, 34.5], [20, 35]]) {
  p = await g(x, z);
  await c.hover(...p);
  await c.tap(...p);
}
await c.click('.ce-chip:has-text("Rocks")');
await c.click('.ce-part:has-text("Mossy boulder")');
p = await g(31, 19);
await c.hover(...p);
await c.tap(...p);
await page.keyboard.press("Escape");
await c.click('.ce-chip:has-text("Treasures")');
await c.click('.ce-part:has-text("Treasure")');
p = await g(21, 22.6);
await c.tap(...p);
await c.click('.ce-part:has-text("Lantern post")');
p = await c.nodeAt(fork);
await c.tap(...p);
await page.keyboard.press("Escape");
// Pick the windmill: the ring to turn and size it.
p = await page.evaluate(() => {
  const pr = window.__create.spec.props[0];
  return window.__create.screen(pr.at[0], window.__create.ed.groundAt(pr.at[0], pr.at[1]) + 1.5, pr.at[1]);
});
await c.tap(...p);
await sleep(400);
const ring = await page.evaluate(() => {
  const h = window.__create.ed.overlay.handles.find((x) => x.hit.kind === "propRing");
  return h ? window.__create.screen(h.at.x, h.at.y, h.at.z) : null;
});
if (ring) await c.drag(c.line(ring, [ring[0] + 30, ring[1] + 40], 8), { hold: 200, beforeUp: () => shot("12-dress-ring") });
s = await c.spec();
console.log(`  props: ${s.props?.length}, treasures: ${s.collectibles?.length}, lantern at ${fork}: ${!!s.nodes[fork]?.lantern}`);

step("Sky: golden evening, more fireflies");
await c.tool("sky");
const setRange = (label, v) => page.evaluate(([l, val]) => {
  const row = [...document.querySelectorAll(".ce-slider")].find((r) => r.querySelector("label")?.textContent?.startsWith(l));
  const input = row?.querySelector("input");
  if (!input) return false;
  input.value = String(val);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}, [label, v]);
await setRange("Time", 0.22);
await setRange("Fireflies", 0.85);
await setRange("Drifting motes", 0.7);
await sleep(800);
await shot("13-sky");

step("Rules: a name, fewer guides, more Driftlings");
await c.tool("rules");
await page.locator('.ce-field:has-text("Name") input').fill("Lantern Ledge");
await page.locator('.ce-field:has-text("Name") input').press("Enter");
await page.locator('.ce-field:has-text("About it") textarea').fill("A fork, a cliff and a gap: guide them home, and bridge the gap.");
await page.locator('.ce-field:has-text("About it") textarea').dispatchEvent("change");
await sleep(200);
await page.locator('.ce-skill:has-text("Guide") .pm').first().click();
await sleep(200);
await page.locator('.ce-stepper:has-text("Driftlings") .ce-kd').nth(1).click();
await page.locator('.ce-stepper:has-text("Driftlings") .ce-kd').nth(1).click();
await sleep(400);
await shot("14-rules");

console.log(`  edges: ${(await c.spec()).edges.map((e) => `${e.from}>${e.to}:${e.kind ?? "walk"}`).join(" ")}`);
step("Checklist");
await c.tool("checklist");
await c.settle(1500);
await shot("15-checklist");
s = await c.spec();
console.log(`  flow: ${await page.evaluate(() => JSON.stringify({ saved: window.__create.ed.flowResult?.saved, total: window.__create.ed.flowResult?.total }))}`);

step("Test it in place, with the right moves");
await c.click(".b-test");
await page.waitForFunction(() => window.__create.tester.running, null, { timeout: 30000 });
await sleep(2500);
await shot("16-test-playing");
const bridgeFrom = s.edges[gapK].from;
// The guide at the fork points along the way home (towards the next point on it).
const towardHome = s.edges.find((e) => e.from === fork && e.to.startsWith("fork"))?.to ?? "home";
const ok = await page.evaluate(([f, t, b]) => window.__create.autoplay([{ driftling: 0, guide: f, point: t }, { driftling: 1, skill: "builder", near: b, within: 3 }], 6), [fork, towardHome, bridgeFrom]);
if (!ok) fail("no session to autoplay");
await page.waitForFunction(() => window.__create.tester.runs.length > 0, null, { timeout: 120000 }).catch(() => fail("the run never finished"));
await sleep(2600);
await shot("17-test-results");
const run = await page.evaluate(() => window.__create.tester.runs[0]);
console.log(`  run: passed ${run?.passed}, ${run?.saved}/${run?.total}, score ${run?.score}`);
await c.click('button:has-text("Back to editing")');
await sleep(1500);
await shot("18-keep-clear");
await c.click('.ce-pill:has-text("Keep this clear")');
await sleep(800);

step("Rules: stars suggested from the clear");
await c.tool("rules");
await sleep(300);
await page.locator(".ce-pbody").evaluate((el) => (el.scrollTop = el.scrollHeight));
await sleep(200);
await shot("19-rules-stars");
await c.click('.ce-pill:has-text("Use these")');
await sleep(500);
console.log(`  clear still valid after the stars: ${await page.evaluate(() => window.__create.ed.clearValid())}`);

step("Share it");
await c.click(".b-share");
await page.waitForSelector('.ce-card h2:has-text("out there"), .ce-card h2:has-text("Not shared"), .ce-card h2:has-text("out of reach"), .ce-card h2:has-text("Almost")', { timeout: 30000 });
await sleep(800);
await shot("20-shared");
const shared = await page.evaluate(() => window.__create.ed.record.published);
console.log(`  published: ${JSON.stringify(shared)}`);
if (!shared) fail("not published");
await page.keyboard.press("Escape");

step("My islands");
await c.click(".b-islands");
await sleep(1200);
await shot("21-my-islands");
await page.keyboard.press("Escape");

step("A Crystal Caverns island: light, beacons, a door");
await c.click(".b-islands");
await sleep(600);
await c.click('.ce-pill:has-text("New island")');
await sleep(300);
await c.click('.ce-newworld:has-text("Crystal")');
await page.waitForFunction(() => window.__create.spec.world === "crystal", null, { timeout: 30000 });
await c.settle(2500);
await page.evaluate(() => window.__create.ed.frameIsland(true));
await sleep(600);
await c.tool("light");
for (const [x, z] of [[20, 16], [30, 31]]) {
  p = await g(x, z);
  await c.tap(...p);
  await sleep(200);
}
await c.click('.ce-chip:has-text("Lanes of light")');
const names = await page.evaluate(() => Object.keys(window.__create.spec.beacons ?? {}));
const bp = async (n) => page.evaluate((nm) => {
  const b = window.__create.spec.beacons[nm];
  return window.__create.screen(b.at[0], 14 + b.h, b.at[1]);
}, n);
if (names.length >= 2) {
  await c.tap(...(await bp(names[0])));
  await c.tap(...(await bp(names[1])));
}
await sleep(400);
await shot("22-light");

step("…and a crystal door on the way home, powered by the far beacon");
await c.tool("paths");
p = await c.edgeAt(0, 0.62);
await c.longPress(...p);
await c.click('.ce-mi:has-text("Split here")');
await sleep(400);
await c.tool("links");
await c.click('.ce-kind:has-text("Crystal door")');
const doorK = (await c.spec()).edges.findIndex((e) => e.to === "home");
await c.tap(...(await c.edgeAt(doorK, 0.5)));
await sleep(400);
// It asks for its power: tap the beacon.
await c.tap(...(await bp(names[1])));
await sleep(600);
s = await c.spec();
console.log(`  door: ${JSON.stringify(s.edges[doorK])}`);
await c.settle(1500);
await shot("23-light-door");
await c.tool("dress");
await c.click('.ce-chip:has-text("Crystals")');
await sleep(800);
await shot("24-dress-crystal");

console.log(c.errors().join("\n") || "no errors");
await c.browser.close();
toWebp(OUT);
