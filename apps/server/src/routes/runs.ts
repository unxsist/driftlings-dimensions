import { and, eq, sql } from "drizzle-orm";
import { dayNumber } from "@lr/levels";
import { decodeInputs, SIM_VERSION, type SimMod } from "@lr/sim";
import type { ReplayResponse, ScoreMismatchBody, SubmitRunResponse } from "@lr/net/types";
import { MAX_REWINDS } from "@lr/net/types";
import { requirePlayer } from "../auth";
import type { App, Ctx } from "../context";
import { rateLimit } from "../context";
import { queryRows } from "../db/client";
import { players, runs } from "../db/schema";
import { bad, decodeBase64, HttpError, iso, isInt, readJson, toBase64, UUID_RE } from "../http";
import { checkInputs, checkTicks, MAX_INPUT_BYTES, resolveLevel, sanitizeMods, sanitizePerks } from "../levels";
import { VerifyBusyError, VerifyTimeoutError, type Verifier } from "../verify/pool";
import type { VerifyJob, VerifyResult } from "../verify/protocol";

/** Runs the pool and maps its failures onto HTTP errors. */
export function verifyOrThrow(verifier: Verifier, job: VerifyJob): Promise<VerifyResult> {
  return guardVerify(verifier.verify(job));
}

/** Map verifier failures (timeout, full queue, crash) to HTTP errors. */
export async function guardVerify<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof VerifyTimeoutError) throw new HttpError(422, "verify_timeout", "Replay took too long to verify");
    if (e instanceof VerifyBusyError) throw new HttpError(503, "busy", "Verifier is busy, try again shortly");
    throw new HttpError(422, "verify_failed", `Replay could not be verified: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function isUniqueViolation(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x && i < 4; x = (x as { cause?: unknown }).cause, i++) {
    const code = (x as { code?: unknown }).code;
    if (code === "23505") return true;
    if (x instanceof Error && /duplicate key|unique constraint/i.test(x.message)) return true;
  }
  return false;
}

export function runRoutes(app: App, ctx: Ctx): void {
  app.post("/api/runs", async (c) => {
    const p = requirePlayer(c);
    rateLimit(ctx, (l) => l.runs, p.id);
    const body = await readJson(c);

    const { levelId, simVersion, claimedScore, daily } = body;
    if (typeof levelId !== "string" || levelId.length > 64) throw bad("levelId is required");
    if (simVersion !== SIM_VERSION) throw new HttpError(409, "sim_version", `Server runs sim version ${SIM_VERSION}; please update the game`, { simVersion: SIM_VERSION });
    if (typeof claimedScore !== "number" || !Number.isFinite(claimedScore)) throw bad("claimedScore must be a number");
    if (daily !== undefined && daily !== null && !isInt(daily, 0, 1e7)) throw bad("daily must be a day number");

    const resolved = await resolveLevel(ctx.db, levelId);
    if (!resolved) throw new HttpError(404, "unknown_level", `Unknown level "${levelId}"`);
    const { level } = resolved;

    let dailyDay: number | null = null;
    if (resolved.kind === "daily") {
      if (typeof daily === "number" && daily !== resolved.day) throw bad("daily does not match levelId");
      dailyDay = resolved.day;
      if (dailyDay > dayNumber(ctx.now())) throw bad("That daily challenge has not started yet");
    } else if (typeof daily === "number") {
      throw bad(`daily is only valid with levelId "daily-${daily}"`);
    }

    const ticks = checkTicks(body.ticks, level);
    const bytes = decodeBase64(body.inputs, MAX_INPUT_BYTES);
    const inputs = decodeInputs(bytes);
    checkInputs(inputs, level, ticks);
    const rewinds = typeof body.rewinds === "number" && Number.isFinite(body.rewinds) ? Math.max(0, Math.min(MAX_REWINDS, Math.floor(body.rewinds))) : 0;
    const perks = sanitizePerks(body.perks);
    const mods = sanitizeMods(body.mods);

    const result = await verifyOrThrow(ctx.verifier, { level, simVersion: SIM_VERSION, inputs, ticks, rewinds, perks, mods });
    const s = result.score;
    if (Math.round(claimedScore) !== s.total) {
      const mismatch: ScoreMismatchBody = {
        error: "score_mismatch",
        message: `Claimed score ${claimedScore} does not match the verified score ${s.total}`,
        serverScore: s.total,
        breakdown: s,
      };
      return c.json(mismatch, 409);
    }

    const [prev] = await ctx.db
      .select({ best: sql<number | null>`max(${runs.score})` })
      .from(runs)
      .where(and(eq(runs.playerId, p.id), eq(runs.levelId, level.id)));
    const prevBest = prev?.best == null ? null : Number(prev.best);

    const values = {
      playerId: p.id,
      levelId: level.id,
      simVersion: SIM_VERSION,
      inputs: bytes,
      ticks,
      saved: result.saved,
      score: s.total,
      timeTicks: result.timeTicks,
      stars: s.stars,
      passed: s.passed,
      rewinds,
      perkMult: s.perkMult,
      perks,
      mods,
      verified: true,
      dailyDay,
      dailyOfficial: false,
    };

    // Daily: only the first submitted attempt on the day itself counts. The partial unique index
    // (player_id, daily_day) WHERE daily_official makes this race-safe.
    let row: { id: string } | undefined;
    let dailyOfficial = false;
    if (dailyDay !== null && dailyDay === dayNumber(ctx.now())) {
      const [already] = await ctx.db
        .select({ id: runs.id })
        .from(runs)
        .where(and(eq(runs.playerId, p.id), eq(runs.dailyDay, dailyDay), eq(runs.dailyOfficial, true)))
        .limit(1);
      if (!already) {
        try {
          [row] = await ctx.db.insert(runs).values({ ...values, dailyOfficial: true }).returning({ id: runs.id });
          dailyOfficial = true;
        } catch (e) {
          if (!isUniqueViolation(e)) throw e;
        }
      }
    }
    row ??= (await ctx.db.insert(runs).values(values).returning({ id: runs.id }))[0];

    const best = Math.max(prevBest ?? -Infinity, s.total);
    const [rankRow] = await queryRows<{ n: number | string }>(
      ctx.db,
      sql`SELECT count(*)::int AS n FROM (
            SELECT player_id, max(score) AS s FROM runs WHERE level_id = ${level.id} GROUP BY player_id
          ) b WHERE b.s > ${best}`,
    );

    const res: SubmitRunResponse = {
      runId: row!.id,
      levelId: level.id,
      score: s.total,
      stars: s.stars,
      saved: result.saved,
      timeTicks: result.timeTicks,
      passed: s.passed,
      breakdown: s,
      dailyOfficial,
      personalBest: prevBest === null || s.total > prevBest,
      rank: rankRow ? Number(rankRow.n) + 1 : null,
    };
    return c.json(res, 201);
  });

  app.get("/api/replays/:runId", async (c) => {
    const runId = c.req.param("runId");
    if (!UUID_RE.test(runId)) throw new HttpError(404, "not_found", "Replay not found");
    const [r] = await ctx.db
      .select({ run: runs, name: players.name })
      .from(runs)
      .innerJoin(players, eq(players.id, runs.playerId))
      .where(eq(runs.id, runId))
      .limit(1);
    if (!r) throw new HttpError(404, "not_found", "Replay not found");
    const run = r.run;
    const res: ReplayResponse = {
      runId: run.id,
      levelId: run.levelId,
      simVersion: run.simVersion,
      inputs: toBase64(run.inputs),
      ticks: run.ticks,
      rewinds: run.rewinds,
      perks: run.perks,
      mods: run.mods as SimMod[],
      perkMult: run.perkMult,
      player: { id: run.playerId, name: r.name },
      score: run.score,
      saved: run.saved,
      timeTicks: run.timeTicks,
      stars: run.stars,
      createdAt: iso(run.createdAt),
    };
    c.header("Cache-Control", "public, max-age=3600, immutable");
    return c.json(res);
  });
}
