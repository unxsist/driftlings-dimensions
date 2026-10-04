import {
  COMMUNITY_METRICS, FPS_BUCKETS, INSIGHT_RANGES, MIX_DIMENSIONS,
  type CommunityInsight, type CommunityMetric, type FpsBucket, type FunnelInsight, type FunnelLevel, type HealthInsight, type InsightBins,
  type InsightRange, type MixDimension, type MixInsight, type PlayersInsight, type RouteStat,
} from "@driftlings/net";
import type { Ctx } from "./context";
import type { Param } from "./db";
import { BUCKET_COLUMNS, flushMetrics, percentile } from "./metrics";
import { rollHours } from "./rollup";
import { boardLevels } from "./standings";
import { DAY_MS, HOUR_MS, dayOf, hourOf } from "./telemetry";

/**
 * The owner's insights, read from the indexed aggregates: counts by hour (`stat_hourly`), the
 * daily roll-ups (`stat_daily`), requests by minute and hour (`api_minutes`, `api_hours`), and,
 * for what can't be summed (distinct players, medians, return rates), the session and install
 * rows by their indexes. Every range is at most 90 days, as long as the raw rows are kept.
 */

const SPAN_DAYS: Record<InsightRange, number> = { "24h": 1, "7d": 7, "30d": 30, "90d": 90 };

export function rangeOf(raw: string | undefined): InsightRange {
  return (INSIGHT_RANGES as readonly string[]).includes(raw ?? "") ? (raw as InsightRange) : "7d";
}

/** The range's bins: hours for a day, else days (the last one is today, so far). */
export function binsOf(range: InsightRange, now: number): InsightBins {
  if (range === "24h") {
    const h = hourOf(now);
    const t = Array.from({ length: 24 }, (_, k) => (h - 23 + k) * HOUR_MS);
    return { range, from: t[0]!, to: now, bin: HOUR_MS, t };
  }
  const days = SPAN_DAYS[range], d = dayOf(now);
  const t = Array.from({ length: days }, (_, k) => (d - days + 1 + k) * DAY_MS);
  return { range, from: t[0]!, to: now, bin: DAY_MS, t };
}

/** Finer bins for the server's health: quarter hours for a day, hours for a week, six hours for a month, days beyond. */
export function healthBinsOf(range: InsightRange, now: number): InsightBins {
  const bin = range === "24h" ? 15 * 60_000 : range === "7d" ? HOUR_MS : range === "30d" ? 6 * HOUR_MS : DAY_MS;
  const count = Math.round((SPAN_DAYS[range] * DAY_MS) / bin);
  const last = Math.floor(now / bin);
  const t = Array.from({ length: count }, (_, k) => (last - count + 1 + k) * bin);
  return { range, from: t[0]!, to: now, bin, t };
}

/** Which bin a time falls in (-1 outside). */
const binAt = (b: InsightBins, at: number) => {
  const k = Math.floor((at - b.t[0]!) / b.bin);
  return k >= 0 && k < b.t.length ? k : -1;
};
const zeros = (b: InsightBins) => b.t.map(() => 0);

/** Hourly counts of some metrics in the range, by metric, hour and key. */
async function hourly(ctx: Ctx, b: InsightBins, metrics: string[]): Promise<{ metric: string; hour: number; k: string; n: number }[]> {
  return ctx.db.all(
    `SELECT metric, hour, k, SUM(n) AS n FROM stat_hourly WHERE metric IN (${metrics.map(() => "?").join(", ")}) AND hour >= ? GROUP BY metric, hour, k`,
    ...metrics, hourOf(b.from),
  );
}

/** Totals by key of a metric over the range. */
async function byKey(ctx: Ctx, b: InsightBins, metric: string): Promise<Map<string, number>> {
  const rows = await ctx.db.all<{ k: string; n: number }>("SELECT k, SUM(n) AS n FROM stat_hourly WHERE metric = ? AND hour >= ? GROUP BY k", metric, hourOf(b.from));
  return new Map(rows.map((r) => [r.k, r.n]));
}

const count = async (ctx: Ctx, q: string, ...p: Param[]) => (await ctx.db.get<{ n: number }>(q, ...p))?.n ?? 0;

const medianOf = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/* ------------------------------------------------------------------ players */

export async function playersInsight(ctx: Ctx, range: InsightRange): Promise<PlayersInsight> {
  const now = ctx.now();
  const b = binsOf(range, now);
  const active = await count(ctx, "SELECT COUNT(DISTINCT install) AS n FROM tm_sessions WHERE last_at >= ?", b.from);
  const fresh = await count(ctx, "SELECT COUNT(*) AS n FROM tm_installs WHERE first_at >= ?", b.from);
  const sessions = await count(ctx, "SELECT COUNT(*) AS n FROM tm_sessions WHERE started_at >= ?", b.from);
  let medianSession: number | null = null;
  if (sessions) {
    const mid = await ctx.db.all<{ d: number }>("SELECT last_at - started_at AS d FROM tm_sessions WHERE started_at >= ? ORDER BY d LIMIT ? OFFSET ?", b.from, 2 - (sessions % 2), (sessions - 1) >> 1);
    medianSession = Math.round(mid.reduce((a, r) => a + r.d, 0) / Math.max(1, mid.length) / 1000);
  }
  const within = (ms: number) => count(ctx, "SELECT COUNT(DISTINCT install) AS n FROM tm_sessions WHERE last_at >= ?", now - ms);

  const series = { active: zeros(b), new: zeros(b), returning: zeros(b), sessions: zeros(b) };
  const hourBins = b.bin === HOUR_MS;
  const actives = hourBins
    ? await ctx.db.all<{ at: number; n: number; s: number }>(`SELECT (started_at / ${HOUR_MS}) * ${HOUR_MS} AS at, COUNT(DISTINCT install) AS n, COUNT(*) AS s FROM tm_sessions WHERE started_at >= ? GROUP BY started_at / ${HOUR_MS}`, b.from)
    : await ctx.db.all<{ at: number; n: number; s: number }>(`SELECT day * ${DAY_MS} AS at, COUNT(DISTINCT install) AS n, COUNT(*) AS s FROM tm_sessions WHERE day >= ? GROUP BY day`, dayOf(b.from));
  for (const r of actives) {
    const k = binAt(b, r.at);
    if (k >= 0) {
      series.active[k]! += r.n;
      series.sessions[k]! += r.s;
    }
  }
  // (Numbers are bound as REAL: the bin is cast so the division rounds down.)
  const news = await ctx.db.all<{ at: number; n: number }>(
    "SELECT (first_at / CAST(?1 AS INTEGER)) * CAST(?1 AS INTEGER) AS at, COUNT(*) AS n FROM tm_installs WHERE first_at >= ?2 GROUP BY first_at / CAST(?1 AS INTEGER)",
    b.bin, b.from,
  );
  for (const r of news) {
    const k = binAt(b, r.at);
    if (k >= 0) series.new[k]! += r.n;
  }
  series.returning = series.active.map((a, k) => Math.max(0, a - series.new[k]!));

  const kpi: PlayersInsight["kpi"] = {
    active, new: fresh, returning: Math.max(0, active - fresh), sessions,
    sessionsPerDay: Math.round((sessions / SPAN_DAYS[range]) * 10) / 10,
    medianSession,
    dau: await within(DAY_MS), wau: await within(7 * DAY_MS), mau: await within(30 * DAY_MS),
  };

  let trend: PlayersInsight["trend"] = null;
  if (!hourBins) {
    const rows = await ctx.db.all<{ metric: string; day: number; n: number }>("SELECT metric, day, n FROM stat_daily WHERE metric IN ('wau', 'mau') AND day >= ? AND k = ''", dayOf(b.from));
    const wau = zeros(b), mau = zeros(b);
    for (const r of rows) {
      const k = binAt(b, r.day * DAY_MS);
      if (k >= 0) (r.metric === "wau" ? wau : mau)[k] = r.n;
    }
    // Today, as it stands (the roll-up may be a few minutes behind).
    wau[wau.length - 1] = kpi.wau;
    mau[mau.length - 1] = kpi.mau;
    trend = { t: b.t, wau, mau };
  }

  // Return rates over the cohorts of the last `days` days (at least two weeks, so day 7 means something).
  const days = Math.max(14, SPAN_DAYS[range]);
  const today = dayOf(now);
  const cohorts = await ctx.db.all<{ day: number; size: number; d1: number; d7: number }>(
    `SELECT i.first_day AS day, COUNT(*) AS size,
       SUM(EXISTS (SELECT 1 FROM tm_sessions s WHERE s.install = i.install AND s.day = i.first_day + 1)) AS d1,
       SUM(EXISTS (SELECT 1 FROM tm_sessions s WHERE s.install = i.install AND s.day = i.first_day + 7)) AS d7
     FROM tm_installs i WHERE i.first_day BETWEEN ? AND ? GROUP BY i.first_day ORDER BY i.first_day`,
    today - days, today,
  );
  const rate = (back: number, pick: (c: (typeof cohorts)[number]) => number) => {
    const done = cohorts.filter((c) => c.day <= today - back);
    const size = done.reduce((a, c) => a + c.size, 0);
    return size ? Math.round((done.reduce((a, c) => a + pick(c), 0) / size) * 1000) / 1000 : null;
  };
  return {
    ...b, kpi, series, trend,
    retention: {
      days,
      d1: rate(1, (c) => c.d1),
      d7: rate(7, (c) => c.d7),
      cohorts: cohorts.map((c) => ({ day: c.day, size: c.size, d1: c.day <= today - 1 ? c.d1 / c.size : null, d7: c.day <= today - 7 ? c.d7 / c.size : null })),
    },
  };
}

/* ------------------------------------------------------------------ the campaign funnel */

export async function funnelInsight(ctx: Ctx, range: InsightRange): Promise<FunnelInsight> {
  const b = binsOf(range, ctx.now());
  const cohort = await ctx.db.all<{ level: string; started: number; finished: number; three: number }>(
    "SELECT level, COUNT(*) AS started, COUNT(finished_at) AS finished, COUNT(three_at) AS three FROM tm_progress WHERE started_at >= ? GROUP BY level",
    b.from,
  );
  const byLevel = new Map(cohort.map((r) => [r.level, r]));
  const events = new Map<string, Record<string, number>>();
  for (const r of await hourly(ctx, b, ["start", "finish", "pass", "quit", "restart"])) {
    const e = events.get(r.k) ?? {};
    e[r.metric] = (e[r.metric] ?? 0) + r.n;
    events.set(r.k, e);
  }
  const times = new Map<string, number[]>();
  for (const r of await ctx.db.all<{ level: string; secs: number }>("SELECT level, secs FROM tm_events WHERE kind = 'finish' AND at >= ? AND passed = 1 AND level LIKE 'c:%'", b.from)) {
    times.set(r.level, [...(times.get(r.level) ?? []), r.secs]);
  }
  const ev = (k: string) => events.get(k) ?? {};
  const levels = boardLevels(ctx).map((l): FunnelLevel => {
    const c = byLevel.get(l.key), e = ev(l.key);
    return {
      key: l.key, world: l.world, name: l.name,
      started: c?.started ?? 0, finished: c?.finished ?? 0, three: c?.three ?? 0,
      starts: e.start ?? 0, finishes: e.finish ?? 0, passes: e.pass ?? 0, quits: e.quit ?? 0, restarts: e.restart ?? 0,
      medianSecs: medianOf(times.get(l.key) ?? []),
    };
  });
  const cm = ev("community");
  return { ...b, levels, community: { starts: cm.start ?? 0, finishes: cm.finish ?? 0, passes: cm.pass ?? 0, quits: cm.quit ?? 0, restarts: cm.restart ?? 0 } };
}

/* ------------------------------------------------------------------ the mix */

export async function mixInsight(ctx: Ctx, range: InsightRange): Promise<MixInsight> {
  const b = binsOf(range, ctx.now());
  const dims = Object.fromEntries(MIX_DIMENSIONS.map((d) => [d, [] as { k: string; n: number }[]])) as MixInsight["dims"];
  for (const [key, n] of await byKey(ctx, b, "mix")) {
    const at = key.indexOf(":");
    const dim = key.slice(0, at) as MixDimension;
    if (dims[dim]) dims[dim].push({ k: key.slice(at + 1), n });
  }
  for (const d of MIX_DIMENSIONS) dims[d].sort((x, y) => y.n - x.n);
  const fps = new Map<string, MixInsight["fps"][number]>();
  for (const [key, n] of await byKey(ctx, b, "fps")) {
    const [preset = "custom", bucket] = key.split(":");
    let f = fps.get(preset);
    if (!f) fps.set(preset, (f = { preset, samples: 0, buckets: Object.fromEntries(FPS_BUCKETS.map((x) => [x, 0])) as Record<FpsBucket, number> }));
    if ((FPS_BUCKETS as readonly string[]).includes(bucket ?? "")) f.buckets[bucket as FpsBucket] += n;
    f.samples += n;
  }
  const order = ["ultra", "high", "medium", "low", "custom"];
  return {
    ...b,
    sessions: dims.device.reduce((a, x) => a + x.n, 0),
    dims,
    fps: [...fps.values()].sort((x, y) => order.indexOf(x.preset) - order.indexOf(y.preset)),
  };
}

/* ------------------------------------------------------------------ the community */

export async function communityInsight(ctx: Ctx, range: InsightRange): Promise<CommunityInsight> {
  const b = binsOf(range, ctx.now());
  const series = Object.fromEntries(COMMUNITY_METRICS.map((m) => [m, zeros(b)])) as Record<CommunityMetric, number[]>;
  for (const r of await hourly(ctx, b, [...COMMUNITY_METRICS])) {
    const k = binAt(b, r.hour * HOUR_MS);
    if (k >= 0) series[r.metric as CommunityMetric][k]! += r.n;
  }
  const totals = Object.fromEntries(COMMUNITY_METRICS.map((m) => [m, series[m].reduce((a, x) => a + x, 0)])) as Record<CommunityMetric, number>;
  return {
    ...b, series, totals,
    now: {
      players: await count(ctx, "SELECT COUNT(*) AS n FROM players"),
      linked: await count(ctx, "SELECT COUNT(DISTINCT player_id) AS n FROM identities"),
      islandsLive: await count(ctx, "SELECT COUNT(*) AS n FROM levels WHERE status = 'live'"),
      islandsHidden: await count(ctx, "SELECT COUNT(*) AS n FROM levels WHERE status = 'hidden'"),
      openReports: await count(ctx, "SELECT COUNT(*) AS n FROM reports WHERE status = 'open'"),
      boardRuns: await count(ctx, "SELECT COUNT(*) AS n FROM best_scores"),
    },
  };
}

/* ------------------------------------------------------------------ the server */

/** Tables whose sizes the health card lists. */
const TABLES = ["players", "levels", "best_scores", "plays", "likes", "reports", "tm_events", "tm_sessions", "tm_installs", "stat_hourly", "stat_daily", "api_minutes", "api_hours"];

export async function healthInsight(ctx: Ctx, range: InsightRange): Promise<HealthInsight> {
  // What's in memory first, so the page shows up to this minute.
  await flushMetrics(ctx);
  const now = ctx.now();
  const b = healthBinsOf(range, now);
  const fine = range === "24h";
  const table = fine ? "api_minutes" : "api_hours";
  const unit = fine ? 60_000 : HOUR_MS;
  const col = fine ? "minute" : "hour";
  if (!fine) await rollHours(ctx);
  const sums = BUCKET_COLUMNS.map((h) => `SUM(${h}) AS ${h}`).join(", ");
  type Row = { n: number; n4: number; n5: number } & Record<string, number>;
  const hist = (r: Row) => BUCKET_COLUMNS.map((h) => r[h] ?? 0);
  const from = Math.floor(b.from / unit);
  // The bin index, in whole numbers (numbers are bound as REAL, so they're cast first).
  const binExpr = `(${col} * ${unit} - CAST(?1 AS INTEGER)) / CAST(?2 AS INTEGER)`;
  const rows = await ctx.db.all<Row & { at: number }>(
    `SELECT ${binExpr} AS at, SUM(n) AS n, SUM(n4) AS n4, SUM(n5) AS n5, ${sums} FROM ${table} WHERE ${col} >= ?3 GROUP BY ${binExpr}`,
    b.t[0]!, b.bin, from,
  );
  const series: HealthInsight["series"] = { n: zeros(b), n4: zeros(b), n5: zeros(b), p50: b.t.map(() => null), p95: b.t.map(() => null) };
  for (const r of rows) {
    const k = r.at;
    if (k < 0 || k >= b.t.length) continue;
    series.n[k] = r.n;
    series.n4[k] = r.n4;
    series.n5[k] = r.n5;
    series.p50[k] = percentile(hist(r), 0.5);
    series.p95[k] = percentile(hist(r), 0.95);
  }
  const routeRows = await ctx.db.all<Row & { route: string }>(`SELECT route, SUM(n) AS n, SUM(n4) AS n4, SUM(n5) AS n5, ${sums} FROM ${table} WHERE ${col} >= ? GROUP BY route ORDER BY SUM(n) DESC`, from);
  const routes: RouteStat[] = routeRows.map((r) => ({ route: r.route, n: r.n, n4: r.n4, n5: r.n5, p50: percentile(hist(r), 0.5), p95: percentile(hist(r), 0.95) }));
  const all = BUCKET_COLUMNS.map((h) => routeRows.reduce((a, r) => a + (r[h] ?? 0), 0));
  const totals = { n: routes.reduce((a, r) => a + r.n, 0), n4: routes.reduce((a, r) => a + r.n4, 0), n5: routes.reduce((a, r) => a + r.n5, 0), p50: percentile(all, 0.5), p95: percentile(all, 0.95) };

  const size = await ctx.db.get<{ bytes: number; free: number }>("SELECT p.page_count * s.page_size AS bytes, f.freelist_count * s.page_size AS free FROM pragma_page_count() p, pragma_page_size() s, pragma_freelist_count() f");
  const tables: { name: string; rows: number }[] = [];
  for (const name of TABLES) tables.push({ name, rows: await count(ctx, `SELECT COUNT(*) AS n FROM ${name}`).catch(() => -1) });
  const errors = await ctx.db.all<{ at: number; route: string; status: number; code: string; message: string }>("SELECT at, route, status, code, message FROM api_errors ORDER BY at DESC, id DESC LIMIT 30");
  const codes = [...(await byKey(ctx, b, "err"))].map(([code, n]) => ({ code, n })).sort((x, y) => y.n - x.n);
  return {
    ...b, series, totals, routes,
    db: { bytes: size?.bytes ?? 0, freeBytes: size?.free ?? 0, tables },
    server: { startedAt: ctx.startedAt, uptimeSec: Math.round((now - ctx.startedAt) / 1000), simVersion: ctx.game.simVersion, rules: ctx.game.label, version: ctx.config.version, runtime: ctx.runtime },
    errors,
    codes,
  };
}
