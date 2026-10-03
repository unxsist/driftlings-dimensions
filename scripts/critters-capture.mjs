// The worlds' critters (apps/game/src/v2/world/critters.ts): an opening shot of each world, then
// close-ups of every kind there, each a short sequence (four frames, 0.6 s apart) laid side by side.
//   node scripts/critters-capture.mjs [scene,scene…] [kind,kind…]
//   scenes: menu, meadow (Sunset Meadow), brook (First Steps), cloud, crystal, mushroom, village, cove
// Writes docs/critters/<scene>-*.jpg and a review page, docs/critters/index.html (from whatever images
// are there). Needs the dev server (BASE, default http://localhost:5173). `--page` only rebuilds the page.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";

const pageOnly = process.argv.includes("--page");
const [onlyScenes, onlyKinds] = process.argv.slice(2).filter((a) => a !== "--page");
const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = "docs/critters";
mkdirSync(OUT, { recursive: true });
const SCENES = {
  menu: { url: "/?noauto", menu: true },
  meadow: { url: "/play.html?file=sunset-meadow&noauto" },
  brook: { url: "/play.html?level=first-steps&noauto" },
  cloud: { url: "/play.html?level=temple-of-winds&noauto" },
  crystal: { url: "/play.html?level=geode-deeps&noauto" },
  mushroom: { url: "/play.html?level=lantern-glade&noauto" },
  village: { url: "/play.html?level=glowcap-village&noauto" },
  cove: { url: "/play.html?file=cove-low-tide&noauto" },
};
/** How close to go for each kind (rig zoom), and whether it lives in the sky (seen from afar). */
const CLOSE = { rabbit: 1, duck: 1, duckling: 1.02, fox: 0.98, bee: 1.03, songbird: 1.02, chicken: 1, cat: 0.98, frog: 1.03, lilypad: 0.98, fish: 0.98, dragonfly: 1.02,
  dove: 1.01, moth: 1.01, beetle: 1.03, bat: 1, glowworm: 0.95, hedgehog: 1.02, crab: 1.02, petal: 0.95 };
const SKY = { balloon: 0.5, kite: 0.6, whale: 0.32, cloudlet: 0.35, swift: 0.5 };

const browser = pageOnly ? null : await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--ignore-gpu-blocklist"] });
const SETTINGS = { graphics: { preset: "high" }, gameplay: { hints: false } };

const jpg = async (page, name) => {
  const png = `${OUT}/${name}.png`;
  await page.screenshot({ path: png });
  execFileSync("magick", [png, "-quality", "84", `${OUT}/${name}.jpg`]);
  execFileSync("rm", [png]);
  return `${OUT}/${name}.jpg`;
};
/** Four frames over two seconds, side by side (each cropped to the middle of the view). */
const sequence = async (page, name) => {
  const frames = [];
  for (let k = 0; k < 4; k++) {
    const png = `${OUT}/_${name}-${k}.png`;
    await page.screenshot({ path: png, clip: { x: 300, y: 180, width: 840, height: 560 } });
    frames.push(png);
    await page.waitForTimeout(600);
  }
  execFileSync("magick", [...frames, "-resize", "640x427", "+append", "-quality", "84", `${OUT}/${name}.jpg`]);
  execFileSync("rm", frames);
  console.log("seq", name);
};

for (const [key, sc] of pageOnly ? [] : Object.entries(SCENES)) {
  if (onlyScenes && !onlyScenes.split(",").includes(key)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript((s) => localStorage.setItem("driftlings.settings", JSON.stringify(s)), SETTINGS);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${key}] pageerror ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("rtt()") && console.log(`[${key}] ${m.text()}`));
  await page.goto(BASE + sc.url);
  const world = sc.menu ? "window.__menu?.world" : "window.__v2";
  await page.waitForFunction(`${world}?.dressing?.critters && !document.getElementById("loading")`, null, { timeout: 180000 });
  if (!sc.menu) await page.evaluate(() => { window.__v2.solve?.(); window.__v2.setSpeed?.(1); });
  await page.waitForTimeout(7000);
  console.log(key, "kinds:", JSON.stringify(await page.evaluate(`${world}.dressing.critters.where()`)));
  await jpg(page, `${key}-opening`);
  if (sc.menu) {
    await sequence(page, `${key}-sequence-a`);
    await page.waitForTimeout(5000);
    await sequence(page, `${key}-sequence-b`);
    await ctx.close();
    continue;
  }
  // Close-ups: the HUD hidden, the camera on one of each kind.
  await page.addStyleTag({ content: "body > *:not(#c) { visibility: hidden !important; }" });
  const kinds = await page.evaluate(() => window.__v2.dressing.critters.where());
  for (const kind of kinds) {
    if (onlyKinds && !onlyKinds.split(",").includes(kind)) continue;
    const pick = await page.evaluate((kind) => {
      const v = window.__v2, ps = v.dressing.critters.where(kind);
      if (!ps.length) return null;
      // The one nearest the island's middle (more likely in the clear).
      const i = v.gen.decor.island;
      ps.sort((a, b) => Math.hypot(a[0] - i.cx, a[2] - i.cz) - Math.hypot(b[0] - i.cx, b[2] - i.cz));
      return { p: ps[0], c: [i.cx, i.cz] };
    }, kind);
    if (!pick) continue;
    await page.evaluate(({ kind, pick, close, sky }) => {
      const v = window.__v2, r = v.rig, [x, y, z] = pick.p;
      v.cam.follow = null;
      if (sky !== undefined) {
        // From the island's far side, looking out at it.
        r.goal.set(x, y, z);
        r.yaw = Math.atan2(pick.c[0] - x, pick.c[1] - z) + 0.5;
        r.zoom = r.zoomGoal = sky;
        r.pitchBias = -0.15;
      } else {
        // The rig looks a little above its target when close: aim low so the critter's in the middle.
        const zz = close ?? 1, dy = 0.5 * Math.min(1, zz) - 0.12;
        r.goal.set(x, y - dy, z);
        r.zoom = r.zoomGoal = zz;
        r.pitchBias = 0.32;
        // Keep it in view as it moves: follow whichever of its kind is nearest where it was.
        const last = r.goal.clone().set(x, y, z);
        v.cam.follow = () => {
          let best = null, bd = Infinity;
          for (const p of v.dressing.critters.where(kind)) {
            const d = (p[0] - last.x) ** 2 + (p[1] - last.y) ** 2 + (p[2] - last.z) ** 2;
            if (d < bd) (bd = d), (best = p);
          }
          if (best && bd < 4) last.set(best[0], best[1], best[2]);
          return last.clone().setY(last.y - dy);
        };
      }
      r.target.copy(r.goal);
    }, { kind, pick, close: CLOSE[kind], sky: SKY[kind] });
    await page.waitForTimeout(1500);
    await sequence(page, `${key}-${kind}`);
  }
  await ctx.close();
}
await browser?.close();

// ─── The review page ─────────────────────────────────────────────────────────
/** What each kind is and does (triangles from tools/blender/props_critters.py). */
const ABOUT = {
  rabbit: ["Rabbit", 1448, "Sits twitching its nose, hops about its patch, sits up to watch a passing Driftling, bolts in long hops when one comes close."],
  duck: ["Mother duck", 1044, "Paddles up and down the brook, turns at the ends in a loop, tips up tail-first to dabble, paddles off fast when a Driftling comes to the bank."],
  duckling: ["Ducklings", 740, "Follow her in a row along the very line she swam, wobbling, dabbling when she does."],
  fox: ["Sleeping fox", 1304, "Curled up asleep by a tree, breathing slow, ears twitching; lifts its head to watch a Driftling go by."],
  bee: ["Bees", 538, "Buzz round the hives and the flowers near them, wings a blur."],
  songbird: ["Songbirds", 872, "Sit on posts, rocks, treetops and the homesteads' barrels and wells, look about, flick tails and sing, hop and peck below, fly off in a flutter when a Driftling comes close."],
  chicken: ["Hens", 1250, "Potter about the cottages and homes, heads bobbing, pecking; run off flapping when startled."],
  cat: ["Cat", 1186, "Sits on a roof ridge or a rock, tail swishing; its head follows the nearest Driftling."],
  frog: ["Frogs", 832, "Sit on lily pads croaking (throats puffing), hop pad to pad, plop into the water when a Driftling comes, pop up again later."],
  lilypad: ["Lily pads", 330, "Float at the brook's edges, some in bloom; dip when a frog lands."],
  fish: ["Koi", 536, "Glide under the brook's surface and now and then leap clear in an arc with a splash."],
  dragonfly: ["Dragonflies", 640, "Hover over the water on glowing wings, then dart off."],
  dove: ["Doves and gulls", 974, "Perch on pillars (palms and the lighthouse in the Cove), coo, and go off for a soar round the island."],
  balloon: ["Hot-air balloons", 520, "Drift slowly round the island in the distance, bobbing, burners flaring."],
  kite: ["Kites", 240, "Dance on the wind off the island's edge, swooping and rolling, ribbon tails swinging."],
  whale: ["Sky whale", 1318, "Glides round far out in the clouds, flukes beating, its starry back glowing."],
  moth: ["Glowing moths", 504, "Flutter round the crystals and lanterns, wings pulsing with light."],
  beetle: ["Crystal beetles", 674, "Trundle about on six legs with glowing gem shells; scuttle away from Driftlings."],
  bat: ["Bats", 488, "Cling to the giant crystals (hang under the mushroom caps), wings wrapped; flit off round the island now and then."],
  glowworm: ["Glow-worms", 308, "Threads of glowing drops hanging from cliff lips and caps, swaying and pulsing."],
  hedgehog: ["Hedgehogs", 1338, "Snuffle about, and curl into a spiky ball when a Driftling comes close."],
  crab: ["Crabs", 896, "Scuttle sideways over the sand, claws waving when startled."],
  swift: ["Swifts", 460, "A flock crossing the sky in a loose V now and then (and the shell's circling birds)."],
  petal: ["Petals and leaves", 48, "Carried over the island on the breeze, tumbling (glowing flakes in the caverns)."],
  cloudlet: ["Clouds", 700, "Soft felt clouds drifting round beyond the island, below its rim."],
};
const WORLD = { menu: "Main menu (the title island)", meadow: "Meadow: Sunset Meadow", brook: "Meadow: First Steps", cloud: "Cloud Sea: Temple of Winds", crystal: "Crystal Caverns: Geode Deeps", mushroom: "Mushroom Forest: Lantern Glade", village: "Mushroom Forest: Glowcap Village", cove: "Coral Cove: Low Tide" };
const files = readdirSync(OUT).filter((f) => f.endsWith(".jpg"));
const sections = Object.keys(WORLD).filter((w) => files.some((f) => f.startsWith(`${w}-`))).map((w) => {
  const mine = files.filter((f) => f.startsWith(`${w}-`)).sort((a, b) => (a.endsWith("opening.jpg") ? -1 : b.endsWith("opening.jpg") ? 1 : a.localeCompare(b)));
  const items = mine.map((f) => {
    const kind = f.slice(w.length + 1, -4);
    if (kind === "opening") return `<figure class="wide"><img src="${f}" alt="${WORLD[w]}: the opening view" loading="lazy"><figcaption><b>The opening view</b></figcaption></figure>`;
    const [name, tris, what] = ABOUT[kind] ?? [kind.replace(/-/g, " "), null, "Four frames, 0.6 s apart."];
    return `<figure class="wide"><img src="${f}" alt="${name}, four frames" loading="lazy"><figcaption><b>${name}${tris ? ` · ${tris} triangles` : ""}</b>${what}</figcaption></figure>`;
  });
  return `<h2>${WORLD[w]}</h2>\n${items.join("\n")}`;
});
writeFileSync(`${OUT}/index.html`, `<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Critters Review</title>
<style>
:root { --bg: #f6f0e4; --paper: #fffaf0; --ink: #3a2c20; --soft: #6e5a48; --line: #e2d4bd; --wood: #a86b3c; color-scheme: light; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg: #1d1916; --paper: #27211c; --ink: #f1e6d4; --soft: #bfae98; --line: #3d342b; --wood: #d69762; color-scheme: dark; } }
:root[data-theme="dark"] { --bg: #1d1916; --paper: #27211c; --ink: #f1e6d4; --soft: #bfae98; --line: #3d342b; --wood: #d69762; color-scheme: dark; }
body { background: var(--bg); color: var(--ink); font: 16px/1.6 system-ui, sans-serif; margin: 0; }
.wrap { max-width: 1280px; margin: 0 auto; padding: 32px 16px 64px; }
h1, h2 { font-family: Georgia, serif; line-height: 1.15; }
h2 { margin-top: 44px; }
.lede { color: var(--soft); max-width: 72ch; }
figure { margin: 16px 0 0; background: var(--paper); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
figure img { display: block; width: 100%; height: auto; }
figcaption { padding: 10px 14px 12px; font-size: 14px; color: var(--soft); }
figcaption b { color: var(--ink); display: block; font-size: 15px; }
</style>
<div class="wrap">
<h1>Critters: life in every world</h1>
<p class="lede">The worlds' ambient creatures and drifting things (apps/game/src/v2/world/critters.ts, kit tools/blender/props_critters.py): each kind one instanced draw, posed in the vertex shader. Each world's opening view, then each kind close up, four frames 0.6 s apart. Made by scripts/critters-capture.mjs; their cost is in cost.txt.</p>
${sections.join("\n")}
</div>
`);
console.log("page", `${OUT}/index.html`);
