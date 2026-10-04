import type { Difficulty, LevelCard, LevelKey, LevelStatus, World } from "@driftlings/net";
import type { Ctx } from "./context";
import { normaliseCode } from "./crypto";
import { sql } from "./db";
import type { PreparedLevel } from "./game";
import { badRequest, fail, notFound } from "./http";

/** Community levels in the database: rows, cards, level keys, plays and the hot score. */

export interface LevelRow {
  code: string;
  author_id: string;
  title: string;
  title_lc: string;
  about: string;
  world: World;
  spec: string;
  compiled: string;
  fingerprint: string;
  sim_version: string;
  status: LevelStatus;
  reviewed: number;
  featured: number;
  featured_at: number | null;
  likes: number;
  plays: number;
  clears: number;
  hot: number;
  author_replay: string;
  author_score: number;
  thumb_key: string | null;
  ip_hash: string | null;
  created_at: number;
  updated_at: number;
  published_at: number;
}

/** A level row with its author's name and standing. */
export type LevelWithAuthor = LevelRow & { author_name: string; author_banned: number };

export const LEVEL_SELECT = "SELECT l.*, p.name AS author_name, p.banned AS author_banned FROM levels l JOIN players p ON p.id = l.author_id";

/** Plays needed before a clear rate means anything. */
const RATE_AFTER = 5;

export function difficultyOf(plays: number, clears: number): { clearRate: number | null; difficulty: Difficulty | null } {
  if (plays < RATE_AFTER) return { clearRate: null, difficulty: null };
  const clearRate = Math.round((clears / plays) * 1000) / 1000;
  return { clearRate, difficulty: clearRate >= 0.6 ? "gentle" : clearRate >= 0.25 ? "tricky" : "tough" };
}

export const thumbUrl = (key: string | null) => (key ? `/api/thumbs/${key}` : null);

export function cardOf(r: LevelWithAuthor, showStatus: boolean): LevelCard {
  return {
    code: r.code,
    title: r.title,
    author: { id: r.author_id, name: r.author_name },
    world: r.world,
    likes: r.likes,
    plays: r.plays,
    clears: r.clears,
    ...difficultyOf(r.plays, r.clears),
    thumb: thumbUrl(r.thumb_key),
    featured: r.featured === 1,
    publishedAt: r.published_at,
    ...(showStatus ? { status: r.status } : {}),
  };
}

/** A level code from a path segment, or 404. */
export function codeParam(raw: string): string {
  return normaliseCode(raw) ?? notFound("That level");
}

export async function levelByCode(ctx: Ctx, code: string): Promise<LevelWithAuthor | undefined> {
  return ctx.db.get<LevelWithAuthor>(`${LEVEL_SELECT} WHERE l.code = ?`, code);
}

/** Who may see a level: live ones everyone; hidden ones their author and admins; removed ones admins. */
export function canSee(r: LevelWithAuthor, viewer: { id: string; role: string } | null): boolean {
  if (viewer?.role === "admin") return true;
  if (r.status === "live" && !r.author_banned) return true;
  return r.status === "hidden" && viewer?.id === r.author_id;
}

/**
 * The compiled level to verify against. Levels compiled under an older simulation version are
 * recompiled from their spec (and saved) the first time they're needed.
 */
export async function preparedOf(ctx: Ctx, r: LevelRow): Promise<PreparedLevel> {
  if (r.sim_version === ctx.game.simVersion) return { level: JSON.parse(r.compiled), fingerprint: r.fingerprint };
  let prepared: PreparedLevel;
  try {
    prepared = ctx.game.compile(JSON.parse(r.spec));
  } catch {
    return fail(409, "level_mismatch", "This island doesn't work with this version of the game.");
  }
  await ctx.db.run(
    "UPDATE levels SET compiled = ?, fingerprint = ?, sim_version = ?, updated_at = ? WHERE code = ?",
    JSON.stringify(prepared.level), prepared.fingerprint, ctx.game.simVersion, ctx.now(), r.code,
  );
  r.compiled = JSON.stringify(prepared.level);
  r.fingerprint = prepared.fingerprint;
  r.sim_version = ctx.game.simVersion;
  return prepared;
}

export interface ResolvedKey {
  key: LevelKey;
  prepared: PreparedLevel;
  /** Community levels: the row. */
  row: LevelWithAuthor | null;
}

/** Turn `c:<file>` or `u:<code>` into a level to verify against (404 if there's none to play). */
export async function resolveKey(ctx: Ctx, raw: string, viewer: { id: string; role: string } | null): Promise<ResolvedKey> {
  const m = /^([cu]):([A-Za-z0-9_-]{1,64})$/.exec(raw);
  if (!m) return badRequest('A level key looks like "c:first-steps" or "u:7K3M9QXA".');
  if (m[1] === "c") {
    const prepared = ctx.game.campaignKeys.includes(m[2]!) ? ctx.game.campaignLevel(m[2]!) : null;
    if (!prepared) return notFound("That level");
    return { key: `c:${m[2]}`, prepared, row: null };
  }
  const code = codeParam(m[2]!);
  const row = await levelByCode(ctx, code);
  if (!row || !canSee(row, viewer)) return notFound("That level");
  return { key: `u:${code}`, prepared: await preparedOf(ctx, row), row };
}

/** Statements that set a level's like, play and clear counts from the rows. */
export const recount = (code: string) =>
  sql(
    `UPDATE levels SET
       likes = (SELECT COUNT(*) FROM likes WHERE level_code = ?1),
       plays = (SELECT COUNT(*) FROM plays WHERE level_code = ?1),
       clears = (SELECT COUNT(*) FROM plays WHERE level_code = ?1 AND cleared = 1)
     WHERE code = ?1`,
    code,
  );

/** Record that a player played a community level (and whether they cleared it). */
export async function recordPlay(ctx: Ctx, playerId: string, code: string, cleared: boolean): Promise<{ plays: number; clears: number }> {
  ctx.metrics.count("play", "", ctx.now());
  await ctx.db.batch([
    sql(
      `INSERT INTO plays (player_id, level_code, cleared, last_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (player_id, level_code) DO UPDATE SET cleared = max(plays.cleared, excluded.cleared), last_at = excluded.last_at`,
      playerId, code, cleared ? 1 : 0, ctx.now(),
    ),
    recount(code),
  ]);
  const row = await ctx.db.get<{ plays: number; clears: number }>("SELECT plays, clears FROM levels WHERE code = ?", code);
  return { plays: row?.plays ?? 0, clears: row?.clears ?? 0 };
}

/**
 * "Hot": likes and plays, weighted, cooling with age (like a forum's front page). A like counts
 * for four plays; a clear adds a little; the score halves roughly every day and a half early on.
 */
export function hotScore(likes: number, plays: number, clears: number, publishedAt: number, now: number): number {
  const hours = Math.max(0, (now - publishedAt) / 3_600_000);
  const points = likes * 4 + plays + clears * 0.5 + 1;
  return Math.round((points / Math.pow(hours + 2, 1.5)) * 1e6) / 1e6;
}

/** Recompute every live level's hot score. */
export async function recomputeHot(ctx: Ctx): Promise<number> {
  const rows = await ctx.db.all<{ code: string; likes: number; plays: number; clears: number; published_at: number }>(
    "SELECT code, likes, plays, clears, published_at FROM levels WHERE status = 'live'",
  );
  const now = ctx.now();
  const stmts = rows.map((r) => sql("UPDATE levels SET hot = ? WHERE code = ?", hotScore(r.likes, r.plays, r.clears, r.published_at, now), r.code));
  for (let k = 0; k < stmts.length; k += 200) await ctx.db.batch(stmts.slice(k, k + 200));
  return rows.length;
}
