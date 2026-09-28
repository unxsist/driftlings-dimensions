import { and, desc, eq, sql } from "drizzle-orm";
import { bodyLimit } from "hono/body-limit";
import { decodeInputs, SIM_VERSION } from "@lr/sim";
import {
  UGC_LIMITS,
  type LevelJSON,
  type LevelListResponse,
  type LevelSort,
  type LikeResponse,
  type PlayResponse,
  type PublishLevelResponse,
  type UserLevelDetail,
  type UserLevelSummary,
} from "@lr/net/types";
import { requirePlayer } from "../auth";
import type { App, Ctx } from "../context";
import { rateLimit } from "../context";
import { levelLikes, players, userLevels } from "../db/schema";
import { bad, decodeBase64, HttpError, iso, readJson, toBase64 } from "../http";
import { checkInputs, checkTicks, MAX_INPUT_BYTES, parseUgcId, validateLevelJSON } from "../levels";
import { isProfane, validateName } from "../names";
import { verifyOrThrow } from "./runs";

const PAGE_SIZE = 20;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

const summaryCols = {
  id: userLevels.id,
  name: userLevels.name,
  authorId: userLevels.authorId,
  authorName: players.name,
  likes: userLevels.likes,
  plays: userLevels.plays,
  featured: userLevels.featured,
  createdAt: userLevels.createdAt,
};

type SummaryRow = { id: number; name: string; authorId: string; authorName: string; likes: number; plays: number; featured: boolean; createdAt: Date };

function toSummary(r: SummaryRow, likedByMe?: boolean): UserLevelSummary {
  return {
    id: `ugc-${r.id}`,
    name: r.name,
    author: { id: r.authorId, name: r.authorName },
    likes: r.likes,
    plays: r.plays,
    featured: r.featured,
    createdAt: iso(r.createdAt),
    ...(likedByMe === undefined ? {} : { likedByMe }),
  };
}

function idParam(raw: string): number {
  const id = parseUgcId(raw);
  if (id === null) throw new HttpError(404, "not_found", "Level not found");
  return id;
}

export function ugcRoutes(app: App, ctx: Ctx): void {
  app.post(
    "/api/levels",
    bodyLimit({
      maxSize: UGC_LIMITS.maxPayloadBytes,
      onError: () => {
        throw new HttpError(413, "too_large", `Level payload exceeds ${UGC_LIMITS.maxPayloadBytes} bytes`);
      },
    }),
    async (c) => {
      const p = requirePlayer(c);
      rateLimit(ctx, (l) => l.publish, p.id);
      const body = await readJson(c);

      const nv = validateName(body.name, UGC_LIMITS.nameMin, UGC_LIMITS.nameMax);
      if (!nv.ok) throw bad(nv.error.replace("Name", "Level name"), "invalid_name");
      const { json, level } = validateLevelJSON(body.level, nv.name);
      if (json.hint && isProfane(json.hint)) throw bad("Please keep the hint friendly", "invalid_level");

      const replay = body.replay as { inputs?: unknown; ticks?: unknown } | undefined;
      if (!replay || typeof replay !== "object") throw bad("replay {inputs, ticks} is required: publishing needs a verified clear", "missing_replay");
      const ticks = checkTicks(replay.ticks, level);
      const bytes = decodeBase64(replay.inputs, MAX_INPUT_BYTES, "replay.inputs");
      const inputs = decodeInputs(bytes);
      checkInputs(inputs, level, ticks);

      // Vanilla rules: no perks, no skill-tree mods, so the published level is clearable by everyone.
      const result = await verifyOrThrow(ctx.verifier, { level, simVersion: SIM_VERSION, inputs, ticks, rewinds: 0, perks: [], mods: [] });
      if (result.saved < level.saveQuota) {
        throw new HttpError(422, "not_cleared", `Your replay saved ${result.saved}/${level.saveQuota} lemmings. Publishing requires a verified clear.`, {
          saved: result.saved,
          saveQuota: level.saveQuota,
        });
      }

      const [row] = await ctx.db
        .insert(userLevels)
        .values({ authorId: p.id, name: nv.name, levelJson: json, simVersion: SIM_VERSION, verifiedReplay: bytes, replayTicks: ticks })
        .returning();
      const res: PublishLevelResponse = {
        level: toSummary({ ...row!, authorName: p.name }),
      };
      return c.json(res, 201);
    },
  );

  app.get("/api/levels", async (c) => {
    const sort = (c.req.query("sort") ?? "new") as LevelSort;
    if (!["new", "top", "featured"].includes(sort)) throw bad("sort must be new, top or featured");
    const page = Number(c.req.query("page") ?? 0);
    if (!Number.isInteger(page) || page < 0 || page > 10_000) throw bad("page must be a non-negative integer");
    const me = c.get("player")?.id ?? null;

    const q = ctx.db
      .select({ ...summaryCols, liked: sql<boolean>`(${levelLikes.playerId} is not null)` })
      .from(userLevels)
      .innerJoin(players, eq(players.id, userLevels.authorId))
      .leftJoin(levelLikes, and(eq(levelLikes.levelId, userLevels.id), eq(levelLikes.playerId, me ?? NIL_UUID)))
      .$dynamic();
    if (sort === "featured") q.where(eq(userLevels.featured, true));
    const order =
      sort === "top"
        ? [desc(userLevels.likes), desc(userLevels.plays), desc(userLevels.id)]
        : [desc(userLevels.createdAt), desc(userLevels.id)];
    const rows = await q
      .orderBy(...order)
      .limit(PAGE_SIZE + 1)
      .offset(page * PAGE_SIZE);

    const res: LevelListResponse = {
      levels: rows.slice(0, PAGE_SIZE).map((r) => toSummary(r, me ? !!r.liked : undefined)),
      page,
      pageSize: PAGE_SIZE,
      hasMore: rows.length > PAGE_SIZE,
    };
    return c.json(res);
  });

  app.get("/api/levels/:id", async (c) => {
    const id = idParam(c.req.param("id"));
    const me = c.get("player")?.id ?? null;
    const [r] = await ctx.db
      .select({
        ...summaryCols,
        levelJson: userLevels.levelJson,
        simVersion: userLevels.simVersion,
        replay: userLevels.verifiedReplay,
        replayTicks: userLevels.replayTicks,
        liked: sql<boolean>`(${levelLikes.playerId} is not null)`,
      })
      .from(userLevels)
      .innerJoin(players, eq(players.id, userLevels.authorId))
      .leftJoin(levelLikes, and(eq(levelLikes.levelId, userLevels.id), eq(levelLikes.playerId, me ?? NIL_UUID)))
      .where(eq(userLevels.id, id))
      .limit(1);
    if (!r) throw new HttpError(404, "not_found", "Level not found");
    const level: LevelJSON = { ...r.levelJson, id: `ugc-${r.id}`, name: r.name };
    const res: UserLevelDetail = {
      ...toSummary(r, me ? !!r.liked : undefined),
      level,
      replay: { simVersion: r.simVersion, inputs: toBase64(r.replay), ticks: r.replayTicks },
    };
    return c.json(res);
  });

  app.post("/api/levels/:id/like", async (c) => {
    const p = requirePlayer(c);
    rateLimit(ctx, (l) => l.writes, p.id);
    const id = idParam(c.req.param("id"));
    const [exists] = await ctx.db.select({ id: userLevels.id }).from(userLevels).where(eq(userLevels.id, id)).limit(1);
    if (!exists) throw new HttpError(404, "not_found", "Level not found");

    const removed = await ctx.db
      .delete(levelLikes)
      .where(and(eq(levelLikes.playerId, p.id), eq(levelLikes.levelId, id)))
      .returning({ id: levelLikes.levelId });
    let liked = false;
    if (!removed.length) {
      await ctx.db.insert(levelLikes).values({ playerId: p.id, levelId: id }).onConflictDoNothing();
      liked = true;
    }
    // Recount instead of +/-1 so concurrent toggles can't drift.
    const [row] = await ctx.db
      .update(userLevels)
      .set({ likes: sql`(select count(*)::int from level_likes where level_id = ${id})` })
      .where(eq(userLevels.id, id))
      .returning({ likes: userLevels.likes });
    const res: LikeResponse = { liked, likes: row?.likes ?? 0 };
    return c.json(res);
  });

  app.post("/api/levels/:id/play", async (c) => {
    const p = requirePlayer(c);
    const id = idParam(c.req.param("id"));
    const [cur] = await ctx.db.select({ plays: userLevels.plays }).from(userLevels).where(eq(userLevels.id, id)).limit(1);
    if (!cur) throw new HttpError(404, "not_found", "Level not found");
    // Quietly ignore spammy repeat plays instead of erroring the game.
    if (ctx.limits && !ctx.limits.play.take(`${p.id}:${id}`)) {
      const res: PlayResponse = { plays: cur.plays };
      return c.json(res);
    }
    const [row] = await ctx.db
      .update(userLevels)
      .set({ plays: sql`${userLevels.plays} + 1` })
      .where(eq(userLevels.id, id))
      .returning({ plays: userLevels.plays });
    const res: PlayResponse = { plays: row?.plays ?? cur.plays };
    return c.json(res);
  });
}
