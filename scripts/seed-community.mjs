// Seed a local community API with real-looking islands, for the hub and its screenshots:
//   pnpm dev:api                         (the API, in one terminal)
//   cd apps/game && npx vite             (the game, for the thumbnails)
//   pnpm seed:community                  (this, through tsx so it can use the game's TS)
//
// It makes a few anonymous players with cozy names, publishes campaign levels under new titles
// (each with its verified clear: the level's reference solution, as scripts/api-smoke.mjs does),
// renders a thumbnail per island in headless Chrome, and adds plays, likes, ranked runs (on the
// islands and across the campaign, for the leaderboards), two featured islands and one reported
// (hidden) island for the moderation page. `pnpm seed:insights` adds play statistics on top.
//
// Re-running is safe: players are remembered in seed-community.json beside the database, and
// islands whose title is already live are reused rather than published again.
//
// Environment:
//   API_URL    the API (default http://localhost:8787)
//   GAME_URL   the game's dev server, for thumbnails (default http://localhost:5173)
//   DB_PATH    the server's database (as the server reads it; default apps/api/data/…). Used to
//              make the seed's moderator an admin and to keep the seed's state beside it.
//   NO_SHOTS=1 skip the thumbnails.
//
// Limits: the API allows 20 new players an hour and 20 islands a day per address, and 5 islands
// a day per player. A full seed uses 7 players and 11 islands. If you hit a limit, wait, or start
// the API on a fresh database (DB_PATH=data/seed.sqlite pnpm dev:api, and the same DB_PATH here).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const API = (process.env.API_URL || "http://localhost:8787").replace(/\/+$/, "");
const GAME = (process.env.GAME_URL || "http://localhost:5173").replace(/\/+$/, "");
const root = fileURLToPath(new URL("..", import.meta.url));
const apiDir = join(root, "apps/api");
const dbPath = process.env.DB_PATH ? (isAbsolute(process.env.DB_PATH) ? process.env.DB_PATH : join(apiDir, process.env.DB_PATH)) : join(apiDir, "data/driftlings.sqlite");
const stateFile = join(dirname(dbPath), "seed-community.json");
const shotDir = join(dirname(dbPath), "seed-thumbs");

/* ------------------------------------------------------------------ the islands */

/** Who's who: authors, players and a moderator. */
const PEOPLE = {
  bramble: "Bramble Weaver",
  juniper: "Juniper Moss",
  pip: "Pip Lanternfoot",
  clover: "Clover Drift",
  wren: "Wren Thistle",
  sorrel: "Sorrel Puddlejump",
  hazel: "Warden Hazel",
};
const FANS = ["clover", "wren", "sorrel"];

/**
 * The islands: a campaign file as the spec, a new title and blurb, its author, who likes it,
 * and who played it (`clear` cleared it, `fail` didn't). Five or more plays give a difficulty.
 */
const ISLANDS = [
  { file: "first-steps", title: "Buttercup Landing", by: "bramble", about: "A gentle first stroll: one fork, one home, lots of buttercups.", likes: ["clover", "wren", "sorrel", "juniper", "pip"], clear: ["clover", "wren", "sorrel", "juniper", "pip"], fail: [], runs: true },
  { file: "mind-the-gap", title: "Hop Across the Hollow", by: "juniper", about: "There's a gap in the path. Somebody will have to build their way over it.", likes: ["clover", "wren", "bramble"], clear: ["clover", "wren", "sorrel", "bramble"], fail: ["pip"], runs: true },
  { file: "brookside-stroll", title: "Willow Brook Wander", by: "pip", about: "Follow the brook downstream, and mind the stepping stones.", likes: ["sorrel", "bramble"], clear: ["sorrel", "bramble"], fail: ["clover", "wren", "juniper"] },
  { file: "glimmer-mine", title: "Glowstone Galleries", by: "bramble", about: "Deep under the crystal hill, the Driftlings dig for the way home. Bring a lamp.", likes: ["clover", "wren", "sorrel", "juniper"], clear: ["clover"], fail: ["wren", "sorrel", "juniper", "pip"], runs: true },
  { file: "updraft-steps", title: "Breezy Kite Steps", by: "juniper", about: "Let the warm wind carry you up the cloud stairs.", likes: ["pip", "wren", "sorrel", "clover", "bramble"], clear: ["pip", "wren", "sorrel", "clover"], fail: ["bramble"], runs: true },
  { file: "lantern-glade", title: "Toadstool Lanterns", by: "pip", about: "Little lights between the mushrooms show the way after dusk.", likes: ["bramble", "juniper"], clear: ["bramble", "juniper", "clover"], fail: ["wren", "sorrel"] },
  { file: "three-hollows", title: "Three Mossy Dells", by: "bramble", about: "Three dells, three choices. Only one of them leads home.", likes: ["wren"], clear: ["wren", "clover"], fail: [] },
  { file: "geode-deeps", title: "Amethyst Underhill", by: "juniper", about: "The geode cave hums. Can you find the crack that leads out?", likes: ["clover", "pip", "sorrel"], clear: ["pip"], fail: ["clover", "sorrel", "wren", "bramble"] },
  { file: "temple-of-winds", title: "Whistling Sky Temple", by: "pip", about: "Pillars in the clouds, wind in your ears. A proper climb.", likes: ["bramble", "clover", "wren", "sorrel", "juniper"], clear: ["bramble", "clover", "juniper"], fail: ["wren", "sorrel"], runs: true },
  { file: "moonlit-spires", title: "Moonshroom Spires", by: "bramble", about: "Tall glowing caps under a big round moon.", likes: [], clear: [], fail: [] },
  // Reported three times, so it hides and waits on the moderation page.
  { file: "garden-gate", title: "Bramble Maze Mischief", by: "juniper", about: "A twisty hedge garden (it might be a little too twisty).", likes: [], clear: [], fail: [], reported: true },
];
const FEATURED = ["Buttercup Landing", "Whistling Sky Temple"];

/* ------------------------------------------------------------------ plumbing */

let step = 0;
function die(what, extra) {
  console.error(`✗ ${what}`);
  if (extra !== undefined) console.error(typeof extra === "string" ? extra : JSON.stringify(extra, null, 2));
  process.exit(1);
}

/** Call the API; returns [status, json]. */
async function call(method, path, { token, body, raw, type } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  if (type) headers["content-type"] = type;
  const res = await fetch(`${API}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : raw });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.status === 429) die(`${method} ${path}: rate limited (${json?.message ?? ""}). Wait, or seed a fresh database (see the top of this script).`);
  return [res.status, json ?? text];
}
async function must(method, path, opts, ...ok) {
  const [status, json] = await call(method, path, opts);
  if (!(ok.length ? ok : [200, 201]).includes(status)) die(`${method} ${path} → ${status}`, json);
  step++;
  return json;
}

const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { api: API, players: {} };
const saveState = () => {
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(state, null, 2));
};

/* ------------------------------------------------------------------ go */

let health;
try {
  [, health] = await call("GET", "/api/health");
} catch (e) {
  die(`No API at ${API} (${e.cause?.code ?? e.message}). Start it with: pnpm dev:api`);
}
if (health?.rules !== "pathsim") die(`The API runs "${health?.rules}" rules; seeding needs the real ones (GAME_RULES=real).`);
console.log(`API ${API}: sim ${health.simVersion}`);

const { realGameRules, solutionRun } = await import("../apps/api/src/gameRules.ts");
const { campaignFromDisk } = await import("../apps/api/src/adapters/nodeEnv.ts");
const { parseSpec, compile, runPlan } = await import("../packages/levels3/src/index.ts");
const pathsim = await import("../packages/pathsim/src/index.ts");
const { encodeReplay, SIM_VERSION } = pathsim;
const rules = realGameRules(campaignFromDisk());
if (rules.simVersion !== health.simVersion) die(`this checkout's sim version (${rules.simVersion}) differs from the server's (${health.simVersion})`);
const specOf = (file) => parseSpec(campaignFromDisk().read(file));

// --- The people ---
const P = {};
for (const [key, name] of Object.entries(PEOPLE)) {
  let p = state.players[key];
  if (p) {
    const [status, me] = await call("GET", "/api/me", { token: p.token });
    if (status === 200) p = { ...p, id: me.player.id, name: me.player.name };
    else p = null;
  }
  if (!p) {
    const a = await must("POST", "/api/auth/anon", {});
    p = { token: a.token, id: a.player.id, name: a.player.name };
  }
  if (p.name !== name) {
    for (const want of [name, `${name} ${Math.floor(10 + Math.random() * 89)}`]) {
      const [status, r] = await call("PATCH", "/api/me", { token: p.token, body: { name: want } });
      if (status === 200) {
        p.name = r.player.name;
        break;
      }
    }
  }
  P[key] = p;
  state.players[key] = p;
  saveState();
}
console.log(`players: ${Object.values(P).map((p) => p.name).join(", ")}`);

// --- The moderator ---
const admin = spawnSync(join(apiDir, "node_modules/.bin/tsx"), ["src/admin.ts", P.hazel.id], { cwd: apiDir, encoding: "utf8", env: { ...process.env, DB_PATH: dbPath } });
if (admin.status === 0) console.log(`  ${admin.stdout.trim()}`);
else console.warn(`  (couldn't make ${P.hazel.name} a moderator: ${(admin.stderr || admin.stdout).trim().split("\n")[0]}. Featuring and the hidden island are skipped.)`);
const isAdmin = admin.status === 0;

// --- Thumbnails: a headless look at each island in the game ---
let browser = null;
async function thumbnail(file) {
  const out = join(shotDir, `${file}.webp`);
  if (existsSync(out)) return readFileSync(out);
  if (process.env.NO_SHOTS === "1") return null;
  if (!browser) {
    const { chromium } = await import("playwright-core");
    browser = await chromium.launch({
      executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      headless: true,
      args: ["--enable-unsafe-webgpu", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
    });
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  try {
    await page.goto(`${GAME}/play.html?file=${file}&nointro`, { waitUntil: "load" });
    await page.waitForFunction(() => !document.getElementById("loading"), null, { timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(6000);
    // Only the island: every overlay hidden.
    await page.evaluate(() => {
      for (const el of document.body.children) if (el.tagName !== "CANVAS") el.style.visibility = "hidden";
    });
    await page.waitForTimeout(400);
    mkdirSync(shotDir, { recursive: true });
    const png = join(shotDir, `${file}.png`);
    await page.screenshot({ path: png });
    const m = spawnSync("magick", [png, "-resize", "480x270^", "-gravity", "center", "-extent", "480x270", "-quality", "82", out], { encoding: "utf8" });
    if (m.status !== 0) {
      console.warn(`  (magick failed for ${file}: ${m.stderr.trim()}; using the PNG)`);
      const small = join(shotDir, `${file}-small.png`);
      spawnSync("sips", ["-z", "270", "480", png, "--out", small]);
      return readFileSync(small);
    }
    return readFileSync(out);
  } finally {
    await page.close();
  }
}

/**
 * A few different ranked runs of a level: its reference solution played at other release rates
 * (a rate change at tick 0, slipped in ahead of the plan), so the boards have different scores.
 */
function runsOf(spec, n) {
  const c = compile(spec);
  const out = [];
  const seen = new Set();
  const { PathSim } = pathsim;
  const step = PathSim.prototype.step;
  try {
    for (const rate of [null, 99, 80, 65, 50, 35, 20]) {
      if (out.length >= n) break;
      if (rate !== null) {
        PathSim.prototype.step = function () {
          if (this.tick === 0 && !this.__seedRate) {
            this.__seedRate = true;
            this.push({ tick: 0, kind: "rate", rate });
          }
          return step.call(this);
        };
      } else PathSim.prototype.step = step;
      let v, replay;
      try {
        const { inputs, sim } = runPlan(c, spec.solution ?? []);
        const all = rate === null ? inputs : [{ tick: 0, kind: "rate", rate }, ...inputs];
        replay = encodeReplay({ v: SIM_VERSION, seed: 1, ticks: sim.tick, inputs: all });
        v = rules.verify(c.level, rules.decodeReplay(replay, c.level));
      } catch {
        continue;
      }
      if (!v.passed || seen.has(v.score)) continue;
      seen.add(v.score);
      out.push({ replay, claimed: { saved: v.saved, score: v.score, ticks: v.ticks } });
    }
  } finally {
    PathSim.prototype.step = step;
  }
  return out;
}

// --- The islands ---
for (const isle of ISLANDS) {
  const author = P[isle.by];
  // Already there? (Its author sees it even when it's hidden.)
  const [, found] = await call("GET", `/api/levels?tab=mine`, { token: author.token });
  let card = found?.levels?.find((l) => l.title === isle.title);
  if (!card) {
    const spec = { ...specOf(isle.file), name: isle.title, meta: { author: author.name, about: isle.about } };
    const clear = solutionRun(rules, spec);
    const pub = await must("POST", "/api/levels", { token: author.token, body: { spec, replay: clear.replay, claimed: clear.claimed, simVersion: health.simVersion } });
    console.log(`+ ${isle.title} (${pub.code}) by ${author.name}`);
    card = (await must("GET", `/api/levels/${pub.code}`, { token: author.token })).level;
  } else console.log(`= ${isle.title} (${card.code})`);
  isle.code = card.code;

  if (!card.thumb) {
    const pic = await thumbnail(isle.file);
    if (pic) {
      const type = pic[0] === 0x89 ? "image/png" : "image/webp";
      await must("PUT", `/api/levels/${card.code}/thumb`, { token: author.token, raw: pic, type });
      console.log(`  picture ${pic.length >> 10} KB`);
    }
  }
  if (card.status && card.status !== "live") continue;

  for (const who of isle.likes) {
    const d = await must("GET", `/api/levels/${card.code}`, { token: P[who].token });
    if (!d.myLike) await must("POST", `/api/levels/${card.code}/like`, { token: P[who].token });
  }
  for (const who of isle.clear) await must("POST", `/api/levels/${card.code}/play`, { token: P[who].token, body: { cleared: true } });
  for (const who of isle.fail) await must("POST", `/api/levels/${card.code}/play`, { token: P[who].token, body: { cleared: false } });

  if (isle.runs) {
    const spec = { ...specOf(isle.file), name: isle.title };
    const runs = runsOf(spec, isle.clear.length);
    const fp = rules.compile(spec).fingerprint;
    for (const [k, who] of isle.clear.entries()) {
      const r = runs[k % Math.max(1, runs.length)];
      if (!r || who === isle.by) continue;
      await must("POST", "/api/runs", { token: P[who].token, body: { levelKey: `u:${card.code}`, replay: r.replay, claimed: r.claimed, simVersion: health.simVersion, fingerprint: fp } });
    }
  }

  if (isle.reported && isAdmin) {
    for (const who of FANS) await call("POST", `/api/levels/${card.code}/report`, { token: P[who].token, body: { reason: who === "wren" ? "broken" : "other", note: who === "clover" ? "I went round the hedge maze for ages and never found the way out." : "" } });
  }
}

// The campaign boards (each level's, and the overall and world boards made from them): the players
// got different distances into the campaign, and each level's runs differ in score.
{
  const reach = { bramble: 26, juniper: 22, pip: 18, clover: 14, wren: 10, sorrel: 6, hazel: 3 };
  let sent = 0;
  for (const [at, file] of rules.campaignKeys.entries()) {
    const spec = specOf(file);
    const camp = rules.campaignLevel(file);
    const players = Object.entries(reach).filter(([, n]) => at < n).map(([who]) => who);
    const runs = players.length ? runsOf(spec, players.length) : [];
    for (const [k, who] of players.entries()) {
      const r = runs[(k + at) % Math.max(1, runs.length)];
      if (!r) continue;
      const [status] = await call("POST", "/api/runs", { token: P[who].token, body: { levelKey: `c:${file}`, replay: r.replay, claimed: r.claimed, simVersion: health.simVersion, fingerprint: camp.fingerprint } });
      if (status === 200) sent++;
    }
  }
  console.log(`campaign boards: ${sent} ranked runs over ${rules.campaignKeys.length} levels`);
}

if (isAdmin) {
  for (const title of FEATURED) {
    const isle = ISLANDS.find((i) => i.title === title);
    if (isle?.code) await must("POST", `/api/mod/levels/${isle.code}`, { token: P.hazel.token, body: { action: "feature", note: "seed" } });
  }
  await must("POST", "/api/mod/recompute", { token: P.hazel.token });
}

await browser?.close();
console.log(`\nSeeded ${ISLANDS.length} islands with ${step} calls against ${API}.`);
console.log(`Moderator: ${P.hazel.name}. Use their token to see mod.html:\n  localStorage['driftlings.net.token'] = ${JSON.stringify(P.hazel.token)}`);
