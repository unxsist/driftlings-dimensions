import type { Db } from "./db";

/**
 * Rate limits and quotas as fixed-window counters: at most `limit` per `windowSec` per key. The
 * default keeps them in the database (`quotas`) so they hold across restarts and processes; a
 * Worker could swap in a rate-limit binding or a Durable Object behind the same interface.
 */
export interface RateLimiter {
  /** Count one against the key; `ok` is false (and nothing is counted) when the window is full. */
  take(key: string, limit: number, windowSec: number): Promise<{ ok: boolean; retryAfter: number }>;
  /** How many have been counted in the current window. */
  used(key: string, windowSec: number): Promise<number>;
  /** Forget windows that have ended. */
  prune(): Promise<void>;
}

const windowOf = (now: number, windowSec: number) => Math.floor(now / 1000 / windowSec);
const retryAfter = (now: number, windowSec: number) => Math.max(1, (windowOf(now, windowSec) + 1) * windowSec - Math.floor(now / 1000));

/** Counters in the `quotas` table. */
export function dbRateLimiter(db: Db, now: () => number): RateLimiter {
  return {
    async take(key, limit, windowSec) {
      const t = now();
      const day = windowOf(t, windowSec);
      const k = `${key}@${windowSec}`;
      const expires = (day + 1) * windowSec * 1000;
      // Count only while there's room: the conditional upsert keeps a full window from growing.
      const res = await db.run(
        `INSERT INTO quotas (key, day, count, expires_at) VALUES (?, ?, 1, ?)
         ON CONFLICT (key, day) DO UPDATE SET count = count + 1 WHERE count < ?`,
        k, day, expires, limit,
      );
      return res.changes > 0 ? { ok: true, retryAfter: 0 } : { ok: false, retryAfter: retryAfter(t, windowSec) };
    },
    async used(key, windowSec) {
      const row = await db.get<{ count: number }>("SELECT count FROM quotas WHERE key = ? AND day = ?", `${key}@${windowSec}`, windowOf(now(), windowSec));
      return row?.count ?? 0;
    },
    async prune() {
      await db.run("DELETE FROM quotas WHERE expires_at < ?", now());
    },
  };
}

/** Counters in this process's memory (single-process hosts, tests). */
export function memoryRateLimiter(now: () => number): RateLimiter {
  const counts = new Map<string, { day: number; count: number; expires: number }>();
  return {
    async take(key, limit, windowSec) {
      const t = now();
      const day = windowOf(t, windowSec);
      const k = `${key}@${windowSec}`;
      const c = counts.get(k);
      const cur = c && c.day === day ? c : { day, count: 0, expires: (day + 1) * windowSec * 1000 };
      if (cur.count >= limit) return { ok: false, retryAfter: retryAfter(t, windowSec) };
      cur.count++;
      counts.set(k, cur);
      return { ok: true, retryAfter: 0 };
    },
    async used(key, windowSec) {
      const c = counts.get(`${key}@${windowSec}`);
      return c && c.day === windowOf(now(), windowSec) ? c.count : 0;
    },
    async prune() {
      const t = now();
      for (const [k, c] of counts) if (c.expires < t) counts.delete(k);
    },
  };
}

/** The limits the API applies: [count, window in seconds]. */
export const RATES = {
  /** New anonymous players per address. */
  anon: [20, 3600],
  /** Magic links per address and per mailbox. */
  emailPerIp: [10, 3600],
  emailPerAddress: [3, 3600],
  oauthStart: [30, 3600],
  redeem: [30, 3600],
  /** Run submissions per player. */
  runs: [60, 60],
  /** Likes, plays and other small writes per player. */
  writes: [120, 60],
  reports: [20, 3600],
  renames: [10, 3600],
  thumbs: [20, 3600],
} as const satisfies Record<string, readonly [number, number]>;
