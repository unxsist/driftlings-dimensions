import { and, asc, eq, ilike, ne, sql } from "drizzle-orm";
import { dailyChallenge, dayNumber } from "@lr/levels";
import type { AchievementsResponse, DailyResponse, FollowResponse, PlayerSearchResponse } from "@lr/net/types";
import { requirePlayer } from "../auth";
import type { App, Ctx } from "../context";
import { rateLimit } from "../context";
import { achievements, follows, players, runs } from "../db/schema";
import { bad, HttpError, iso, readJson, UUID_RE } from "../http";

const ACH_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

export function socialRoutes(app: App, ctx: Ctx): void {
  // ─── daily ────────────────────────────────────────────────────────────────
  app.get("/api/daily", async (c) => {
    const day = dayNumber(ctx.now());
    const d = dailyChallenge(day);
    const res: DailyResponse = {
      day,
      levelId: d.level.id,
      name: d.level.name,
      mutators: d.mutators.map((m) => ({ id: m.id, name: m.name, desc: m.desc })),
      endsAt: new Date((day + 1) * 86_400_000).toISOString(),
    };
    const p = c.get("player");
    if (p) {
      const [row] = await ctx.db
        .select({ id: runs.id })
        .from(runs)
        .where(and(eq(runs.playerId, p.id), eq(runs.dailyDay, day), eq(runs.dailyOfficial, true)))
        .limit(1);
      res.attempted = !!row;
    }
    return c.json(res);
  });

  // ─── friends ──────────────────────────────────────────────────────────────
  const targetOf = async (raw: string, meId: string) => {
    if (!UUID_RE.test(raw)) throw new HttpError(404, "not_found", "Player not found");
    if (raw.toLowerCase() === meId) throw bad("You can't follow yourself");
    const [t] = await ctx.db.select({ id: players.id }).from(players).where(eq(players.id, raw)).limit(1);
    if (!t) throw new HttpError(404, "not_found", "Player not found");
    return t.id;
  };

  app.post("/api/follow/:playerId", async (c) => {
    const p = requirePlayer(c);
    rateLimit(ctx, (l) => l.writes, p.id);
    const target = await targetOf(c.req.param("playerId"), p.id);
    await ctx.db.insert(follows).values({ follower: p.id, followee: target }).onConflictDoNothing();
    const res: FollowResponse = { following: true };
    return c.json(res);
  });

  app.delete("/api/follow/:playerId", async (c) => {
    const p = requirePlayer(c);
    rateLimit(ctx, (l) => l.writes, p.id);
    const raw = c.req.param("playerId");
    if (UUID_RE.test(raw)) await ctx.db.delete(follows).where(and(eq(follows.follower, p.id), eq(follows.followee, raw)));
    const res: FollowResponse = { following: false };
    return c.json(res);
  });

  app.get("/api/players/search", async (c) => {
    const q = (c.req.query("q") ?? "").trim();
    if (q.length < 2 || q.length > 32) throw bad("q must be 2-32 characters");
    const me = c.get("player")?.id ?? "00000000-0000-0000-0000-000000000000";
    const pattern = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const rows = await ctx.db
      .select({
        id: players.id,
        name: players.name,
        following: sql<boolean>`exists (select 1 from follows f where f.follower = ${me}::uuid and f.followee = ${players.id})`,
      })
      .from(players)
      .where(and(ilike(players.name, pattern), ne(players.id, me)))
      .orderBy(asc(sql`length(${players.name})`), asc(players.name))
      .limit(20);
    const res: PlayerSearchResponse = { players: rows.map((r) => ({ id: r.id, name: r.name, following: !!r.following })) };
    return c.json(res);
  });

  // ─── achievements ─────────────────────────────────────────────────────────
  app.post("/api/achievements", async (c) => {
    const p = requirePlayer(c);
    rateLimit(ctx, (l) => l.writes, p.id);
    const body = await readJson(c);
    const ids = body.ids;
    if (!Array.isArray(ids) || ids.length > 100 || !ids.every((x): x is string => typeof x === "string" && ACH_RE.test(x))) {
      throw bad("ids must be an array of up to 100 achievement ids ([A-Za-z0-9_.:-], max 64 chars)");
    }
    const uniq = [...new Set(ids)];
    const added = uniq.length
      ? await ctx.db
          .insert(achievements)
          .values(uniq.map((id) => ({ playerId: p.id, achievementId: id })))
          .onConflictDoNothing()
          .returning({ id: achievements.achievementId })
      : [];
    const all = await ctx.db.select().from(achievements).where(eq(achievements.playerId, p.id)).orderBy(asc(achievements.unlockedAt));
    const res: AchievementsResponse = {
      added: added.map((a) => a.id),
      achievements: all.map((a) => ({ id: a.achievementId, unlockedAt: iso(a.unlockedAt) })),
    };
    return c.json(res);
  });
}
