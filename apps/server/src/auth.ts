import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import type { OAuthProvider, PlayerSelf } from "@lr/net/types";
import type { Db } from "./db/client";
import { players, sessions } from "./db/schema";
import { HttpError, iso } from "./http";

export type PlayerRow = typeof players.$inferSelect;

export interface AppEnv {
  Variables: {
    player: PlayerRow | null;
  };
}

/** 32 random bytes, base64url. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function toPlayerSelf(p: PlayerRow): PlayerSelf {
  return { id: p.id, name: p.name, createdAt: iso(p.createdAt), oauthProvider: (p.oauthProvider as OAuthProvider | null) ?? null };
}

export async function findPlayerByToken(db: Db, token: string): Promise<PlayerRow | null> {
  if (!token || token.length > 128) return null;
  const [row] = await db
    .select({ player: players })
    .from(sessions)
    .innerJoin(players, eq(players.id, sessions.playerId))
    .where(eq(sessions.tokenHash, hashToken(token)))
    .limit(1);
  return row?.player ?? null;
}

/** Mint a new session token for a player. */
export async function createSession(db: Db, playerId: string): Promise<string> {
  const token = generateToken();
  await db.insert(sessions).values({ tokenHash: hashToken(token), playerId });
  return token;
}

/** Populates `c.var.player` from `Authorization: Bearer <token>` (null when missing or invalid). */
export function loadPlayer(db: Db): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const h = c.req.header("authorization");
    const m = h ? /^Bearer\s+(\S+)$/i.exec(h) : null;
    c.set("player", m?.[1] ? await findPlayerByToken(db, m[1]) : null);
    if (m && !c.get("player")) c.header("X-Auth-Invalid", "1");
    await next();
  };
}

export function requirePlayer(c: { get(k: "player"): PlayerRow | null }): PlayerRow {
  const p = c.get("player");
  if (!p) throw new HttpError(401, "unauthorized", "Missing or invalid bearer token. Create one with POST /api/auth/anon.");
  return p;
}
