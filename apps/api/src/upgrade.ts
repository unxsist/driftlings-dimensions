import type { Ctx } from "./context";
import { sql, type Stmt } from "./db";
import type { PreparedLevel } from "./game";
import { levelByCode, preparedOf } from "./levelStore";

/** A best run as stored. */
interface BestRow {
  level_key: string;
  player_id: string;
  score: number;
  ticks: number;
  saved: number;
  replay: string;
  sim_version: string;
  fingerprint: string;
  created_at: number;
}

/**
 * After a simulation update, carry each best run recorded under another version over to this one,
 * or drop it, so boards and replays never mix versions. A run is kept only if its inputs, played
 * under the new rules on the level as it is now, still clear it with exactly the same result: its
 * replay then says the new version. Anything else goes: a different result, a level that has
 * changed since (its board was out of sight already), a replay that no longer reads. At most
 * `max` runs a pass (each is a whole replay to play); the next pass carries on.
 */
export async function upgradeBoards(ctx: Ctx, max = 100): Promise<{ kept: number; dropped: number }> {
  const rows = await ctx.db.all<BestRow>("SELECT * FROM best_scores WHERE sim_version <> ? LIMIT ?", ctx.game.simVersion, max);
  const levels = new Map<string, PreparedLevel | null>();
  const stmts: Stmt[] = [];
  let kept = 0;
  for (const r of rows) {
    if (!levels.has(r.level_key)) levels.set(r.level_key, await levelNow(ctx, r.level_key));
    const replay = carried(ctx, levels.get(r.level_key) ?? null, r);
    // Only the row as it was read: the player may have sent a newer run meanwhile.
    const same = "level_key = ? AND player_id = ? AND sim_version = ? AND created_at = ?";
    if (replay !== null) {
      kept++;
      stmts.push(sql(`UPDATE best_scores SET replay = ?, sim_version = ? WHERE ${same}`, replay, ctx.game.simVersion, r.level_key, r.player_id, r.sim_version, r.created_at));
    } else stmts.push(sql(`DELETE FROM best_scores WHERE ${same}`, r.level_key, r.player_id, r.sim_version, r.created_at));
  }
  for (let k = 0; k < stmts.length; k += 100) await ctx.db.batch(stmts.slice(k, k + 100));
  return { kept, dropped: rows.length - kept };
}

/** The level a key names, as it is now (null if it's gone, or no longer compiles). */
async function levelNow(ctx: Ctx, key: string): Promise<PreparedLevel | null> {
  const m = /^([cu]):(.+)$/.exec(key);
  if (!m) return null;
  if (m[1] === "c") return ctx.game.campaignKeys.includes(m[2]!) ? ctx.game.campaignLevel(m[2]!) : null;
  const row = await levelByCode(ctx, m[2]!);
  if (!row) return null;
  try {
    return await preparedOf(ctx, row);
  } catch {
    return null;
  }
}

/** The run's replay under this version, if it plays out exactly as it did before (else null). */
function carried(ctx: Ctx, level: PreparedLevel | null, r: BestRow): string | null {
  if (!level || level.fingerprint !== r.fingerprint) return null;
  const text = ctx.game.carryOver(r.replay);
  if (text === null) return null;
  try {
    const replay = ctx.game.decodeReplay(text, level.level);
    const v = ctx.game.verify(level.level, replay);
    const same = v.passed && v.complete && v.ticks === replay.ticks && v.ticks === r.ticks && v.score === r.score && v.saved === r.saved;
    return same ? text : null;
  } catch {
    return null;
  }
}
