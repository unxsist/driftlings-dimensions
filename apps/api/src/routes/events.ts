import { Hono } from "hono";
import { LIMITS } from "@driftlings/net";
import type { AppEnv } from "../context";
import { ipHash } from "../guards";
import { fail, readJson } from "../http";
import { memoryRateLimiter, type RateLimiter } from "../limits";
import { batchStmts, readBatch } from "../telemetry";

/**
 * `POST /api/events`: anonymous play statistics from the game, batched, often as a beacon when a
 * page is hidden. Rate limits live only in this process's memory (keyed by a salted hash of the
 * address, which is never written down). The account, if the request carries one, is ignored:
 * statistics are never tied to a player.
 */
export const events = new Hono<AppEnv>();

/** Batches per address per minute, and for the whole server (a ceiling that keeps SQLite calm). */
const PER_ADDRESS: [number, number] = [60, 60];
const OVERALL: [number, number] = [6000, 60];

const limiters = new WeakMap<object, RateLimiter>();
/** Batches since the limiter last forgot its finished windows. */
let sincePrune = 0;

events.post("/api/events", async (c) => {
  const ctx = c.get("ctx");
  let limiter = limiters.get(ctx.db);
  if (!limiter) limiters.set(ctx.db, (limiter = memoryRateLimiter(ctx.now)));
  for (const [key, [limit, windowSec]] of [[`ip:${await ipHash(c)}`, PER_ADDRESS], ["all", OVERALL]] as const) {
    const r = await limiter.take(key, limit, windowSec);
    if (!r.ok) {
      c.header("Retry-After", String(r.retryAfter));
      fail(429, "rate_limited", "That's a lot at once; take a breather and try again.", { retryAfter: r.retryAfter });
    }
  }
  if (++sincePrune >= 500) {
    sincePrune = 0;
    void limiter.prune();
  }
  const batch = readBatch(await readJson(c.req.raw, LIMITS.eventBody), ctx.now(), ctx.game.campaignKeys);
  const stmts = batchStmts(batch);
  if (stmts.length) await ctx.db.batch(stmts);
  return c.body(null, 204);
});
