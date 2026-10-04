import { Hono } from "hono";
import { LIMITS, type BestScore, type ClaimedResult, type LeaderboardEntry, type LeaderboardResponse, type LevelKey, type ReplayResponse, type RunResponse } from "@driftlings/net";
import type { AppEnv, Ctx } from "../context";
import { sql } from "../db";
import type { PreparedLevel, Replay, Verdict } from "../game";
import { needActive, rate } from "../guards";
import { fail, int, notFound, obj, readJson, str, version } from "../http";
import { recordPlay, resolveKey } from "../levelStore";
import { forgetStandings } from "../standings";

/** Verified runs, per-level leaderboards, and replays to watch. */
export const runs = new Hono<AppEnv>();

/** The claimed result from a request body. */
export function claimedOf(body: Record<string, unknown>): ClaimedResult {
  const c = obj(body, "claimed");
  return { saved: int(c, "saved"), score: int(c, "score"), ticks: int(c, "ticks") };
}

/** 409 unless the client plays the same simulation as the server. */
export function sameSim(ctx: Ctx, simVersion: string): void {
  if (simVersion !== ctx.game.simVersion) fail(409, "sim_outdated", "The game has been updated: reload to play the latest version.", { simVersion: ctx.game.simVersion });
}

/**
 * Decode and re-run a replay on a level, and check the client's claim against it exactly. A claim
 * that doesn't match is recorded in `run_mismatches` and refused.
 */
export async function verifyRun(ctx: Ctx, o: { levelKey: string; prepared: PreparedLevel; replay: string; claimed: ClaimedResult; playerId: string }): Promise<{ replay: Replay; verdict: Verdict }> {
  let replay: Replay;
  try {
    replay = ctx.game.decodeReplay(o.replay, o.prepared.level);
  } catch (e) {
    return fail(400, "bad_replay", `That replay doesn't read (${(e as Error).message}).`);
  }
  if (replay.seed !== 1) fail(400, "bad_replay", "Ranked runs are played with seed 1.");
  const { maxTicks } = ctx.game.limits(o.prepared.level);
  if (!(replay.ticks >= 1 && replay.ticks <= maxTicks)) fail(400, "bad_replay", "That run is longer than the level allows.");
  let verdict: Verdict;
  try {
    verdict = ctx.game.verify(o.prepared.level, replay);
  } catch (e) {
    return fail(400, "bad_replay", `That replay doesn't play (${(e as Error).message}).`);
  }
  // Only a whole run counts: the game sends one once the level is over, never before (cutting the
  // last Driftlings' stroll home would make it look quicker than it was).
  if (!verdict.complete || verdict.ticks !== replay.ticks) {
    fail(400, "run_unfinished", verdict.ticks < replay.ticks ? "That run goes on after the level is over." : "That run stops before the level is over: play it to the end.");
  }
  const c = o.claimed;
  if (c.saved !== verdict.saved || c.score !== verdict.score || c.ticks !== verdict.ticks) {
    const actual = { saved: verdict.saved, score: verdict.score, ticks: verdict.ticks, hash: verdict.hash };
    ctx.metrics.count("mismatch", "", ctx.now());
    await ctx.db.run(
      "INSERT INTO run_mismatches (player_id, level_key, claimed, actual, sim_version, fingerprint, replay, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      o.playerId, o.levelKey, JSON.stringify(c), JSON.stringify(actual), ctx.game.simVersion, o.prepared.fingerprint, o.replay, ctx.now(),
    );
    fail(409, "score_mismatch", "The server replayed that run and got a different result.");
  }
  return { replay, verdict };
}

/**
 * Keep a player's best cleared run on a level (better score, or same score in fewer ticks). A run
 * on a newer version of the level, or of the simulation, always replaces the old one.
 */
export function saveBest(ctx: Ctx, key: string, playerId: string, fingerprint: string, replay: string, v: Verdict) {
  return sql(
    `INSERT INTO best_scores (level_key, player_id, score, ticks, saved, replay, sim_version, fingerprint, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (level_key, player_id) DO UPDATE SET
       score = excluded.score, ticks = excluded.ticks, saved = excluded.saved, replay = excluded.replay,
       sim_version = excluded.sim_version, fingerprint = excluded.fingerprint, created_at = excluded.created_at
     WHERE excluded.fingerprint <> best_scores.fingerprint
        OR excluded.sim_version <> best_scores.sim_version
        OR excluded.score > best_scores.score
        OR (excluded.score = best_scores.score AND excluded.ticks < best_scores.ticks)`,
    key, playerId, v.score, v.ticks, v.saved, replay, ctx.game.simVersion, fingerprint, ctx.now(),
  );
}

interface BoardRow {
  rank: number;
  player_id: string;
  name: string;
  score: number;
  ticks: number;
  saved: number;
}

/**
 * The board: runs on the level as it is now (its fingerprint) under this simulation (its
 * version), by players in good standing, best first. Runs recorded under an older simulation
 * wait for `upgradeBoards()` to carry them over, or drop them.
 */
const RANKED = `WITH ranked AS (
  SELECT b.player_id, p.name, b.score, b.ticks, b.saved,
         ROW_NUMBER() OVER (ORDER BY b.score DESC, b.ticks ASC, b.created_at ASC, b.player_id ASC) AS rank
  FROM best_scores b JOIN players p ON p.id = b.player_id
  WHERE b.level_key = ? AND b.fingerprint = ? AND b.sim_version = ? AND p.banned = 0)`;

const entry = (r: BoardRow): LeaderboardEntry => ({ rank: r.rank, playerId: r.player_id, name: r.name, score: r.score, ticks: r.ticks, saved: r.saved });

async function total(ctx: Ctx, key: string, fingerprint: string): Promise<number> {
  const row = await ctx.db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM best_scores b JOIN players p ON p.id = b.player_id WHERE b.level_key = ? AND b.fingerprint = ? AND b.sim_version = ? AND p.banned = 0",
    key, fingerprint, ctx.game.simVersion,
  );
  return row?.n ?? 0;
}

async function myRow(ctx: Ctx, key: string, fingerprint: string, playerId: string): Promise<BoardRow | undefined> {
  return ctx.db.get<BoardRow>(`${RANKED} SELECT * FROM ranked WHERE player_id = ?`, key, fingerprint, ctx.game.simVersion, playerId);
}

export async function myBest(ctx: Ctx, key: string, fingerprint: string, playerId: string): Promise<BestScore | null> {
  const b = await ctx.db.get<{ score: number; ticks: number; saved: number; created_at: number }>(
    "SELECT score, ticks, saved, created_at FROM best_scores WHERE level_key = ? AND player_id = ? AND fingerprint = ? AND sim_version = ?",
    key, playerId, fingerprint, ctx.game.simVersion,
  );
  return b ? { score: b.score, ticks: b.ticks, saved: b.saved, at: b.created_at } : null;
}

runs.post("/api/runs", async (c) => {
  const ctx = c.get("ctx");
  const player = needActive(c);
  await rate(c, "runs", player.id);
  const body = await readJson(c.req.raw, LIMITS.runBody);
  const levelKey = str(body, "levelKey", { max: 80 });
  const replayText = str(body, "replay", { max: LIMITS.runBody });
  const claimed = claimedOf(body);
  const simVersion = version(body, "simVersion");
  const fingerprint = str(body, "fingerprint", { max: 128 });
  sameSim(ctx, simVersion);
  const level = await resolveKey(ctx, levelKey, player);
  if (fingerprint !== level.prepared.fingerprint) fail(409, "level_mismatch", "Your copy of this level differs from the server's: reload to get the latest.");
  ctx.metrics.count("run", "", ctx.now());
  const { verdict } = await verifyRun(ctx, { levelKey: level.key, prepared: level.prepared, replay: replayText, claimed, playerId: player.id });
  ctx.metrics.count("verified", "", ctx.now());
  if (verdict.passed) ctx.metrics.count("cleared", "", ctx.now());

  let improved = false;
  if (verdict.passed) {
    const [res] = await ctx.db.batch([saveBest(ctx, level.key, player.id, level.prepared.fingerprint, replayText, verdict)]);
    improved = (res?.changes ?? 0) > 0;
    if (improved) ctx.metrics.count("best", "", ctx.now());
    if (improved && !level.row) forgetStandings(ctx);
  }
  if (level.row) await recordPlay(ctx, player.id, level.row.code, verdict.passed);
  const best = await myBest(ctx, level.key, level.prepared.fingerprint, player.id);
  const me = best ? await myRow(ctx, level.key, level.prepared.fingerprint, player.id) : undefined;
  const out: RunResponse = {
    passed: verdict.passed,
    score: verdict.score,
    improved,
    best,
    rank: me?.rank ?? null,
    total: await total(ctx, level.key, level.prepared.fingerprint),
  };
  return c.json(out);
});

runs.get("/api/leaderboard/:levelKey", async (c) => {
  const ctx = c.get("ctx");
  const viewer = c.get("player");
  const level = await resolveKey(ctx, c.req.param("levelKey"), viewer);
  const fp = level.prepared.fingerprint;
  const rawLimit = Number(c.req.query("limit") ?? LIMITS.leaderboardDefault);
  const limit = Number.isInteger(rawLimit) ? Math.min(LIMITS.leaderboardMax, Math.max(1, rawLimit)) : LIMITS.leaderboardDefault;
  const sim = ctx.game.simVersion;
  const top = await ctx.db.all<BoardRow>(`${RANKED} SELECT * FROM ranked WHERE rank <= ? ORDER BY rank`, level.key, fp, sim, limit);
  const out: LeaderboardResponse = { levelKey: level.key, total: await total(ctx, level.key, fp), top: top.map(entry) };
  if (viewer) {
    const me = await myRow(ctx, level.key, fp, viewer.id);
    if (me) {
      out.me = entry(me);
      if (c.req.query("around") === "me") {
        const span = LIMITS.aroundSpan;
        const around = await ctx.db.all<BoardRow>(`${RANKED} SELECT * FROM ranked WHERE rank BETWEEN ? AND ? ORDER BY rank`, level.key, fp, sim, me.rank - span, me.rank + span);
        out.around = around.map(entry);
      }
    }
  }
  return c.json(out);
});

runs.get("/api/replays/:levelKey/:playerId", async (c) => {
  const ctx = c.get("ctx");
  const level = await resolveKey(ctx, c.req.param("levelKey"), c.get("player"));
  const playerId = c.req.param("playerId");
  const row = await ctx.db.get<{ replay: string; sim_version: string; fingerprint: string; score: number; ticks: number; saved: number; name: string; banned: number }>(
    "SELECT b.*, p.name, p.banned FROM best_scores b JOIN players p ON p.id = b.player_id WHERE b.level_key = ? AND b.player_id = ? AND b.fingerprint = ? AND b.sim_version = ?",
    level.key, playerId, level.prepared.fingerprint, ctx.game.simVersion,
  );
  if (!row || row.banned) return notFound("That run");
  const out: ReplayResponse = {
    levelKey: level.key as LevelKey,
    playerId,
    name: row.name,
    replay: row.replay,
    simVersion: row.sim_version,
    fingerprint: row.fingerprint,
    score: row.score,
    ticks: row.ticks,
    saved: row.saved,
  };
  c.header("Cache-Control", "public, max-age=60");
  return c.json(out);
});
