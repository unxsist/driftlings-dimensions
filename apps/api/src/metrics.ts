import type { MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import type { AppEnv, Ctx } from "./context";
import { sql, type Stmt } from "./db";

/**
 * What the server counts of itself, kept in memory and written to SQLite about once a minute
 * (`flushMetrics`, from the Node entry's timer): requests per route and minute with their
 * latency buckets (`api_minutes`), and counters by hour (`stat_hourly`): runs, plays, likes,
 * refusals by error code… Nothing here knows who made a request.
 */

/** Upper edges of the latency buckets, in ms (the last bucket is everything slower). */
export const LATENCY_EDGES = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000] as const;
const BUCKETS = LATENCY_EDGES.length + 1;

interface RouteTally {
  n: number;
  n4: number;
  n5: number;
  ms: number;
  h: number[];
}

export interface Metrics {
  /** One request done: its route ("GET /api/levels/:code"), status and time taken. */
  request(route: string, status: number, ms: number, at: number): void;
  /** Count one (or `by`) of something by the hour: `count("run", "", now)`. */
  count(metric: string, k: string, at: number, by?: number): void;
  /** Take everything counted so far (and start afresh). */
  drain(): { minutes: Map<string, RouteTally>; counts: Map<string, number> };
}

/** A collector in this process's memory. */
export function metricsCollector(): Metrics {
  let minutes = new Map<string, RouteTally>();
  let counts = new Map<string, number>();
  return {
    request(route, status, ms, at) {
      const key = `${Math.floor(at / 60_000)}\u0000${route}`;
      let t = minutes.get(key);
      if (!t) minutes.set(key, (t = { n: 0, n4: 0, n5: 0, ms: 0, h: new Array(BUCKETS).fill(0) }));
      t.n++;
      if (status >= 500) t.n5++;
      else if (status >= 400) t.n4++;
      t.ms += ms;
      let b = LATENCY_EDGES.findIndex((edge) => ms < edge);
      if (b < 0) b = BUCKETS - 1;
      t.h[b]!++;
    },
    count(metric, k, at, by = 1) {
      const key = `${metric}\u0000${Math.floor(at / 3_600_000)}\u0000${k}`;
      counts.set(key, (counts.get(key) ?? 0) + by);
    },
    drain() {
      const out = { minutes, counts };
      minutes = new Map();
      counts = new Map();
      return out;
    },
  };
}

/** Statements adding counts to `stat_hourly` (one per metric, hour and key). */
export function countStmts(counts: Iterable<[string, number]>): Stmt[] {
  const out: Stmt[] = [];
  for (const [key, n] of counts) {
    const [metric, hour, k] = key.split("\u0000");
    out.push(sql("INSERT INTO stat_hourly (metric, hour, k, n) VALUES (?, ?, ?, ?) ON CONFLICT (metric, hour, k) DO UPDATE SET n = n + excluded.n", metric!, Number(hour), k ?? "", n));
  }
  return out;
}

const H = Array.from({ length: BUCKETS }, (_, k) => `h${k}`);

/** Write what's been counted since the last flush. Never throws (a lost minute of counts is fine). */
export async function flushMetrics(ctx: Ctx): Promise<void> {
  const { minutes, counts } = ctx.metrics.drain();
  const stmts: Stmt[] = [];
  for (const [key, t] of minutes) {
    const [minute, route] = key.split("\u0000");
    stmts.push(sql(
      `INSERT INTO api_minutes (minute, route, n, n4, n5, ms, ${H.join(", ")}) VALUES (?, ?, ?, ?, ?, ?, ${H.map(() => "?").join(", ")})
       ON CONFLICT (minute, route) DO UPDATE SET n = n + excluded.n, n4 = n4 + excluded.n4, n5 = n5 + excluded.n5, ms = ms + excluded.ms,
       ${H.map((h) => `${h} = ${h} + excluded.${h}`).join(", ")}`,
      Number(minute), route!, t.n, t.n4, t.n5, Math.round(t.ms * 100) / 100, ...t.h,
    ));
  }
  stmts.push(...countStmts(counts));
  if (!stmts.length) return;
  try {
    for (let k = 0; k < stmts.length; k += 200) await ctx.db.batch(stmts.slice(k, k + 200));
  } catch (e) {
    ctx.log(`metrics: couldn't write (${(e as Error).message})`);
  }
}

/** The route a request matched, as registered ("GET /api/levels/:code"), or what it was instead. */
export function routeOf(c: Parameters<MiddlewareHandler<AppEnv>>[0]): string {
  const method = c.req.method;
  if (method === "OPTIONS") return "OPTIONS (preflight)";
  const handler = [...matchedRoutes(c)].reverse().find((r) => r.method !== "ALL");
  return handler ? `${method} ${handler.path}` : "(not found)";
}

/** Times every request and counts it under its route (first in the chain, so it sees everything). */
export const requestMetrics: MiddlewareHandler<AppEnv> = async (c, next) => {
  const t0 = performance.now();
  await next();
  const ctx = c.get("ctx");
  ctx.metrics.request(routeOf(c), c.res.status, performance.now() - t0, ctx.now());
};

/**
 * Estimate a percentile (0…1) from summed latency buckets, in ms: linear within the bucket it
 * falls in (the last bucket is taken to reach twice its lower edge). Null without requests.
 */
export function percentile(buckets: number[], q: number): number | null {
  const total = buckets.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const want = q * total;
  let seen = 0;
  for (let k = 0; k < buckets.length; k++) {
    const n = buckets[k]!;
    if (seen + n >= want && n > 0) {
      const lo = k === 0 ? 0 : LATENCY_EDGES[k - 1]!;
      const hi = k < LATENCY_EDGES.length ? LATENCY_EDGES[k]! : lo * 2;
      return Math.round((lo + ((want - seen) / n) * (hi - lo)) * 10) / 10;
    }
    seen += n;
  }
  return LATENCY_EDGES[LATENCY_EDGES.length - 1]! * 2;
}

/** The latency bucket columns, for SQL (`SUM(h0) AS h0, …`). */
export const BUCKET_COLUMNS = H;
