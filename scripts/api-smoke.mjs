// End-to-end smoke test of the community API against a running server:
//   pnpm dev:api              (in one terminal)
//   pnpm smoke:api            (in another; runs this through tsx so it can use the game's TS)
// API_URL picks another server (default http://localhost:8787).
//
// The flow: anonymous player → me → rename → a verified campaign run → publish an island with
// its clear → picture → list and search → a second player likes, plays and runs it → the
// leaderboards and campaign boards → play statistics → the share page → three reports hide it →
// a moderator restores it from the queue → features it → the log → the owner's insights → the
// author removes it again (so the dev hub stays tidy).
//
// It works with either rule set the server reports at /api/health: "fake" (GAME_RULES=fake: fake
// replays) or "pathsim" (the real rules: the replay is the level's reference solution, made with
// apps/api/src/gameRules.ts). The moderator step runs the admin script on the server's database
// (apps/api/.env and DB_PATH apply as they do for the server).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const API = (process.env.API_URL || "http://localhost:8787").replace(/\/+$/, "");
const root = fileURLToPath(new URL("..", import.meta.url));
let step = 0;

function ok(cond, what, extra) {
  if (!cond) {
    console.error(`✗ ${what}`);
    if (extra !== undefined) console.error(typeof extra === "string" ? extra : JSON.stringify(extra, null, 2));
    process.exit(1);
  }
}

/** Call the API; `expect` is the status we want. */
async function call(method, path, { token, body, raw, type, expect = 200 } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  if (type) headers["content-type"] = type;
  const res = await fetch(`${API}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : raw, redirect: "manual" });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (res.status !== expect) {
    if (res.status === 429) console.error("Rate limited: the server allows 20 new players an hour per address and 20 islands a day. Wait, or use a fresh DB_PATH.");
    ok(false, `${method} ${path}: expected ${expect}, got ${res.status}`, json ?? text.slice(0, 400));
  }
  console.log(`✓ ${String(++step).padStart(2)} ${method} ${path} → ${res.status}`);
  return json ?? text;
}

// --- Is it up, and which rules does it run? ---
let health;
try {
  health = await call("GET", "/api/health");
} catch (e) {
  ok(false, `No API at ${API} (${e.cause?.code ?? e.message}). Start it with: pnpm dev:api`);
}
console.log(`  rules: ${health.rules}, sim ${health.simVersion}`);

/** A level to publish and a clear of it, plus a campaign run, under the server's rules. */
async function material() {
  if (health.rules === "fake") {
    const { fakeGame, fakeReplay, fakeScore, fakeSpec } = await import("../apps/api/src/fakeGame.ts");
    const game = fakeGame({ simVersion: health.simVersion });
    const runOf = (level, ticks, saved) => ({ replay: fakeReplay({ ticks, saved }), claimed: { saved, score: fakeScore(level, ticks, saved), ticks } });
    const spec = fakeSpec({ name: "Smoke Hollow", meta: { about: "Made by the smoke test." } });
    const camp = game.campaignLevel("first-steps");
    return {
      spec,
      clear: runOf(game.compile(spec).level, 2400, 8),
      other: runOf(game.compile(spec).level, 3000, 7),
      campaign: { file: "first-steps", fingerprint: camp.fingerprint, ...runOf(camp.level, 2600, 8) },
    };
  }
  // The real rules: the campaign's first level and its reference solution.
  const { realGameRules, solutionRun } = await import("../apps/api/src/gameRules.ts");
  const { campaignFromDisk } = await import("../apps/api/src/adapters/nodeEnv.ts");
  const { parseSpec } = await import("../packages/levels3/src/index.ts");
  const rules = realGameRules(campaignFromDisk());
  ok(rules.simVersion === health.simVersion, `this checkout's sim version (${rules.simVersion}) differs from the server's (${health.simVersion})`);
  const file = rules.campaignKeys[0];
  const spec = { ...parseSpec(campaignFromDisk().read(file)), name: "Smoke Hollow", meta: { about: "Made by the smoke test." } };
  const clear = solutionRun(rules, spec);
  return { spec, clear, other: clear, campaign: { file, fingerprint: rules.campaignLevel(file).fingerprint, ...solutionRun(rules, parseSpec(campaignFromDisk().read(file))) } };
}
const m = await material();

// --- An anonymous player ---
const a = await call("POST", "/api/auth/anon", { expect: 201 });
ok(a.token && a.player?.name, "anon gives a token and a name", a);
console.log(`  hello, ${a.player.name}`);
const me = await call("GET", "/api/me", { token: a.token });
ok(me.player.id === a.player.id, "me is me", me);
await call("GET", "/api/auth/providers");
const newName = `Smoke Tester ${Math.floor(1000 + Math.random() * 9000)}`;
const renamed = await call("PATCH", "/api/me", { token: a.token, body: { name: newName } });
ok(renamed.player.name === newName, "renamed", renamed);

// --- A verified campaign run ---
const run = await call("POST", "/api/runs", {
  token: a.token,
  body: { levelKey: `c:${m.campaign.file}`, replay: m.campaign.replay, claimed: m.campaign.claimed, simVersion: health.simVersion, fingerprint: m.campaign.fingerprint },
});
ok(run.passed && run.rank >= 1, "the campaign run is ranked", run);
const lied = await call("POST", "/api/runs", {
  token: a.token,
  body: { levelKey: `c:${m.campaign.file}`, replay: m.campaign.replay, claimed: { ...m.campaign.claimed, score: m.campaign.claimed.score + 1 }, simVersion: health.simVersion, fingerprint: m.campaign.fingerprint },
  expect: 409,
});
ok(lied.error === "score_mismatch", "a wrong claim is refused", lied);

// --- Publish an island ---
const pub = await call("POST", "/api/levels", { token: a.token, body: { spec: m.spec, replay: m.clear.replay, claimed: m.clear.claimed, simVersion: health.simVersion }, expect: 201 });
const code = pub.code;
console.log(`  published ${code} (${pub.url})`);
const png = readFileSync(`${root}apps/game/public/favicon.png`, { flag: "r" });
const thumb = await call("PUT", `/api/levels/${code}/thumb`, { token: a.token, raw: png, type: "image/png" });
const pic = await fetch(`${API}${thumb.thumb}`);
ok(pic.ok && pic.headers.get("cache-control")?.includes("immutable"), "the picture is served immutable");

// --- Browse ---
const list = await call("GET", "/api/levels?tab=new");
ok(list.levels.some((l) => l.code === code), "the island is listed", list.levels.slice(0, 3));
const found = await call("GET", `/api/levels?q=${encodeURIComponent("smoke hollow")}`);
ok(found.levels.some((l) => l.code === code), "search finds it");
const detail = await call("GET", `/api/levels/${code}`);
ok(detail.fingerprint === pub.fingerprint && detail.level.author.name === newName, "the detail matches", detail.level);

// --- A second player likes, plays and runs it ---
const b = await call("POST", "/api/auth/anon", { expect: 201 });
const like = await call("POST", `/api/levels/${code}/like`, { token: b.token });
ok(like.liked && like.likes === 1, "liked", like);
await call("POST", `/api/levels/${code}/play`, { token: b.token, body: { cleared: false } });
const bRun = await call("POST", "/api/runs", { token: b.token, body: { levelKey: `u:${code}`, replay: m.other.replay, claimed: m.other.claimed, simVersion: health.simVersion, fingerprint: pub.fingerprint } });
ok(bRun.passed, "the second player's run counts", bRun);
const board = await call("GET", `/api/leaderboard/u:${code}?around=me`, { token: b.token });
ok(board.total === 2 && board.me && board.around.length === 2, "the island's board has both players", board);
await call("GET", `/api/leaderboard/c:${m.campaign.file}?limit=5`);
await call("GET", `/api/replays/u:${code}/${a.player.id}`);

// --- The campaign boards ---
const boards = await call("GET", "/api/standings", { token: a.token });
const mine = boards.levels.find((l) => l.key === `c:${m.campaign.file}`);
ok(mine?.me?.rank >= 1 && boards.overall.me?.rank >= 1, "the campaign boards know the first player's places", { level: mine, overall: boards.overall });
const overall = await call("GET", "/api/standings/overall?around=me", { token: a.token });
ok(overall.me && overall.me.stars >= 1 && overall.around?.length >= 1, "the overall board ranks by stars", overall.me);
await call("GET", `/api/standings/world/${mine.world}`);
await call("GET", "/api/standings/world/nowhere", { expect: 404 });

// --- Anonymous play statistics (as a beacon would send them) ---
const now = Date.now();
const batch = { v: 1, install: "smoke-install-0000000", session: `smoke-session-${now}`, at: now, events: [{ k: "session", t: now - 3000 }, { k: "page", t: now - 2000, page: "galaxy" }, { k: "start", t: now - 1000, level: `c:${m.campaign.file}` }] };
await call("POST", "/api/events", { raw: JSON.stringify(batch), type: "text/plain;charset=UTF-8", expect: 204 });
await call("POST", "/api/events", { raw: JSON.stringify({ ...batch, v: 9 }), type: "text/plain;charset=UTF-8", expect: 400 });
await call("GET", "/api/insights/players", { token: b.token, expect: 403 });

// --- The share page ---
const page = await call("GET", `/l/${code}`);
ok(page.includes('property="og:title"') && page.includes(`play.html?ugc=${code}`), "the share page unfurls and redirects");

// --- Three reports hide it ---
const reporters = [b, await call("POST", "/api/auth/anon", { expect: 201 }), await call("POST", "/api/auth/anon", { expect: 201 })];
let hidden = false;
for (const r of reporters) hidden = (await call("POST", `/api/levels/${code}/report`, { token: r.token, body: { reason: "other", note: "smoke test" }, expect: 201 })).hidden;
ok(hidden, "three reports hide the island");
await call("GET", `/api/levels/${code}`, { expect: 404 });
const own = await call("GET", `/api/levels/${code}`, { token: a.token });
ok(own.level.status === "hidden", "its author still sees it, hidden", own.level);

// --- Moderation ---
const admin = spawnSync(`${root}apps/api/node_modules/.bin/tsx`, ["apps/api/src/admin.ts", a.player.id], { cwd: root, encoding: "utf8" });
ok(admin.status === 0, "the admin script promotes the author", admin.stderr || admin.stdout);
console.log(`  ${admin.stdout.trim()}`);
const queue = await call("GET", "/api/mod/queue", { token: a.token });
const queued = queue.levels.find((l) => l.code === code);
ok(queued && queued.reports.length === 3, "the island is in the queue with its reports", queued);
await call("POST", `/api/mod/levels/${code}`, { token: a.token, body: { action: "restore", note: "smoke test" } });
await call("GET", `/api/levels/${code}`);
await call("POST", `/api/mod/levels/${code}`, { token: a.token, body: { action: "feature" } });
const featured = await call("GET", "/api/levels?tab=featured");
ok(featured.levels.some((l) => l.code === code), "featured");
await call("POST", "/api/mod/recompute", { token: a.token });
const log = await call("GET", "/api/mod/actions?limit=10", { token: a.token });
ok(log.actions.some((x) => x.action === "auto_hide" && x.target === code), "the log has the automatic hide", log.actions);

// --- The owner's insights ---
const players = await call("GET", "/api/insights/players?range=24h", { token: a.token });
ok(players.kpi.active >= 1 && players.t.length === 24, "the insights count the smoke test's install", players.kpi);
const funnel = await call("GET", "/api/insights/funnel?range=24h", { token: a.token });
ok(funnel.levels.find((l) => l.key === `c:${m.campaign.file}`)?.starts >= 1, "the funnel has the level start", funnel.levels[0]);
await call("GET", "/api/insights/mix?range=7d", { token: a.token });
const community = await call("GET", "/api/insights/community?range=24h", { token: a.token });
ok(community.totals.run >= 1 && community.totals.like >= 1, "the community counters moved", community.totals);
const health2 = await call("GET", "/api/insights/health?range=24h", { token: a.token });
ok(health2.routes.some((r) => r.route === "POST /api/events"), "request metrics know the events route", health2.routes.slice(0, 5));

// --- Tidy up ---
await call("DELETE", `/api/levels/${code}`, { token: a.token });
await call("GET", `/api/levels/${code}`, { token: b.token, expect: 404 });
await call("POST", "/api/auth/logout", { token: a.token });
await call("GET", "/api/me", { token: a.token, expect: 401 });
console.log(`\nAll good: ${step} calls against ${API} (${health.rules} rules).`);
