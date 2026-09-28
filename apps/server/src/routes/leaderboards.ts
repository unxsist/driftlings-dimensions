import { sql, type SQL } from "drizzle-orm";
import type {
  GlobalLeaderboardEntry,
  GlobalLeaderboardResponse,
  LeaderboardEntry,
  LeaderboardResponse,
  LeaderboardScope,
  LeaderboardType,
} from "@lr/net/types";
import type { App, Ctx } from "../context";
import { queryRows } from "../db/client";
import { bad, HttpError, iso } from "../http";

const TYPES: LeaderboardType[] = ["score", "time", "saved"];
const SCOPES: LeaderboardScope[] = ["global", "friends", "daily"];

/** ORDER BY for "best run" per board type, with deterministic tie-breaks (earlier run wins). */
function orderFor(type: LeaderboardType, a: string): SQL {
  switch (type) {
    case "time":
      return sql.raw(`${a}time_ticks ASC, ${a}score DESC, ${a}created_at ASC, ${a}id ASC`);
    case "saved":
      return sql.raw(`${a}saved DESC, ${a}time_ticks ASC, ${a}created_at ASC, ${a}id ASC`);
    default:
      return sql.raw(`${a}score DESC, ${a}time_ticks ASC, ${a}created_at ASC, ${a}id ASC`);
  }
}

function parseLimit(v: string | undefined): number {
  if (v === undefined) return 50;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 100) throw bad("limit must be 1..100");
  return n;
}

interface BoardRow {
  id: string;
  player_id: string;
  name: string;
  score: number;
  saved: number;
  time_ticks: number;
  stars: number;
  created_at: unknown;
  rank: number | string;
}

interface GlobalRow {
  player_id: string;
  name: string;
  total: number | string;
  levels: number | string;
  rank: number | string;
}

export function leaderboardRoutes(app: App, ctx: Ctx): void {
  // Registered before /:levelId so "global" isn't treated as a level id.
  app.get("/api/leaderboards/global", async (c) => {
    const limit = parseLimit(c.req.query("limit"));
    const me = c.get("player")?.id ?? null;
    const rows = await queryRows<GlobalRow>(
      ctx.db,
      sql`WITH best AS (
            SELECT player_id, level_id, max(score) AS s FROM runs
            WHERE verified AND level_id NOT LIKE 'daily-%' AND level_id NOT LIKE 'ugc-%'
            GROUP BY player_id, level_id
          ), tot AS (
            SELECT player_id, sum(s)::bigint AS total, count(*)::int AS levels FROM best GROUP BY player_id
          ), ranked AS (
            SELECT t.player_id, t.total, t.levels, p.name,
                   (row_number() OVER (ORDER BY t.total DESC, t.levels ASC, t.player_id ASC))::int AS rank
            FROM tot t JOIN players p ON p.id = t.player_id
          )
          SELECT * FROM ranked WHERE rank <= ${limit} OR player_id = ${me}::uuid ORDER BY rank`,
    );
    const toEntry = (r: GlobalRow): GlobalLeaderboardEntry => ({
      rank: Number(r.rank),
      player: { id: r.player_id, name: r.name },
      total: Number(r.total),
      levels: Number(r.levels),
    });
    const res: GlobalLeaderboardResponse = {
      entries: rows.filter((r) => Number(r.rank) <= limit).map(toEntry),
      me: (() => {
        const m = me ? rows.find((r) => r.player_id === me) : undefined;
        return m ? toEntry(m) : null;
      })(),
    };
    return c.json(res);
  });

  app.get("/api/leaderboards/:levelId", async (c) => {
    const levelId = c.req.param("levelId");
    if (levelId.length > 64) throw bad("levelId too long");
    const type = (c.req.query("type") ?? "score") as LeaderboardType;
    const scope = (c.req.query("scope") ?? "global") as LeaderboardScope;
    if (!TYPES.includes(type)) throw bad(`type must be one of ${TYPES.join(", ")}`);
    if (!SCOPES.includes(scope)) throw bad(`scope must be one of ${SCOPES.join(", ")}`);
    const limit = parseLimit(c.req.query("limit"));
    const me = c.get("player")?.id ?? null;

    const filters: SQL[] = [sql`r.level_id = ${levelId}`, sql`r.verified`];
    if (type === "time") filters.push(sql`r.passed`);
    if (scope === "daily") {
      if (!levelId.startsWith("daily-")) throw bad('scope=daily requires a "daily-<day>" levelId');
      filters.push(sql`r.daily_official`);
    }
    if (scope === "friends") {
      if (!me) throw new HttpError(401, "unauthorized", "scope=friends requires authentication");
      filters.push(sql`(r.player_id = ${me}::uuid OR r.player_id IN (SELECT followee FROM follows WHERE follower = ${me}::uuid))`);
    }
    const where = sql.join(filters, sql` AND `);

    const rows = await queryRows<BoardRow>(
      ctx.db,
      sql`WITH best AS (
            SELECT DISTINCT ON (r.player_id) r.id, r.player_id, r.score, r.saved, r.time_ticks, r.stars, r.created_at
            FROM runs r WHERE ${where}
            ORDER BY r.player_id, ${orderFor(type, "r.")}
          ), ranked AS (
            SELECT b.*, p.name, (row_number() OVER (ORDER BY ${orderFor(type, "b.")}))::int AS rank
            FROM best b JOIN players p ON p.id = b.player_id
          )
          SELECT * FROM ranked WHERE rank <= ${limit} OR player_id = ${me}::uuid ORDER BY rank`,
    );

    const toEntry = (r: BoardRow): LeaderboardEntry => ({
      rank: Number(r.rank),
      player: { id: r.player_id, name: r.name },
      runId: r.id,
      score: Number(r.score),
      saved: Number(r.saved),
      timeTicks: Number(r.time_ticks),
      stars: Number(r.stars),
      createdAt: iso(r.created_at),
    });
    const mine = me ? rows.find((r) => r.player_id === me) : undefined;
    const res: LeaderboardResponse = {
      levelId,
      type,
      scope,
      entries: rows.filter((r) => Number(r.rank) <= limit).map(toEntry),
      me: mine ? toEntry(mine) : null,
    };
    return c.json(res);
  });
}
