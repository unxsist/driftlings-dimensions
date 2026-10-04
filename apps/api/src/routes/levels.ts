import { Hono, type Context } from "hono";
import {
  LIMITS, REPORT_REASONS, WORLDS,
  type DeleteLevelResponse, type LevelDetailResponse, type LevelListResponse, type LevelTab, type LikeResponse,
  type PlayResponse, type Problem, type PublishResponse, type ReportReason, type ReportResponse, type ThumbResponse, type World,
} from "@driftlings/net";
import { BLOB_KEY } from "../blobs";
import type { AppEnv, Ctx, PlayerRow } from "../context";
import { base32Code, base64url, sha256hex } from "../crypto";
import { sql, type Param } from "../db";
import { ipHash, needActive, needPlayer, rate } from "../guards";
import { badRequest, bool, fail, notFound, readBytes, readJson, str, version } from "../http";
import { LEVEL_SELECT, canSee, cardOf, codeParam, hotScore, levelByCode, preparedOf, recordPlay, recount, thumbUrl, type LevelWithAuthor } from "../levelStore";
import { WORLDS_TEXT, cardText, guardSpec, wordProblems } from "../specGuard";
import { claimedOf, myBest, sameSim, saveBest, verifyRun } from "./runs";

/** Community levels: publish, browse, play, like, report, and their thumbnails. */
export const levels = new Hono<AppEnv>();

type C = Context<AppEnv>;
const DAY = 86_400;
const SMALL = 4 * 1024;

/** The level at `:code` if this viewer may see it, else 404. */
async function visibleLevel(c: C): Promise<LevelWithAuthor> {
  const ctx = c.get("ctx");
  const row = await levelByCode(ctx, codeParam(c.req.param("code") ?? ""));
  if (!row || !canSee(row, c.get("player"))) return notFound("That level");
  return row;
}

/** Live levels only (for likes, plays and reports). */
async function liveLevel(c: C): Promise<LevelWithAuthor> {
  const row = await visibleLevel(c);
  return row.status === "live" ? row : notFound("That level");
}

/* ------------------------------------------------------------------ publish */

levels.post("/api/levels", async (c) => {
  const ctx = c.get("ctx");
  const player = needActive(c);
  const body = await readJson(c.req.raw, LIMITS.levelBody);
  const simVersion = version(body, "simVersion");
  const replay = str(body, "replay", { max: LIMITS.levelBody });
  const claimed = claimedOf(body);

  const { spec, problems } = guardSpec(body.spec);
  if (problems.length) fail(422, "invalid_level", "The level isn't quite right yet.", { problems });
  const words = wordProblems(spec);
  if (words.length) fail(422, "profanity", "Let's keep it kind: please change the highlighted wording.", { problems: words });

  const ip = await ipHash(c);
  const quotas: [string, number][] = [[`publish:p:${player.id}`, LIMITS.publishPerDay], [`publish:ip:${ip}`, LIMITS.publishPerIpPerDay]];
  for (const [key, max] of quotas) {
    if ((await ctx.limiter.used(key, DAY)) >= max) {
      const retryAfter = DAY - (Math.floor(ctx.now() / 1000) % DAY);
      fail(429, "quota", `That's ${max} islands shared today: come back tomorrow for more.`, { retryAfter });
    }
  }

  sameSim(ctx, simVersion);
  const found = ctx.game.validate(spec);
  if (found.some((p) => p.level === "error")) fail(422, "invalid_level", "The level isn't quite right yet.", { problems: found });
  let prepared;
  try {
    prepared = ctx.game.compile(spec);
  } catch (e) {
    // levels3 throws a LevelError carrying its problems; anything else becomes one problem.
    const listed = (e as { problems?: unknown }).problems;
    const problems = Array.isArray(listed) && listed.length ? (listed as Problem[]) : [{ code: "compile", level: "error" as const, text: (e as Error).message }];
    return fail(422, "invalid_level", "The level doesn't compile.", { problems });
  }
  const { verdict } = await verifyRun(ctx, { levelKey: "u:new", prepared, replay, claimed, playerId: player.id });
  if (!verdict.passed) fail(422, "not_cleared", "Clear your island once (bring enough Driftlings home) before you share it.");

  const { title, about } = cardText(spec);
  const now = ctx.now();
  const world = spec.world as World;
  for (let attempt = 0; ; attempt++) {
    const code = base32Code(ctx.random, 8);
    try {
      await ctx.db.batch([
        sql(
          `INSERT INTO levels (code, author_id, title, title_lc, about, world, spec, compiled, fingerprint, sim_version, status,
             hot, author_replay, author_score, ip_hash, created_at, updated_at, published_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, ?, ?, ?, ?, ?, ?)`,
          code, player.id, title, title.toLowerCase(), about, world, JSON.stringify(spec), JSON.stringify(prepared.level),
          prepared.fingerprint, ctx.game.simVersion, hotScore(0, 0, 0, now, now), replay, verdict.score, ip, now, now, now,
        ),
        saveBest(ctx, `u:${code}`, player.id, prepared.fingerprint, replay, verdict),
      ]);
      for (const [key, max] of quotas) await ctx.limiter.take(key, max, DAY);
      ctx.metrics.count("publish", "", now);
      const out: PublishResponse = { code, url: `/l/${code}`, fingerprint: prepared.fingerprint };
      return c.json(out, 201);
    } catch (e) {
      if (attempt >= 5 || !/UNIQUE constraint failed: levels\.code/i.test(String((e as Error).message))) throw e;
    }
  }
});

/* ------------------------------------------------------------------ browse */

const TABS: readonly LevelTab[] = ["new", "top", "hot", "featured", "mine"];

/** Each tab's order (all descending, so a cursor is "strictly after these values"). */
const ORDER: Record<LevelTab, string[]> = {
  new: ["l.published_at", "l.code"],
  top: ["l.likes", "l.published_at", "l.code"],
  hot: ["l.hot", "l.published_at", "l.code"],
  featured: ["l.featured_at", "l.code"],
  mine: ["l.created_at", "l.code"],
};

/** Words for FTS5: each a quoted prefix ("moss"*), all of them required. */
function ftsQuery(q: string): string | null {
  const words = q.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 8);
  return words.length ? words.map((w) => `"${w}"*`).join(" ") : null;
}

function cursorOf(row: object, cols: string[]): string {
  return base64url(new TextEncoder().encode(JSON.stringify(cols.map((col) => (row as Record<string, unknown>)[col.slice(2)]))));
}

function readCursor(raw: string, n: number): Param[] {
  try {
    const bin = atob(raw.replace(/-/g, "+").replace(/_/g, "/"));
    const v = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)))) as unknown;
    if (Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" || typeof x === "string")) return v as Param[];
  } catch {
    /* fall through */
  }
  return badRequest("That page cursor isn't valid.");
}

levels.get("/api/levels", async (c) => {
  const ctx = c.get("ctx");
  const viewer = c.get("player");
  const tab = (c.req.query("tab") ?? "new") as LevelTab;
  if (!TABS.includes(tab)) badRequest("tab is new, top, hot, featured or mine.");
  const where: string[] = [];
  const params: Param[] = [];
  if (tab === "mine") {
    const me = needPlayer(c);
    where.push("l.author_id = ?", "l.status <> 'removed'");
    params.push(me.id);
  } else {
    where.push("l.status = 'live'", "p.banned = 0");
    if (tab === "featured") where.push("l.featured = 1");
  }
  const world = c.req.query("world");
  if (world) {
    if (!WORLDS.includes(world as World)) badRequest(`world is ${WORLDS_TEXT}.`);
    where.push("l.world = ?");
    params.push(world);
  }
  const q = (c.req.query("q") ?? "").slice(0, 100).trim();
  if (q) {
    const match = ftsQuery(q);
    const asCode = /^[A-Za-z0-9-]{8,9}$/.test(q) ? q.toUpperCase().replace(/-/g, "") : null;
    if (match) {
      where.push(`(l.code IN (SELECT code FROM levels_fts WHERE levels_fts MATCH ?)${asCode ? " OR l.code = ?" : ""})`);
      params.push(match);
      if (asCode) params.push(asCode);
    }
  }
  const cols = ORDER[tab];
  const cursor = c.req.query("cursor");
  if (cursor) {
    where.push(`(${cols.join(", ")}) < (${cols.map(() => "?").join(", ")})`);
    params.push(...readCursor(cursor, cols.length));
  }
  const rows = await ctx.db.all<LevelWithAuthor>(
    `${LEVEL_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${cols.map((col) => `${col} DESC`).join(", ")} LIMIT ?`,
    ...params, LIMITS.pageSize + 1,
  );
  const more = rows.length > LIMITS.pageSize;
  const page = rows.slice(0, LIMITS.pageSize);
  const out: LevelListResponse = {
    levels: page.map((r) => cardOf(r, tab === "mine" || viewer?.role === "admin")),
    next: more ? cursorOf(page[page.length - 1]!, cols) : null,
  };
  return c.json(out);
});

levels.get("/api/levels/:code", async (c) => {
  const ctx = c.get("ctx");
  const viewer = c.get("player");
  const row = await visibleLevel(c);
  const prepared = await preparedOf(ctx, row);
  const liked = viewer ? await ctx.db.get("SELECT 1 FROM likes WHERE player_id = ? AND level_code = ?", viewer.id, row.code) : undefined;
  const out: LevelDetailResponse = {
    level: { ...cardOf(row, false), about: row.about, status: row.status, reviewed: row.reviewed === 1 },
    spec: JSON.parse(row.spec),
    compiled: prepared.level,
    fingerprint: prepared.fingerprint,
    simVersion: ctx.game.simVersion,
    authorScore: row.author_score,
    myLike: !!liked,
    myBest: viewer ? await myBest(ctx, `u:${row.code}`, prepared.fingerprint, viewer.id) : null,
  };
  return c.json(out);
});

/* ------------------------------------------------------------------ likes, plays, reports */

levels.post("/api/levels/:code/like", async (c) => {
  const ctx = c.get("ctx");
  const player = needActive(c);
  await rate(c, "writes", player.id);
  const row = await liveLevel(c);
  const removed = await ctx.db.run("DELETE FROM likes WHERE player_id = ? AND level_code = ?", player.id, row.code);
  const liked = removed.changes === 0;
  await ctx.db.batch([
    ...(liked ? [sql("INSERT OR IGNORE INTO likes (player_id, level_code, created_at) VALUES (?, ?, ?)", player.id, row.code, ctx.now())] : []),
    recount(row.code),
  ]);
  if (liked) ctx.metrics.count("like", "", ctx.now());
  const n = await ctx.db.get<{ likes: number }>("SELECT likes FROM levels WHERE code = ?", row.code);
  const out: LikeResponse = { liked, likes: n?.likes ?? 0 };
  return c.json(out);
});

levels.post("/api/levels/:code/play", async (c) => {
  const ctx = c.get("ctx");
  const player = needActive(c);
  await rate(c, "writes", player.id);
  const body = await readJson(c.req.raw, SMALL);
  const cleared = body.cleared === undefined ? false : bool(body, "cleared");
  const row = await liveLevel(c);
  const out: PlayResponse = await recordPlay(ctx, player.id, row.code, cleared);
  return c.json(out);
});

/** Hours an account must exist, and levels it must have cleared, before one report hides a level. */
const ESTABLISHED_MS = 24 * 3_600_000;
const ESTABLISHED_CLEARS = 3;
/** Open reports that hide a level on their own (also the bar for levels a moderator has reviewed). */
const REPORTS_TO_HIDE = 3;

/** An account old and active enough that its single report is trusted. */
async function established(ctx: Ctx, p: PlayerRow): Promise<boolean> {
  if (ctx.now() - p.created_at < ESTABLISHED_MS) return false;
  const row = await ctx.db.get<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM plays WHERE player_id = ?1 AND cleared = 1)
          + (SELECT COUNT(*) FROM best_scores WHERE player_id = ?1 AND level_key LIKE 'c:%') AS n`,
    p.id,
  );
  return (row?.n ?? 0) >= ESTABLISHED_CLEARS;
}

levels.post("/api/levels/:code/report", async (c) => {
  const ctx = c.get("ctx");
  const player = needActive(c);
  await rate(c, "reports", player.id);
  const body = await readJson(c.req.raw, SMALL);
  const reason = str(body, "reason", { max: 20 }) as ReportReason;
  if (!REPORT_REASONS.includes(reason)) badRequest(`reason is one of ${REPORT_REASONS.join(", ")}.`);
  const note = str(body, "note", { max: LIMITS.reportNoteMax, optional: true }).trim();
  const row = await liveLevel(c);
  if (row.author_id === player.id) badRequest("You can't report your own island (you can delete it).");
  try {
    await ctx.db.run("INSERT INTO reports (level_code, reporter_id, reason, note, status, created_at) VALUES (?, ?, ?, ?, 'open', ?)", row.code, player.id, reason, note, ctx.now());
  } catch (e) {
    if (/UNIQUE constraint failed/i.test(String((e as Error).message))) fail(409, "already_reported", "You've reported this island already. Thank you!");
    throw e;
  }
  ctx.metrics.count("report", "", ctx.now());
  const open = (await ctx.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM reports WHERE level_code = ? AND status = 'open'", row.code))?.n ?? 0;
  const trusted = !row.reviewed && (await established(ctx, player));
  let hidden = false;
  if (open >= REPORTS_TO_HIDE || trusted) {
    const why = open >= REPORTS_TO_HIDE ? `${open} reports` : "a report from an established player";
    const [res] = await ctx.db.batch([
      sql("UPDATE levels SET status = 'hidden', updated_at = ? WHERE code = ? AND status = 'live'", ctx.now(), row.code),
      sql("INSERT INTO mod_actions (actor_id, action, target_kind, target, note, created_at) SELECT NULL, 'auto_hide', 'level', ?, ?, ? WHERE changes() > 0", row.code, why, ctx.now()),
    ]);
    hidden = (res?.changes ?? 0) > 0;
    if (hidden) ctx.metrics.count("hide", "", ctx.now());
  }
  const out: ReportResponse = { reported: true, hidden };
  return c.json(out, 201);
});

levels.delete("/api/levels/:code", async (c) => {
  const ctx = c.get("ctx");
  const player = needPlayer(c);
  const row = await levelByCode(ctx, codeParam(c.req.param("code")));
  if (!row || !canSee(row, player)) return notFound("That level");
  const admin = player.role === "admin" && !player.banned;
  if (row.author_id !== player.id && !admin) fail(403, "forbidden", "Only the author or a moderator can remove an island.");
  const now = ctx.now();
  await ctx.db.batch([
    sql("UPDATE levels SET status = 'removed', featured = 0, updated_at = ? WHERE code = ?", now, row.code),
    sql("UPDATE reports SET status = 'actioned' WHERE level_code = ? AND status = 'open'", row.code),
    sql(
      "INSERT INTO mod_actions (actor_id, action, target_kind, target, note, created_at) VALUES (?, ?, 'level', ?, '', ?)",
      player.id, row.author_id === player.id ? "delete" : "remove", row.code, now,
    ),
  ]);
  ctx.metrics.count("remove", "", now);
  const out: DeleteLevelResponse = { status: "removed" };
  return c.json(out);
});

/* ------------------------------------------------------------------ thumbnails */

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** "webp" or "png" from the file's first bytes, or null. */
export function imageKind(b: Uint8Array): "webp" | "png" | null {
  if (b.length >= 8 && PNG.every((x, k) => b[k] === x)) return "png";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 16 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP" && ascii(12, 15) === "VP8") return "webp";
  return null;
}

levels.put("/api/levels/:code/thumb", async (c) => {
  const ctx = c.get("ctx");
  const player = needActive(c);
  const row = await levelByCode(ctx, codeParam(c.req.param("code")));
  if (!row || !canSee(row, player) || row.status === "removed") return notFound("That level");
  if (row.author_id !== player.id) fail(403, "forbidden", "Only the author can set the picture.");
  await rate(c, "thumbs", player.id);
  const bytes = await readBytes(c.req.raw, LIMITS.thumbBytes);
  const kind = imageKind(bytes);
  if (!kind) fail(415, "bad_image", "Pictures are WebP or PNG.");
  const key = `${row.code.toLowerCase()}-${(await sha256hex(bytes)).slice(0, 16)}.${kind}`;
  await ctx.blobs.put(key, bytes, `image/${kind}`);
  await ctx.db.run("UPDATE levels SET thumb_key = ?, updated_at = ? WHERE code = ?", key, ctx.now(), row.code);
  if (row.thumb_key && row.thumb_key !== key) await ctx.blobs.delete(row.thumb_key);
  const out: ThumbResponse = { thumb: thumbUrl(key)! };
  return c.json(out);
});

levels.get("/api/thumbs/:key", async (c) => {
  const ctx = c.get("ctx");
  const key = c.req.param("key");
  if (!BLOB_KEY.test(key)) return notFound("That picture");
  const blob = await ctx.blobs.get(key);
  if (!blob) return notFound("That picture");
  return c.body(blob.body as Uint8Array<ArrayBuffer>, 200, {
    "Content-Type": blob.contentType,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  });
});
