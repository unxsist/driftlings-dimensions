import type { LevelKey, StandingEntry, StandingScope, World } from "@driftlings/net";
import type { Ctx } from "./context";
import type { Param } from "./db";

/**
 * The campaign boards over many levels (every campaign level, or one world's), built from the
 * players' best verified runs as the per-level boards are: runs on each level as it is now (its
 * fingerprint) under this simulation, by players in good standing.
 *
 * Players rank by stars (each level counts up to 3: a clear is one, the level's two score
 * thresholds the others), then by the sum of their best scores, then by who reached their total
 * first. Stars make every level count the same; score alone would favour the levels with the
 * most Driftlings, and polishing one level over playing them all.
 *
 * A board is computed whole and kept for a minute (or until a campaign best changes), so the top,
 * a player's row and the rows around it are slices of the same list.
 */

/** A campaign level as the boards see it. */
export interface BoardLevel {
  file: string;
  key: LevelKey;
  world: World;
  name: string;
  fingerprint: string;
  stars: [number, number];
}

interface Board {
  at: number;
  rows: StandingEntry[];
  byPlayer: Map<string, StandingEntry>;
}

const FRESH_MS = 60_000;
const boards = new WeakMap<object, Map<string, Board>>();

/** Every campaign level the boards count (in campaign order). */
export function boardLevels(ctx: Ctx): BoardLevel[] {
  const out: BoardLevel[] = [];
  for (const file of ctx.game.campaignKeys) {
    const prepared = ctx.game.campaignLevel(file);
    const info = ctx.game.campaignInfo(file);
    if (prepared && info) out.push({ file, key: `c:${file}`, world: info.world, name: info.name, fingerprint: prepared.fingerprint, stars: info.stars });
  }
  return out;
}

/** The levels a board counts. */
export function levelsOf(ctx: Ctx, scope: StandingScope): BoardLevel[] {
  const all = boardLevels(ctx);
  return scope === "overall" ? all : all.filter((l) => `world:${l.world}` === scope);
}

/** A `WITH th(...)` table of the levels: their key, fingerprint and star thresholds. */
export function thresholds(levels: BoardLevel[]): { cte: string; params: Param[] } {
  if (!levels.length) return { cte: "th(level_key, fingerprint, s2, s3) AS (SELECT NULL, NULL, 0, 0 WHERE 0)", params: [] };
  return {
    cte: `th(level_key, fingerprint, s2, s3) AS (VALUES ${levels.map(() => "(?, ?, ?, ?)").join(", ")})`,
    params: levels.flatMap((l) => [l.key, l.fingerprint, l.stars[0], l.stars[1]]),
  };
}

/** A board, ranked: from the cache while it's fresh. */
export async function standings(ctx: Ctx, scope: StandingScope): Promise<Board> {
  let cache = boards.get(ctx.db);
  if (!cache) boards.set(ctx.db, (cache = new Map()));
  const key = `${scope}|${ctx.game.simVersion}`;
  const hit = cache.get(key);
  const now = ctx.now();
  if (hit && now - hit.at < FRESH_MS) return hit;
  const { cte, params } = thresholds(levelsOf(ctx, scope));
  const rows = await ctx.db.all<{ player_id: string; name: string; stars: number; score: number; levels: number }>(
    `WITH ${cte},
     agg AS (
       SELECT b.player_id, SUM(1 + (b.score >= th.s2) + (b.score >= th.s3)) AS stars, SUM(b.score) AS score,
              COUNT(*) AS levels, MAX(b.created_at) AS reached
       FROM best_scores b JOIN th ON th.level_key = b.level_key AND th.fingerprint = b.fingerprint
       WHERE b.sim_version = ?
       GROUP BY b.player_id)
     SELECT a.player_id, p.name, a.stars, a.score, a.levels
     FROM agg a JOIN players p ON p.id = a.player_id
     WHERE p.banned = 0
     ORDER BY a.stars DESC, a.score DESC, a.reached ASC, a.player_id ASC`,
    ...params, ctx.game.simVersion,
  );
  const ranked = rows.map((r, k): StandingEntry => ({ rank: k + 1, playerId: r.player_id, name: r.name, stars: r.stars, score: r.score, levels: r.levels }));
  const board: Board = { at: now, rows: ranked, byPlayer: new Map(ranked.map((e) => [e.playerId, e])) };
  cache.set(key, board);
  return board;
}

/** A campaign best changed (or a player's standing did): the boards are worked out again on the next ask. */
export function forgetStandings(ctx: Ctx): void {
  boards.get(ctx.db)?.clear();
}

/** Players on each campaign level's board, and the viewer's place on the ones they're on. */
export async function levelCounts(ctx: Ctx, levels: BoardLevel[], viewerId: string | null): Promise<{ players: Map<string, number>; mine: Map<string, { rank: number; score: number }> }> {
  const { cte, params } = thresholds(levels);
  const counts = await ctx.db.all<{ level_key: string; n: number }>(
    `WITH ${cte}
     SELECT b.level_key, COUNT(*) AS n
     FROM best_scores b JOIN th ON th.level_key = b.level_key AND th.fingerprint = b.fingerprint JOIN players p ON p.id = b.player_id
     WHERE b.sim_version = ? AND p.banned = 0
     GROUP BY b.level_key`,
    ...params, ctx.game.simVersion,
  );
  const mine = new Map<string, { rank: number; score: number }>();
  if (viewerId) {
    const rows = await ctx.db.all<{ level_key: string; rank: number; score: number; player_id: string }>(
      `WITH ${cte},
       ranked AS (
         SELECT b.level_key, b.player_id, b.score,
                ROW_NUMBER() OVER (PARTITION BY b.level_key ORDER BY b.score DESC, b.ticks ASC, b.created_at ASC, b.player_id ASC) AS rank
         FROM best_scores b JOIN th ON th.level_key = b.level_key AND th.fingerprint = b.fingerprint JOIN players p ON p.id = b.player_id
         WHERE b.sim_version = ? AND p.banned = 0
           AND b.level_key IN (SELECT level_key FROM best_scores WHERE player_id = ?))
       SELECT level_key, rank, score, player_id FROM ranked WHERE player_id = ?`,
      ...params, ctx.game.simVersion, viewerId, viewerId,
    );
    for (const r of rows) mine.set(r.level_key, { rank: r.rank, score: r.score });
  }
  return { players: new Map(counts.map((c) => [c.level_key, c.n])), mine };
}
