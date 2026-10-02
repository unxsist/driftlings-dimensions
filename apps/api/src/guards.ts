import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv, PlayerRow } from "./context";
import { sha256hex } from "./crypto";
import { fail } from "./http";
import { RATES } from "./limits";

type C = Context<AppEnv>;

/** How often a session's `last_seen` is refreshed. */
const SEEN_EVERY = 60 * 60 * 1000;

/** Reads `Authorization: Bearer <token>` and puts the player (or null) on the context. */
export const session: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("player", null);
  c.set("tokenHash", null);
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,100})\s*$/.exec(c.req.header("authorization") ?? "");
  if (m) {
    const ctx = c.get("ctx");
    const hash = await sha256hex(m[1]!);
    const row = await ctx.db.get<PlayerRow & { last_seen: number }>(
      "SELECT p.*, s.last_seen FROM sessions s JOIN players p ON p.id = s.player_id WHERE s.token_hash = ?",
      hash,
    );
    if (row) {
      const { last_seen, ...player } = row;
      c.set("player", player);
      c.set("tokenHash", hash);
      const now = ctx.now();
      if (now - last_seen > SEEN_EVERY) await ctx.db.run("UPDATE sessions SET last_seen = ? WHERE token_hash = ?", now, hash);
    }
  }
  await next();
};

/** The signed-in player, or 401. */
export function needPlayer(c: C): PlayerRow {
  return c.get("player") ?? fail(401, "unauthorized", "Sign in first (no valid token).");
}

/** The signed-in player, allowed to write (not banned). */
export function needActive(c: C): PlayerRow {
  const p = needPlayer(c);
  if (p.banned) fail(403, "banned", "This account can't post to the community.");
  return p;
}

/** The signed-in admin. */
export function needAdmin(c: C): PlayerRow {
  const p = needPlayer(c);
  if (p.role !== "admin" || p.banned) fail(403, "forbidden", "Only moderators can do that.");
  return p;
}

/** The client's address, as far as we can trust it. */
export function clientIp(c: C): string {
  const ctx = c.get("ctx");
  const trust = ctx.config.trustProxy;
  if (trust) {
    const fwd = typeof trust === "string"
      ? c.req.header(trust)?.split(",")[0]
      : c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0] ?? c.req.header("x-real-ip");
    if (fwd?.trim()) return fwd.trim();
  }
  return ctx.clientIp?.(c) ?? "unknown";
}

/** A salted hash of the client's address (we never store addresses themselves). */
export async function ipHash(c: C): Promise<string> {
  return (await sha256hex(`${c.get("ctx").config.ipSalt}|${clientIp(c)}`)).slice(0, 32);
}

/** Count one request against a rate; 429 when it's used up. */
export async function rate(c: C, name: keyof typeof RATES, who: string): Promise<void> {
  const [limit, windowSec] = RATES[name];
  const r = await c.get("ctx").limiter.take(`${name}:${who}`, limit, windowSec);
  if (!r.ok) {
    c.header("Retry-After", String(r.retryAfter));
    fail(429, "rate_limited", "That's a lot at once; take a breather and try again.", { retryAfter: r.retryAfter });
  }
}
