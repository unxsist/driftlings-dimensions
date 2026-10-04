/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { migrate } from "../src/db";
import { readMigrations } from "../src/adapters/nodeEnv";
import { sqliteDb } from "../src/adapters/sqlite";
import { flushMetrics } from "../src/metrics";
import { rollDay, rollUp } from "../src/rollup";
import { DAY_MS, dayOf } from "../src/telemetry";
import { T0, setup, type Harness } from "./helpers";

const INSTALL = "inst-aaaaaaaaaaaaaaaa";
const SESSION = "sess-aaaaaaaaaaaaaaaa";
const ENV = { device: "tablet", browser: "safari", renderer: "webgpu", preset: "high", lang: "nl", screen: "1024" };

/** A batch as the game sends it, its events at the harness clock (`dt` ms apart). */
function batch(h: Harness, events: unknown[], o: { install?: string; session?: string; skew?: number } = {}) {
  const now = h.clock.t + (o.skew ?? 0);
  const timed = events.map((e, k) => (e && typeof e === "object" ? { t: now - (events.length - k) * 1000, ...e } : e)) as Record<string, number>[];
  return { v: 1, install: o.install ?? INSTALL, session: o.session ?? SESSION, at: now, events: timed };
}
const send = (h: Harness, body: unknown, ip?: string) => h.call("POST", "/api/events", { raw: JSON.stringify(body), headers: { "content-type": "text/plain;charset=UTF-8" }, ip });

async function admin(h: Harness) {
  const a = await h.anon("10.9.9.9");
  await h.makeAdmin(a.player.id);
  return a.token;
}

describe("POST /api/events", () => {
  it("keeps a batch: install, session with its device, events, the funnel and hourly counts", async () => {
    const h = await setup();
    const r = await send(h, batch(h, [
      { k: "session" },
      { k: "env", ...ENV },
      { k: "page", page: "galaxy" },
      { k: "page", page: "play" },
      { k: "start", level: "c:first-steps" },
      { k: "restart", level: "c:first-steps", secs: 12 },
      { k: "finish", level: "c:first-steps", passed: true, stars: 3, secs: 95 },
      { k: "fps", fps: 58, preset: "high", page: "play" },
      { k: "fps", fps: 24, preset: "high", page: "play" },
      { k: "start", level: "u:7K3M9QXA" },
      { k: "quit", level: "u:7K3M9QXA", secs: 30 },
      { k: "leave", page: "play", secs: 140 },
    ]));
    expect(r.status).toBe(204);
    expect(await h.db.get("SELECT install, first_day, last_day FROM tm_installs")).toEqual({ install: INSTALL, first_day: dayOf(T0), last_day: dayOf(T0) });
    expect(await h.db.get("SELECT install, pages, device, browser, renderer, preset, lang, screen FROM tm_sessions")).toEqual({ install: INSTALL, pages: 2, ...ENV });
    expect((await h.db.all("SELECT kind FROM tm_events")).length).toBe(12);
    const progress = await h.db.all<{ level: string; finished_at: number | null; three_at: number | null }>("SELECT level, finished_at, three_at FROM tm_progress");
    expect(progress).toHaveLength(1);
    expect(progress[0]!.level).toBe("c:first-steps");
    expect(progress[0]!.three_at).not.toBeNull();
    const counts = Object.fromEntries((await h.db.all<{ metric: string; k: string; n: number }>("SELECT metric, k, n FROM stat_hourly")).map((r) => [`${r.metric} ${r.k}`.trim(), r.n]));
    expect(counts).toMatchObject({
      session: 1, "page galaxy": 1, "page play": 1, "mix device:tablet": 1, "mix lang:nl": 1, "fps high:55": 1, "fps high:20": 1,
      "start c:first-steps": 1, "restart c:first-steps": 1, "finish c:first-steps": 1, "pass c:first-steps": 1, "three c:first-steps": 1,
      "start community": 1, "quit community": 1,
    });
  });

  it("refuses a malformed batch, and drops events it doesn't expect", async () => {
    const h = await setup();
    expect((await send(h, { ...batch(h, []), v: 2 })).status).toBe(400);
    expect((await send(h, { ...batch(h, []), install: "short" })).status).toBe(400);
    expect((await send(h, { ...batch(h, []), session: "has spaces in it, oh no" })).status).toBe(400);
    expect((await send(h, { ...batch(h, []), at: "now" })).status).toBe(400);
    expect((await send(h, batch(h, Array.from({ length: 101 }, () => ({ k: "session" }))))).status).toBe(400);
    expect((await h.call("POST", "/api/events", { raw: "x".repeat(40_000), headers: { "content-type": "text/plain" } })).status).toBe(413);
    expect((await h.call("POST", "/api/events", { raw: "{nope", headers: { "content-type": "text/plain" } })).status).toBe(400);
    const r = await send(h, batch(h, [
      { k: "page", page: "galaxy" },
      { k: "page", page: "somewhere" },
      { k: "start", level: "c:no-such-level" },
      { k: "start", level: "../etc" },
      { k: "env", ...ENV, device: "fridge" },
      { k: "finish", level: "c:first-steps", passed: "yes", stars: 3, secs: 1 },
      { k: "mystery" },
      "not an object",
    ]));
    expect(r.status).toBe(204);
    expect(await h.db.all("SELECT kind, page FROM tm_events")).toEqual([{ kind: "page", page: "galaxy" }]);
  });

  it("puts events on the server's clock and drops very old ones", async () => {
    const h = await setup();
    // The client's clock runs an hour fast: its events land at the server's time.
    await send(h, batch(h, [{ k: "page", page: "menu" }], { skew: 3_600_000 }));
    const row = await h.db.get<{ at: number }>("SELECT at FROM tm_events");
    expect(Math.abs(row!.at - h.clock.t)).toBeLessThan(5000);
    // Three days old (a batch kept far too long): dropped.
    const old = batch(h, [{ k: "page", page: "menu" }]);
    old.events[0]!.t = old.at - 3 * DAY_MS;
    await send(h, old);
    expect((await h.db.all("SELECT * FROM tm_events")).length).toBe(1);
  });

  it("never lets another install take over a session", async () => {
    const h = await setup();
    await send(h, batch(h, [{ k: "page", page: "menu" }]));
    h.clock.t += 60_000;
    await send(h, batch(h, [{ k: "page", page: "galaxy" }], { install: "inst-bbbbbbbbbbbbbbbb" }));
    const s = await h.db.get<{ install: string; pages: number }>("SELECT install, pages FROM tm_sessions");
    expect(s).toEqual({ install: INSTALL, pages: 1 });
  });

  it("limits batches per address in memory, never in the database", async () => {
    const h = await setup();
    for (let k = 0; k < 60; k++) expect((await send(h, batch(h, [{ k: "page", page: "menu" }]), "10.1.1.1")).status).toBe(204);
    expect((await send(h, batch(h, [{ k: "page", page: "menu" }]), "10.1.1.1")).status).toBe(429);
    expect((await send(h, batch(h, [{ k: "page", page: "menu" }]), "10.1.1.2")).status).toBe(204);
    expect(await h.db.all("SELECT * FROM quotas WHERE key LIKE '%events%' OR key LIKE 'ip:%'")).toEqual([]);
    h.clock.t += 61_000;
    expect((await send(h, batch(h, [{ k: "page", page: "menu" }]), "10.1.1.1")).status).toBe(204);
  });

  it("isn't tied to an account, even when a token comes along", async () => {
    const h = await setup();
    const a = await h.anon();
    const r = await h.call("POST", "/api/events", { token: a.token, raw: JSON.stringify(batch(h, [{ k: "page", page: "hub" }])), headers: { "content-type": "text/plain" } });
    expect(r.status).toBe(204);
    const cols = (await h.db.all<{ name: string }>("SELECT name FROM pragma_table_info('tm_sessions') UNION SELECT name FROM pragma_table_info('tm_events') UNION SELECT name FROM pragma_table_info('tm_installs')")).map((c) => c.name);
    expect(cols.some((c) => /player|ip|agent/.test(c))).toBe(false);
    const stored = JSON.stringify(await h.db.all("SELECT * FROM tm_sessions")) + JSON.stringify(await h.db.all("SELECT * FROM tm_events"));
    expect(stored).not.toContain(a.player.id);
  });
});

describe("insights (admins)", () => {
  it("is for admins only", async () => {
    const h = await setup();
    const p = await h.anon();
    for (const part of ["players", "funnel", "mix", "community", "health"]) {
      expect((await h.call("GET", `/api/insights/${part}`)).status).toBe(401);
      expect((await h.call("GET", `/api/insights/${part}`, { token: p.token })).status).toBe(403);
    }
    const token = await admin(h);
    expect((await h.call("GET", "/api/insights/players?range=30d", { token })).json).toMatchObject({ range: "30d", bin: DAY_MS });
    expect((await h.call("GET", "/api/insights/players?range=24h", { token })).json.t).toHaveLength(24);
    expect((await h.call("GET", "/api/insights/players?range=forever", { token })).json.range).toBe("7d");
  });

  it("counts players: active, new and returning, sessions, and who came back the next day", async () => {
    const h = await setup();
    const token = await admin(h);
    const start = h.clock.t;
    // Day 0: three new installs. Day 1: one of them comes back, and a new one arrives.
    // (Minutes apart, so nothing lines up by accident.)
    for (const id of ["a", "b", "c"]) {
      await send(h, batch(h, [{ k: "session" }, { k: "page", page: "menu" }, { k: "leave", page: "menu", secs: 300 }], { install: `inst-${id.repeat(16)}`, session: `sess-${id.repeat(16)}` }));
      h.clock.t += 7 * 60_000 + 1234;
    }
    h.clock.t = start + DAY_MS;
    await send(h, batch(h, [{ k: "session" }, { k: "page", page: "galaxy" }], { install: `inst-${"a".repeat(16)}`, session: `sess-${"x".repeat(16)}` }));
    await send(h, batch(h, [{ k: "session" }, { k: "page", page: "galaxy" }], { install: `inst-${"d".repeat(16)}`, session: `sess-${"d".repeat(16)}` }));
    h.clock.t = start + 2 * DAY_MS;
    const r = (await h.call("GET", "/api/insights/players?range=7d", { token })).json;
    expect(r.kpi).toMatchObject({ active: 4, new: 4, returning: 0, sessions: 5, dau: 0, wau: 4, mau: 4 });
    expect(r.series.active.slice(-3)).toEqual([3, 2, 0]);
    expect(r.series.new.slice(-3)).toEqual([3, 1, 0]);
    expect(r.series.returning.slice(-3)).toEqual([0, 1, 0]);
    // Of the three first seen on day 0, one was back on day 1; day 1's newcomer can be counted now too (not yet).
    expect(r.retention.d1).toBeCloseTo(1 / 4, 3);
    expect(r.retention.cohorts.map((c: any) => [c.size, c.d1])).toEqual([[3, 1 / 3], [1, 0]]);
    expect(r.kpi.medianSession).toBeGreaterThanOrEqual(0);
  });

  it("shows the funnel per campaign level, and the median time of a clear", async () => {
    const h = await setup();
    const token = await admin(h);
    const play = (id: string, events: Record<string, unknown>[]) => send(h, batch(h, events, { install: `inst-${id.repeat(16)}`, session: `sess-${id.repeat(16)}` }));
    await play("a", [{ k: "start", level: "c:first-steps" }, { k: "finish", level: "c:first-steps", passed: true, stars: 3, secs: 60 }]);
    await play("b", [{ k: "start", level: "c:first-steps" }, { k: "restart", level: "c:first-steps", secs: 20 }, { k: "finish", level: "c:first-steps", passed: true, stars: 1, secs: 100 }]);
    await play("c", [{ k: "start", level: "c:first-steps" }, { k: "quit", level: "c:first-steps", secs: 40 }]);
    await play("d", [{ k: "start", level: "c:mind-the-gap" }, { k: "finish", level: "c:mind-the-gap", passed: false, stars: 0, secs: 200 }]);
    const r = (await h.call("GET", "/api/insights/funnel?range=7d", { token })).json;
    const first = r.levels.find((l: any) => l.key === "c:first-steps");
    expect(first).toMatchObject({ world: "meadow", name: "First Steps", started: 3, finished: 2, three: 1, starts: 3, finishes: 2, passes: 2, quits: 1, restarts: 1, medianSecs: 80 });
    expect(r.levels.find((l: any) => l.key === "c:mind-the-gap")).toMatchObject({ started: 1, finished: 0, finishes: 1, passes: 0, medianSecs: null });
    expect(r.levels.map((l: any) => l.key)).toEqual(["c:first-steps", "c:mind-the-gap", "c:glimmer-mine"]);
  });

  it("shows the mix of devices and settings, and fps by preset", async () => {
    const h = await setup();
    const token = await admin(h);
    await send(h, batch(h, [{ k: "env", ...ENV }, { k: "fps", fps: 60, preset: "high", page: "play" }, { k: "fps", fps: 31, preset: "high", page: "play" }]));
    await send(h, batch(h, [{ k: "env", ...ENV, device: "desktop", browser: "chrome", renderer: "webgl", preset: "low" }, { k: "fps", fps: 12, preset: "low", page: "galaxy" }], { install: `inst-${"z".repeat(16)}`, session: `sess-${"z".repeat(16)}` }));
    const r = (await h.call("GET", "/api/insights/mix?range=24h", { token })).json;
    expect(r.sessions).toBe(2);
    expect(r.dims.renderer).toEqual(expect.arrayContaining([{ k: "webgpu", n: 1 }, { k: "webgl", n: 1 }]));
    expect(r.fps).toEqual([
      { preset: "high", samples: 2, buckets: { lt20: 0, 20: 0, 30: 1, 45: 0, 55: 1 } },
      { preset: "low", samples: 1, buckets: { lt20: 1, 20: 0, 30: 0, 45: 0, 55: 0 } },
    ]);
  });

  it("counts the community: runs submitted, verified and refused, plays, likes, reports", async () => {
    const h = await setup();
    const token = await admin(h);
    const a = await h.anon(), b = await h.anon();
    await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("first-steps", 3000, 8) });
    await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("first-steps", 3000, 2) });
    const bad = h.campaignRun("first-steps", 3000, 8);
    await h.call("POST", "/api/runs", { token: b.token, body: { ...bad, claimed: { ...bad.claimed, score: 1 } } });
    const isle = await h.publish(a.token);
    await h.call("POST", `/api/levels/${isle.code}/like`, { token: b.token });
    await h.call("POST", `/api/levels/${isle.code}/play`, { token: b.token, body: { cleared: true } });
    await h.call("POST", `/api/levels/${isle.code}/report`, { token: b.token, body: { reason: "spam" } });
    const r = (await h.call("GET", "/api/insights/community?range=7d", { token })).json;
    expect(r.totals).toMatchObject({ player: 3, run: 3, verified: 2, cleared: 1, best: 1, mismatch: 1, publish: 1, like: 1, play: 1, report: 1 });
    expect(r.series.run.at(-1)).toBe(3);
    expect(r.now).toMatchObject({ players: 3, islandsLive: 1, openReports: 1 });
  });

  it("shows the server's health: requests per route, latency, refusals and errors", async () => {
    const h = await setup();
    const token = await admin(h);
    await h.call("GET", "/api/health");
    h.clock.t += 3 * 60_000 + 777;
    await h.call("GET", "/api/health");
    h.clock.t += 21 * 60_000 + 55;
    await h.call("GET", "/api/levels/ZZZZZZZZ");
    await h.call("GET", "/api/nowhere");
    // A real fault (a table gone missing) is a 500, noted with where it happened.
    const p = await h.anon();
    const isle = await h.publish(p.token);
    await h.db.exec("DROP TABLE likes");
    expect((await h.call("POST", `/api/levels/${isle.code}/like`, { token: p.token })).status).toBe(500);
    const r = (await h.call("GET", "/api/insights/health?range=24h", { token })).json;
    const health = r.routes.find((x: any) => x.route === "GET /api/health");
    expect(health).toMatchObject({ n: 2, n4: 0, n5: 0 });
    expect(health.p50).not.toBeNull();
    expect(r.routes.find((x: any) => x.route === "GET /api/levels/:code")).toMatchObject({ n: 1, n4: 1 });
    expect(r.routes.find((x: any) => x.route === "(not found)")).toMatchObject({ n: 1, n4: 1 });
    expect(r.routes.find((x: any) => x.route === "POST /api/levels/:code/like")).toMatchObject({ n5: 1 });
    expect(r.totals.n5).toBe(1);
    expect(r.series.n.reduce((a: number, x: number) => a + x, 0)).toBe(r.totals.n);
    expect(r.errors[0]).toMatchObject({ route: "POST /api/levels/:code/like", status: 500, code: "server_error" });
    expect(r.codes).toEqual(expect.arrayContaining([{ code: "not_found", n: 2 }]));
    expect(r.server).toMatchObject({ simVersion: "fake-1", rules: "fake", version: "dev", runtime: "test" });
    expect(r.db.bytes).toBeGreaterThan(0);
    // The week's view reads the hours the minutes were summed into.
    const week = (await h.call("GET", "/api/insights/health?range=7d", { token })).json;
    expect(week.totals.n).toBeGreaterThanOrEqual(r.totals.n);
  });
});

describe("roll-ups and keeping", () => {
  it("rolls days up for good, and forgets raw statistics after 90 days", async () => {
    const h = await setup();
    await send(h, batch(h, [{ k: "session" }, { k: "page", page: "menu" }]));
    const day = dayOf(h.clock.t);
    await rollDay(h.ctx, day);
    const daily = Object.fromEntries((await h.db.all<{ metric: string; k: string; n: number }>("SELECT metric, k, n FROM stat_daily WHERE day = ?", day)).map((r) => [`${r.metric} ${r.k}`.trim(), r.n]));
    expect(daily).toMatchObject({ dau: 1, new: 1, sessions: 1, wau: 1, mau: 1, "page menu": 1, session: 1 });

    // 91 days on: the raw rows go, the day's roll-up stays.
    h.clock.t += 91 * DAY_MS;
    await rollUp(h.ctx);
    for (const t of ["tm_events", "tm_sessions", "tm_installs", "stat_hourly"]) expect(await h.db.all(`SELECT * FROM ${t}`), t).toEqual([]);
    expect((await h.db.get<{ n: number }>("SELECT n FROM stat_daily WHERE metric = 'dau' AND day = ?", day))?.n).toBe(1);
  });

  it("rolls the last days again each time, and older days only once", async () => {
    const h = await setup();
    const first = await rollUp(h.ctx);
    expect(first.days).toBe(3);
    h.clock.t += 5 * DAY_MS;
    // Days not rolled since, and the last three again.
    expect((await rollUp(h.ctx)).days).toBe(5);
    expect((await rollUp(h.ctx)).days).toBe(3);
  });

  it("sums request minutes into hours", async () => {
    const h = await setup();
    await h.call("GET", "/api/health");
    await flushMetrics(h.ctx);
    await rollUp(h.ctx);
    expect(await h.db.get("SELECT route, n FROM api_hours")).toEqual({ route: "GET /api/health", n: 1 });
  });
});

describe("migration 0002", () => {
  it("adds its tables to a database with players and islands, leaves the old rows be, and fills the counters in", async () => {
    const db = sqliteDb(":memory:");
    const all = readMigrations();
    await migrate(db, all.filter((m) => m.name.startsWith("0001")));
    const t = T0 - 10 * DAY_MS;
    await db.batch([
      { sql: "INSERT INTO players (id, name, name_lc, created_at) VALUES ('p1', 'Moss', 'moss', ?), ('p2', 'Fern', 'fern', ?)", params: [t, t + 3_600_000] },
      { sql: "INSERT INTO levels (code, author_id, title, title_lc, world, spec, compiled, fingerprint, sim_version, author_replay, author_score, created_at, updated_at, published_at) VALUES ('AAAAAAAA', 'p1', 'Isle', 'isle', 'meadow', '{}', '{}', 'f', '1', 'r', 1, ?, ?, ?)", params: [t, t, t] },
      { sql: "INSERT INTO likes (player_id, level_code, created_at) VALUES ('p2', 'AAAAAAAA', ?)", params: [t + 7_200_000] },
      { sql: "INSERT INTO mod_actions (actor_id, action, target_kind, target, created_at) VALUES (NULL, 'auto_hide', 'level', 'AAAAAAAA', ?)", params: [t] },
    ]);
    const before = JSON.stringify([await db.all("SELECT * FROM players"), await db.all("SELECT * FROM levels"), await db.all("SELECT * FROM likes")]);
    expect(await migrate(db, all)).toEqual(all.filter((m) => !m.name.startsWith("0001")).map((m) => m.name));
    expect(JSON.stringify([await db.all("SELECT * FROM players"), await db.all("SELECT * FROM levels"), await db.all("SELECT * FROM likes")])).toBe(before);
    const counts = await db.all<{ metric: string; n: number }>("SELECT metric, SUM(n) AS n FROM stat_hourly GROUP BY metric ORDER BY metric");
    expect(counts).toEqual([{ metric: "hide", n: 1 }, { metric: "like", n: 1 }, { metric: "player", n: 2 }, { metric: "publish", n: 1 }]);
    // Running it again changes nothing (it's recorded as applied).
    expect(await migrate(db, all)).toEqual([]);
  });
});
