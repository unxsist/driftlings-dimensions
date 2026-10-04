import { Hono, type Context } from "hono";
import { LIMITS, WORLDS, type StandingScope, type StandingsIndexResponse, type StandingsResponse, type World } from "@driftlings/net";
import type { AppEnv } from "../context";
import { notFound } from "../http";
import { boardLevels, levelCounts, levelsOf, standings } from "../standings";

/** The campaign boards: overall and per world, and every campaign board at a glance. */
export const standingsRoutes = new Hono<AppEnv>();

function limitOf(raw: string | undefined): number {
  const n = Number(raw ?? LIMITS.standingsDefault);
  return Number.isInteger(n) ? Math.min(LIMITS.standingsMax, Math.max(1, n)) : LIMITS.standingsDefault;
}

standingsRoutes.get("/api/standings", async (c) => {
  const ctx = c.get("ctx");
  const viewer = c.get("player");
  const levels = boardLevels(ctx);
  const { players, mine } = await levelCounts(ctx, levels, viewer?.id ?? null);
  const overall = await standings(ctx, "overall");
  const worlds: StandingsIndexResponse["worlds"] = [];
  for (const world of WORLDS) {
    const count = levels.filter((l) => l.world === world).length;
    if (!count) continue;
    const board = await standings(ctx, `world:${world}`);
    const me = viewer ? board.byPlayer.get(viewer.id) : undefined;
    worlds.push({ world, levels: count, players: board.rows.length, ...(me ? { me: { rank: me.rank, stars: me.stars } } : {}) });
  }
  const meOverall = viewer ? overall.byPlayer.get(viewer.id) : undefined;
  const out: StandingsIndexResponse = {
    levels: levels.map((l) => {
      const m = mine.get(l.key);
      return { key: l.key, world: l.world, name: l.name, players: players.get(l.key) ?? 0, ...(m ? { me: m } : {}) };
    }),
    worlds,
    overall: { levels: levels.length, players: overall.rows.length, ...(meOverall ? { me: { rank: meOverall.rank, stars: meOverall.stars, score: meOverall.score } } : {}) },
  };
  return c.json(out);
});

async function board(c: Context<AppEnv>, scope: StandingScope) {
  const ctx = c.get("ctx");
  const viewer = c.get("player");
  const levels = levelsOf(ctx, scope);
  if (!levels.length) return notFound("That board");
  const b = await standings(ctx, scope);
  const limit = limitOf(c.req.query("limit"));
  const out: StandingsResponse = { scope, levels: levels.length, maxStars: levels.length * 3, total: b.rows.length, top: b.rows.slice(0, limit) };
  const me = viewer ? b.byPlayer.get(viewer.id) : undefined;
  if (me) {
    out.me = me;
    if (c.req.query("around") === "me") {
      const span = LIMITS.aroundSpan;
      out.around = b.rows.slice(Math.max(0, me.rank - 1 - span), me.rank + span);
    }
  }
  return c.json(out);
}

standingsRoutes.get("/api/standings/overall", (c) => board(c, "overall"));

standingsRoutes.get("/api/standings/world/:world", (c) => {
  const world = c.req.param("world") as World;
  if (!WORLDS.includes(world)) return notFound("That board");
  return board(c, `world:${world}`);
});
