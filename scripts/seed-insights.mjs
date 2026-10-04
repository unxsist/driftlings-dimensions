// Seed the local community database with 90 days of believable play statistics and server
// metrics, for the owner's insights page (insights.html):
//   pnpm seed:insights            (through tsx, so it can use the server's TypeScript)
//
// It writes straight into the database (the server needn't run): installs that arrive day by day
// (more at weekends, and a spike when the game was shared a month ago) and come back less and less,
// sessions on desktops, tablets and small touch screens with their browsers, renderers, presets,
// languages and window widths, campaign levels started, cleared and given up on (with a few levels
// that are clearly harder), frame-rate samples, community counters, and requests per route with
// their latencies and the odd error. Every event goes through the server's own statement builders
// (apps/api/src/telemetry.ts), so the tables agree, and every day is rolled up afterwards.
//
// It REPLACES all play statistics and request metrics in that database (never players, islands or
// runs). Deterministic: the same seed gives the same data.
//
// Environment:
//   DB_PATH   the server's database (as the server reads it; default apps/api/data/driftlings.sqlite)
//   DAYS      how many days back (default 90)
//   SEED      the random seed (default 7)
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const apiDir = join(root, "apps/api");
const dbPath = process.env.DB_PATH ? (isAbsolute(process.env.DB_PATH) ? process.env.DB_PATH : join(apiDir, process.env.DB_PATH)) : join(apiDir, "data/driftlings.sqlite");
process.env.DB_PATH = dbPath;
const DAYS = Number(process.env.DAYS || 90);

const { openDb, readMigrations } = await import("../apps/api/src/adapters/nodeEnv.ts");
const { migrate } = await import("../apps/api/src/db.ts");
const { batchStmts, fpsBucket } = await import("../apps/api/src/telemetry.ts");
const { countStmts, LATENCY_EDGES } = await import("../apps/api/src/metrics.ts");
const { rollDay, rollHours } = await import("../apps/api/src/rollup.ts");
const { CAMPAIGN3 } = await import("../packages/levels3/src/index.ts");

const db = openDb({ DB_PATH: dbPath });
await migrate(db, readMigrations());

/* ------------------------------------------------------------------ randomness */

let state = Number(process.env.SEED || 7) >>> 0;
/** mulberry32: a small seeded generator. */
const rnd = () => {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (weights) => {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  for (const [k, w] of Object.entries(weights)) if ((r -= w) <= 0) return k;
  return Object.keys(weights)[0];
};
const between = (a, b) => a + rnd() * (b - a);
const normal = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const id = (prefix) => `${prefix}${Array.from({ length: 22 }, () => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[Math.floor(rnd() * 62)]).join("")}`;

/* ------------------------------------------------------------------ the world */

const DAY = 86_400_000, HOUR = 3_600_000, MIN = 60_000;
const now = Date.now();
const today = Math.floor(now / DAY);
const start = today - DAYS + 1;
/** How hard each campaign level is (0 gentle … 1 a wall): a few stand out. */
const HARD = Object.fromEntries(CAMPAIGN3.map((f, k) => [f, 0.12 + k * 0.012]));
Object.assign(HARD, { "crumbling-crossing": 0.42, "knock-and-dig": 0.5, "geode-deeps": 0.55, "windward-spire": 0.62, "hollow-lanterns": 0.58, "cove-coral-crown": 0.66 });

/** New installs on a day: a slow climb, weekends busier, a spike when the game was shared. */
function arrivals(day) {
  const age = day - start;
  const weekday = new Date(day * DAY).getUTCDay();
  const weekend = weekday === 0 || weekday === 6 ? 1.45 : 1;
  const spike = Math.exp(-(((day - (today - 31)) / 2.2) ** 2)) * 60;
  return Math.max(1, Math.round((6 + age * 0.12) * weekend + spike + normal() * 2));
}

function envOf() {
  const device = pick({ desktop: 60, tablet: 30, touch: 10 });
  const browser = device === "desktop" ? pick({ chrome: 52, safari: 18, firefox: 14, edge: 14, opera: 2 }) : pick({ safari: 58, chrome: 34, samsung: 8 });
  const webgpu = browser === "firefox" ? rnd() < 0.15 : browser === "safari" ? rnd() < 0.7 : rnd() < 0.9;
  const renderer = webgpu ? "webgpu" : "webgl";
  const preset = !webgpu ? "low" : device === "desktop" ? pick({ ultra: 22, high: 58, medium: 14, custom: 6 }) : device === "tablet" ? pick({ high: 15, medium: 70, low: 15 }) : pick({ medium: 55, low: 45 });
  const lang = pick({ nl: 40, en: 34, de: 16, fr: 10 });
  const screen = device === "desktop" ? pick({ 1366: 34, 1920: 44, 2560: 14, 1024: 8 }) : device === "tablet" ? pick({ 1024: 55, 1366: 35, 768: 10 }) : pick({ 0: 85, 768: 15 });
  return { device, browser, renderer, preset, lang, screen: String(screen) };
}

/** Frames per second for a preset on a device (and a few that struggle). */
function fpsOf(env) {
  const base = { ultra: 66, high: 60, medium: 50, low: 38, custom: 55 }[env.preset] ?? 50;
  const dev = env.device === "desktop" ? 4 : env.device === "tablet" ? -6 : -12;
  const gl = env.renderer === "webgl" ? -8 : 0;
  return Math.max(6, Math.round(base + dev + gl + normal() * 9));
}

/* ------------------------------------------------------------------ installs, days, sessions */

const installs = [];
for (let day = start; day <= today; day++) {
  for (let n = arrivals(day); n > 0; n--) {
    const days = [day];
    // Coming back: likely the next day, less so later; the keen ones keep coming.
    const keen = rnd();
    for (let d = day + 1; d <= today; d++) {
      const gap = d - days[days.length - 1];
      const p = (d === day + 1 ? 0.36 : 0.16) * (0.45 + keen) * Math.exp(-(d - day) / 40) * (gap > 6 ? 0.5 : 1);
      if (rnd() < p) days.push(d);
    }
    installs.push({ id: id("seed-"), env: envOf(), days, progress: 0, keen });
  }
}

const batches = [];
let sessions = 0, events = 0;
for (const inst of installs) {
  for (const day of inst.days) {
    const count = rnd() < 0.18 ? 2 : 1;
    for (let s = 0; s < count; s++) {
      const evening = rnd() < 0.6;
      let t = day * DAY + Math.round((evening ? between(16, 22.5) : between(7, 16)) * HOUR + rnd() * HOUR);
      if (t > now - 5 * MIN) continue;
      const session = id("seed-");
      const ev = [{ kind: "session", at: t }, { kind: "env", at: t + 500, env: { ...inst.env, preset: inst.env.preset } }];
      // The menu, the galaxy, then some levels; now and then the community hub.
      const page = (p) => {
        ev.push({ kind: "page", at: t, page: p });
      };
      const fps = (p, minutes) => {
        for (let m = 0; m < Math.min(16, Math.floor(minutes * 2)); m++) ev.push({ kind: "fps", at: t - m * 30_000, fps: fpsOf(inst.env), preset: inst.env.preset, page: p });
      };
      page("menu");
      t += Math.round(between(15, 60) * 1000);
      page("galaxy");
      t += Math.round(between(10, 50) * 1000);
      fps("galaxy", 1);
      const levels = 1 + Math.floor(rnd() * (2 + inst.keen * 4));
      for (let k = 0; k < levels && inst.progress < CAMPAIGN3.length; k++) {
        const file = CAMPAIGN3[inst.progress];
        const level = `c:${file}`;
        const hard = HARD[file];
        page("play");
        ev.push({ kind: "start", at: t, level });
        let cleared = false;
        for (let attempt = 0; attempt < 6 && !cleared; attempt++) {
          const secs = Math.round(between(70, 200) * (1 + hard));
          t += secs * 1000 * (rnd() < 0.3 ? 0.5 : 1);
          if (rnd() < 0.08 + hard * 0.12) {
            ev.push({ kind: "quit", at: t, level, secs: Math.round(secs * between(0.2, 0.8)) });
            break;
          }
          if (rnd() < 0.25 + hard * 0.3) {
            ev.push({ kind: "restart", at: t, level, secs: Math.round(secs * between(0.2, 0.9)) });
            continue;
          }
          const passed = rnd() > hard * 0.85;
          const stars = passed ? (rnd() < 0.35 - hard * 0.3 ? 3 : rnd() < 0.5 ? 2 : 1) : 0;
          ev.push({ kind: "finish", at: t, level, passed, stars, secs });
          if (passed) cleared = true;
          else if (rnd() < 0.6) ev.push({ kind: "restart", at: t + 2000, level, secs });
        }
        fps("play", (t - ev[ev.length - 1].at) / MIN + 3);
        if (cleared) inst.progress++;
        else break;
        t += Math.round(between(10, 40) * 1000);
      }
      if (rnd() < 0.22) {
        page("hub");
        t += Math.round(between(30, 200) * 1000);
      }
      ev.push({ kind: "leave", at: t, page: "play", secs: 60 });
      const clean = ev.filter((e) => e.at <= now).map((e) => ({ ...e, at: Math.min(e.at, now) }));
      batches.push({ install: inst.id, session, events: clean, dropped: 0 });
      sessions++;
      events += clean.length;
    }
  }
}

/* ------------------------------------------------------------------ community and server counters */

const counts = new Map();
const count = (metric, at, n, k = "") => {
  if (n <= 0) return;
  const key = `${metric}\u0000${Math.floor(at / HOUR)}\u0000${k}`;
  counts.set(key, (counts.get(key) ?? 0) + n);
};
const activity = new Map();
for (const b of batches) for (const e of b.events) if (e.kind === "finish") activity.set(Math.floor(e.at / HOUR), (activity.get(Math.floor(e.at / HOUR)) ?? 0) + 1);
for (let h = start * 24; h <= Math.floor(now / HOUR); h++) {
  const at = h * HOUR;
  const a = activity.get(h) ?? 0;
  const runs = Math.round(a * between(0.5, 0.8));
  const refused = rnd() < 0.04 * runs ? 1 : 0;
  count("run", at, runs);
  count("verified", at, runs - refused);
  count("mismatch", at, refused);
  count("cleared", at, Math.round((runs - refused) * 0.82));
  count("best", at, Math.round(runs * 0.35));
  count("play", at, Math.round(a * between(0.05, 0.25)));
  count("like", at, rnd() < a * 0.03 ? 1 + Math.floor(rnd() * 2) : 0);
  count("player", at, Math.round(a * 0.2 * rnd()));
  if (rnd() < 0.012) count("publish", at, 1);
  if (rnd() < 0.002) count("report", at, 1);
  if (rnd() < 0.0005) count("hide", at, 1);
  if (rnd() < 0.0004) count("remove", at, 1);
  // Refusals by reason.
  count("err", at, Math.round(rnd() * a * 0.05), "not_found");
  if (rnd() < 0.05) count("err", at, 1, "rate_limited");
  if (refused) count("err", at, refused, "score_mismatch");
  if (rnd() < 0.02) count("err", at, 1, "sim_outdated");
}

/** Requests per route: how many per active hour, and their typical latency (ms). */
const ROUTES = [
  ["POST /api/events", 2.2, 3],
  ["GET /api/health", 1.4, 1.2],
  ["GET /api/leaderboard/:levelKey", 1.1, 6],
  ["POST /api/runs", 0.6, 38],
  ["GET /api/levels", 0.35, 9],
  ["GET /api/levels/:code", 0.3, 5],
  ["GET /api/thumbs/:key", 0.5, 2.5],
  ["GET /api/standings", 0.12, 14],
  ["GET /api/standings/overall", 0.08, 9],
  ["GET /api/me", 0.25, 2],
  ["POST /api/auth/anon", 0.05, 4],
  ["POST /api/levels/:code/play", 0.06, 6],
  ["POST /api/levels/:code/like", 0.02, 7],
  ["POST /api/levels", 0.004, 160],
  ["GET /l/:code", 0.02, 4],
  ["OPTIONS (preflight)", 0.4, 0.8],
];
const minuteRows = [], hourRows = [];
const bucketsOf = (n, typical) => {
  const h = new Array(LATENCY_EDGES.length + 1).fill(0);
  let ms = 0;
  for (let k = 0; k < n; k++) {
    const v = Math.max(0.3, typical * Math.exp(normal() * 0.55) * (rnd() < 0.02 ? 6 : 1));
    ms += v;
    let b = LATENCY_EDGES.findIndex((e) => v < e);
    if (b < 0) b = LATENCY_EDGES.length;
    h[b]++;
  }
  return { h, ms };
};
for (let h = start * 24; h <= Math.floor(now / HOUR); h++) {
  const a = (activity.get(h) ?? 0) + 2;
  const recent = now - h * HOUR < 48 * HOUR;
  for (const [route, per, typical] of ROUTES) {
    const total = Math.round(a * per * 6 * between(0.7, 1.3));
    if (!total) continue;
    if (recent) {
      // Spread over the hour's minutes (the page reads minutes for the last day).
      const perMin = new Array(60).fill(0);
      for (let k = 0; k < total; k++) perMin[Math.floor(rnd() * 60)]++;
      perMin.forEach((n, m) => {
        if (!n) return;
        const { h: hist, ms } = bucketsOf(n, typical);
        const n4 = route.startsWith("GET /api/levels/:code") ? Math.round(n * 0.03) : route === "POST /api/runs" ? Math.round(n * 0.05 * rnd()) : 0;
        const n5 = rnd() < 0.0015 ? 1 : 0;
        minuteRows.push([h * 60 + m, route, n, n4, n5, ms, ...hist]);
      });
    } else {
      const { h: hist, ms } = bucketsOf(total, typical);
      const n4 = route.startsWith("GET /api/levels/:code") ? Math.round(total * 0.03) : route === "POST /api/runs" ? Math.round(total * 0.04) : 0;
      const n5 = rnd() < 0.01 ? 1 : 0;
      hourRows.push([h, route, total, n4, n5, ms, ...hist]);
    }
  }
}

/* ------------------------------------------------------------------ write */

console.log(`database ${dbPath}`);
console.log(`replacing play statistics and request metrics: ${installs.length} installs, ${sessions} sessions, ${events} events over ${DAYS} days`);
await db.exec(`
  DELETE FROM tm_events; DELETE FROM tm_sessions; DELETE FROM tm_installs; DELETE FROM tm_progress;
  DELETE FROM stat_hourly; DELETE FROM stat_daily; DELETE FROM api_minutes; DELETE FROM api_hours; DELETE FROM api_errors;`);
let stmts = [];
const flush = async () => {
  if (stmts.length) await db.batch(stmts);
  stmts = [];
};
for (const b of batches) {
  stmts.push(...batchStmts(b));
  if (stmts.length > 2000) await flush();
}
stmts.push(...countStmts(counts));
const H = Array.from({ length: LATENCY_EDGES.length + 1 }, (_, k) => `h${k}`);
for (const r of minuteRows) stmts.push({ sql: `INSERT INTO api_minutes (minute, route, n, n4, n5, ms, ${H.join(", ")}) VALUES (${r.map(() => "?").join(", ")})`, params: r });
for (const r of hourRows) stmts.push({ sql: `INSERT INTO api_hours (hour, route, n, n4, n5, ms, ${H.join(", ")}) VALUES (${r.map(() => "?").join(", ")})`, params: r });
const errors = [
  [now - 26 * HOUR, "POST /api/runs", 500, "server_error", "Error: database is locked\n    at StatementSync.run (node:sqlite)\n    at run (src/adapters/sqlite.ts:23:52)"],
  [now - 3 * DAY, "PUT /api/levels/:code/thumb", 500, "server_error", "Error: ENOSPC: no space left on device, write\n    at fsBlobs.put (src/adapters/fsBlobs.ts:18:11)"],
  [now - 9 * DAY, "POST /api/auth/oauth/:provider", 502, "provider_failed", "Google said no to the code exchange (invalid_grant)."],
];
for (const e of errors) stmts.push({ sql: "INSERT INTO api_errors (at, route, status, code, message) VALUES (?, ?, ?, ?, ?)", params: e });
await flush();
await rollHours({ db, now: () => now });
const ctx = { db, now: () => now };
for (let d = start; d <= today; d++) await rollDay(ctx, d);
const n = async (t) => (await db.get(`SELECT COUNT(*) AS n FROM ${t}`)).n;
console.log(`wrote ${await n("tm_events")} events, ${await n("tm_sessions")} sessions, ${await n("stat_hourly")} hourly counts, ${await n("stat_daily")} daily roll-ups, ${await n("api_minutes")} request minutes, ${await n("api_hours")} request hours`);
console.log(`fps buckets in use: ${[...new Set(batches.flatMap((b) => b.events.filter((e) => e.kind === "fps").map((e) => fpsBucket(e.fps))))].join(", ")}`);
console.log("Open /insights.html as an admin (see pnpm --filter @driftlings/api admin <name>).");
db.close();
