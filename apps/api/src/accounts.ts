import { LIMITS, type Player, type Provider } from "@driftlings/net";
import type { Ctx, PlayerRow } from "./context";
import { base32Code, sha256hex, token } from "./crypto";
import { sql } from "./db";
import { fail } from "./http";
import { cozyName } from "./words";

/**
 * Players, sessions and linked sign-ins. Everyone starts as an anonymous player with a device
 * token; linking an email, Google or Discord account later lets them sign in elsewhere.
 */

const isUniqueClash = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as Error)?.message ?? e));

/** A new player with a generated cozy name. */
export async function createPlayer(ctx: Ctx): Promise<PlayerRow> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const row: PlayerRow = { id: base32Code(ctx.random, 16), name: cozyName(ctx.random), name_lc: "", role: "player", banned: 0, created_at: ctx.now() };
    row.name_lc = row.name.toLowerCase();
    try {
      await ctx.db.run("INSERT INTO players (id, name, name_lc, role, banned, created_at) VALUES (?, ?, ?, ?, 0, ?)", row.id, row.name, row.name_lc, row.role, row.created_at);
      return row;
    } catch (e) {
      if (!isUniqueClash(e)) throw e;
    }
  }
  return fail(500, "server_error", "Couldn't find a free name; try again.");
}

/** A fresh bearer token for a player (only its hash is stored). */
export async function createSession(ctx: Ctx, playerId: string): Promise<string> {
  const t = token(ctx.random);
  const now = ctx.now();
  await ctx.db.run("INSERT INTO sessions (token_hash, player_id, created_at, last_seen) VALUES (?, ?, ?, ?)", await sha256hex(t), playerId, now, now);
  return t;
}

export async function playerById(ctx: Ctx, id: string): Promise<PlayerRow | undefined> {
  return ctx.db.get<PlayerRow>("SELECT * FROM players WHERE id = ?", id);
}

/** A player as the API shows it. */
export async function playerView(ctx: Ctx, row: PlayerRow): Promise<Player> {
  const ids = await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM identities WHERE player_id = ?", row.id);
  return { id: row.id, name: row.name, role: row.role, createdAt: row.created_at, linked: (ids?.n ?? 0) > 0, banned: row.banned === 1 };
}

export async function identitiesOf(ctx: Ctx, playerId: string) {
  const rows = await ctx.db.all<{ provider: Provider; email: string | null }>("SELECT provider, email FROM identities WHERE player_id = ? ORDER BY created_at", playerId);
  return rows.map((r) => ({ provider: r.provider, email: r.email }));
}

/** Rename a player (the name must already be tidied and checked); name_taken on a clash. */
export async function renamePlayer(ctx: Ctx, id: string, name: string): Promise<void> {
  try {
    await ctx.db.run("UPDATE players SET name = ?, name_lc = ? WHERE id = ?", name, name.toLowerCase(), id);
  } catch (e) {
    if (isUniqueClash(e)) fail(409, "name_taken", "Another Driftling already has that name.");
    throw e;
  }
}

/**
 * Link a sign-in (provider + subject) to the calling player, and say who this device is now.
 *
 * - A new identity joins the caller (or a brand-new player when nobody is signed in).
 * - An identity the caller already has changes nothing.
 * - An identity belonging to someone else signs this device in as them. If the caller was only
 *   ever anonymous (no identities of their own), their progress moves across: best scores keep
 *   the better run, likes and plays are combined, their levels change hands. All in one batch.
 */
export async function linkIdentity(ctx: Ctx, callerId: string | null, provider: Provider, subject: string, email: string | null): Promise<{ playerId: string; merged: boolean }> {
  const now = ctx.now();
  const owner = async () => (await ctx.db.get<{ player_id: string }>("SELECT player_id FROM identities WHERE provider = ? AND subject = ?", provider, subject))?.player_id;
  let ownerId = await owner();
  if (!ownerId) {
    const playerId = callerId ?? (await createPlayer(ctx)).id;
    await ctx.db.run("INSERT INTO identities (provider, subject, player_id, email, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING", provider, subject, playerId, email, now);
    ownerId = await owner();
    if (ownerId === playerId) return { playerId, merged: false };
  }
  if (!ownerId) return fail(500, "server_error", "Couldn't link that sign-in.");
  // Keep the address current.
  if (email) await ctx.db.run("UPDATE identities SET email = ? WHERE provider = ? AND subject = ?", email, provider, subject);
  if (!callerId || callerId === ownerId) return { playerId: ownerId, merged: false };
  const callerIds = await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM identities WHERE player_id = ?", callerId);
  if ((callerIds?.n ?? 0) > 0) return { playerId: ownerId, merged: false };
  await mergePlayers(ctx, callerId, ownerId);
  return { playerId: ownerId, merged: true };
}

/** Fold player `from` (anonymous) into player `into`, then delete `from`. One atomic batch. */
export async function mergePlayers(ctx: Ctx, from: string, into: string): Promise<void> {
  await ctx.db.batch([
    // Best scores: the better run wins (on the same level and sim versions), else the newer run.
    sql(
      `INSERT INTO best_scores (level_key, player_id, score, ticks, saved, replay, sim_version, fingerprint, created_at)
       SELECT level_key, ?, score, ticks, saved, replay, sim_version, fingerprint, created_at FROM best_scores WHERE player_id = ? AND 1
       ON CONFLICT (level_key, player_id) DO UPDATE SET
         score = excluded.score, ticks = excluded.ticks, saved = excluded.saved, replay = excluded.replay,
         sim_version = excluded.sim_version, fingerprint = excluded.fingerprint, created_at = excluded.created_at
       WHERE (excluded.fingerprint = best_scores.fingerprint AND excluded.sim_version = best_scores.sim_version
              AND (excluded.score > best_scores.score OR (excluded.score = best_scores.score AND excluded.ticks < best_scores.ticks)))
          OR ((excluded.fingerprint <> best_scores.fingerprint OR excluded.sim_version <> best_scores.sim_version) AND excluded.created_at > best_scores.created_at)`,
      into, from,
    ),
    sql("INSERT OR IGNORE INTO likes (player_id, level_code, created_at) SELECT ?, level_code, created_at FROM likes WHERE player_id = ?", into, from),
    sql(
      `INSERT INTO plays (player_id, level_code, cleared, last_at)
       SELECT ?, level_code, cleared, last_at FROM plays WHERE player_id = ? AND 1
       ON CONFLICT (player_id, level_code) DO UPDATE SET cleared = max(plays.cleared, excluded.cleared), last_at = max(plays.last_at, excluded.last_at)`,
      into, from,
    ),
    sql("UPDATE OR IGNORE reports SET reporter_id = ? WHERE reporter_id = ?", into, from),
    sql("UPDATE levels SET author_id = ?, updated_at = ? WHERE author_id = ?", into, ctx.now(), from),
    sql("UPDATE run_mismatches SET player_id = ? WHERE player_id = ?", into, from),
    sql("UPDATE mod_actions SET actor_id = ? WHERE actor_id = ?", into, from),
    // Everything left of `from` (sessions, duplicate likes and plays, pending links) goes with it.
    sql("DELETE FROM players WHERE id = ?", from),
    sql(
      `UPDATE levels SET
         likes = (SELECT COUNT(*) FROM likes WHERE level_code = levels.code),
         plays = (SELECT COUNT(*) FROM plays WHERE level_code = levels.code),
         clears = (SELECT COUNT(*) FROM plays WHERE level_code = levels.code AND cleared = 1)
       WHERE code IN (SELECT level_code FROM likes WHERE player_id = ? UNION SELECT level_code FROM plays WHERE player_id = ?)`,
      into, into,
    ),
  ]);
}

/** A one-time code for `#auth=<code>`, swapped for a session by /api/auth/redeem. */
export async function issueAuthCode(ctx: Ctx, playerId: string, merged: boolean): Promise<string> {
  const code = token(ctx.random, 24);
  await ctx.db.run(
    "INSERT INTO auth_codes (code_hash, player_id, merged, expires_at) VALUES (?, ?, ?, ?)",
    await sha256hex(code), playerId, merged ? 1 : 0, ctx.now() + LIMITS.authCodeMinutes * 60_000,
  );
  return code;
}

/** Claim a one-time auth code (exactly once, before it expires). */
export async function claimAuthCode(ctx: Ctx, code: string): Promise<{ playerId: string; merged: boolean }> {
  const hash = await sha256hex(code);
  const now = ctx.now();
  const res = await ctx.db.run("UPDATE auth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?", now, hash, now);
  if (res.changes !== 1) return fail(400, "bad_link", "That sign-in code has expired or was used already.");
  const row = await ctx.db.get<{ player_id: string; merged: number }>("SELECT player_id, merged FROM auth_codes WHERE code_hash = ?", hash);
  if (!row) return fail(400, "bad_link", "That sign-in code has expired or was used already.");
  return { playerId: row.player_id, merged: row.merged === 1 };
}
