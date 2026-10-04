import type { Ctx } from "./context";
import { sql, type Stmt } from "./db";
import { BUCKET_COLUMNS } from "./metrics";
import { DAY_MS, HOUR_MS, dayOf, hourOf } from "./telemetry";

/**
 * The insights' housekeeping (run with the rest of `maintain()`):
 * - requests by minute are summed into hours (`api_hours`, kept about a year);
 * - each day is rolled up into `stat_daily` (kept for good): the hourly counts summed, and what
 *   only the raw rows can say (actives, new installs, return rates, medians). The last three days
 *   are rolled again every time (late beacons); older days once;
 * - raw statistics go after 90 days, installs 90 days after they were last seen, minutes after
 *   two days, server errors after 30.
 */

/** How long raw statistics (events, sessions, installs, the funnel, hourly counts) are kept. */
export const RAW_DAYS = 90;
const MINUTES_KEPT_MS = 48 * HOUR_MS;
const HOURS_KEPT_MS = 400 * DAY_MS;
const ERRORS_KEPT_MS = 30 * DAY_MS;
const ERRORS_MAX = 1000;
/** The furthest back a first roll-up goes (the community's history from before statistics). */
const BACKFILL_DAYS = 400;

export async function rollUp(ctx: Ctx): Promise<{ days: number; hours: number }> {
  const hours = await rollHours(ctx);
  const now = ctx.now();
  const today = dayOf(now);
  const rolled = await ctx.db.get<{ d: number | null }>("SELECT MAX(day) AS d FROM stat_daily WHERE metric = '_rolled'");
  let from = rolled?.d ?? null;
  if (from === null) {
    const first = await ctx.db.get<{ h: number | null }>("SELECT MIN(hour) AS h FROM stat_hourly");
    from = first?.h != null ? Math.floor(first.h / 24) : today;
  } else from = from + 1;
  from = Math.max(from, today - BACKFILL_DAYS);
  const days = new Set<number>();
  for (let d = Math.min(from, today - 2); d <= today; d++) days.add(d);
  for (const d of days) await rollDay(ctx, d);
  await prune(ctx);
  return { days: days.size, hours };
}

/** Sum the minutes of the last hours (and any not yet summed) into `api_hours`. */
export async function rollHours(ctx: Ctx): Promise<number> {
  const span = await ctx.db.get<{ lo: number | null }>("SELECT MIN(minute) AS lo FROM api_minutes");
  if (span?.lo == null) return 0;
  const last = await ctx.db.get<{ h: number | null }>("SELECT MAX(hour) AS h FROM api_hours");
  const firstHour = Math.ceil(span.lo / 60);
  const from = Math.max(firstHour, last?.h != null ? last.h - 2 : firstHour);
  const sums = BUCKET_COLUMNS.map((h) => `SUM(${h})`).join(", ");
  const res = await ctx.db.batch([
    sql("DELETE FROM api_hours WHERE hour >= ?", from),
    sql(
      `INSERT INTO api_hours (hour, route, n, n4, n5, ms, ${BUCKET_COLUMNS.join(", ")})
       SELECT minute / 60, route, SUM(n), SUM(n4), SUM(n5), SUM(ms), ${sums} FROM api_minutes WHERE minute >= ? GROUP BY minute / 60, route`,
      from * 60,
    ),
  ]);
  return res[1]?.changes ?? 0;
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Roll one day up into `stat_daily` (replacing what was there for it). */
export async function rollDay(ctx: Ctx, day: number): Promise<void> {
  const db = ctx.db;
  const n = async (q: string, ...p: number[]) => (await db.get<{ n: number }>(q, ...p))?.n ?? 0;
  const stmts: Stmt[] = [
    sql("DELETE FROM stat_daily WHERE day = ?", day),
    sql("INSERT INTO stat_daily (metric, day, k, n) SELECT metric, ?, k, SUM(n) FROM stat_hourly WHERE hour >= ? AND hour < ? GROUP BY metric, k", day, day * 24, day * 24 + 24),
  ];
  const put = (metric: string, v: number | null, k = "") => {
    if (v) stmts.push(sql("INSERT INTO stat_daily (metric, day, k, n) VALUES (?, ?, ?, ?) ON CONFLICT (metric, day, k) DO UPDATE SET n = excluded.n", metric, day, k, v));
  };
  const sessions = await db.all<{ d: number }>("SELECT last_at - started_at AS d FROM tm_sessions WHERE day = ?", day);
  if (sessions.length) {
    put("sessions", sessions.length);
    put("sess_med", Math.round((median(sessions.map((s) => s.d)) ?? 0) / 1000));
    put("dau", await n("SELECT COUNT(DISTINCT install) AS n FROM tm_sessions WHERE day = ?", day));
  }
  put("new", await n("SELECT COUNT(*) AS n FROM tm_installs WHERE first_day = ?", day));
  put("wau", await n("SELECT COUNT(DISTINCT install) AS n FROM tm_sessions WHERE day BETWEEN ? AND ?", day - 6, day));
  put("mau", await n("SELECT COUNT(DISTINCT install) AS n FROM tm_sessions WHERE day BETWEEN ? AND ?", day - 29, day));
  // Return rates, measured on this day: the installs first seen 1 (7) days ago, and those back today.
  for (const back of [1, 7]) {
    const size = await n("SELECT COUNT(*) AS n FROM tm_installs WHERE first_day = ?", day - back);
    if (!size) continue;
    put(`c${back}size`, size);
    put(`c${back}ret`, await n("SELECT COUNT(*) AS n FROM tm_installs i WHERE i.first_day = ? AND EXISTS (SELECT 1 FROM tm_sessions s WHERE s.install = i.install AND s.day = ?)", day - back, day));
  }
  const times = await db.all<{ level: string; secs: number }>("SELECT level, secs FROM tm_events WHERE kind = 'finish' AND at >= ? AND at < ? AND passed = 1 AND level LIKE 'c:%'", day * DAY_MS, (day + 1) * DAY_MS);
  const byLevel = new Map<string, number[]>();
  for (const r of times) byLevel.set(r.level, [...(byLevel.get(r.level) ?? []), r.secs]);
  for (const [level, xs] of byLevel) put("lvl_med", median(xs), level);
  stmts.push(sql("INSERT INTO stat_daily (metric, day, k, n) VALUES ('_rolled', ?, '', ?)", day, ctx.now()));
  await db.batch(stmts);
}

/** Forget what's past keeping. */
export async function prune(ctx: Ctx): Promise<void> {
  const now = ctx.now();
  const today = dayOf(now);
  await ctx.db.batch([
    sql("DELETE FROM tm_events WHERE day < ?", today - RAW_DAYS),
    sql("DELETE FROM tm_sessions WHERE day < ?", today - RAW_DAYS),
    sql("DELETE FROM tm_installs WHERE last_day < ?", today - RAW_DAYS),
    sql("DELETE FROM tm_progress WHERE last_at < ?", now - RAW_DAYS * DAY_MS),
    // A day's slack: every day is rolled up (above) before its hours go.
    sql("DELETE FROM stat_hourly WHERE hour < ?", hourOf(now - (RAW_DAYS + 1) * DAY_MS)),
    sql("DELETE FROM api_minutes WHERE minute < ?", Math.floor((now - MINUTES_KEPT_MS) / 60_000)),
    sql("DELETE FROM api_hours WHERE hour < ?", hourOf(now - HOURS_KEPT_MS)),
    sql("DELETE FROM api_errors WHERE at < ?", now - ERRORS_KEPT_MS),
    sql("DELETE FROM api_errors WHERE id <= (SELECT id FROM api_errors ORDER BY id DESC LIMIT 1 OFFSET ?)", ERRORS_MAX),
  ]);
}
