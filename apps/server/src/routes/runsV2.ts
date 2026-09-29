import { and, eq, sql } from "drizzle-orm";
import { SIM2_VERSION, SKILLS, type Input } from "@lr/sim2";
import { LEVELS2 } from "../verify/run2";
import { guardVerify } from "./runs";
import { requirePlayer } from "../auth";
import type { App, Ctx } from "../context";
import { rateLimit } from "../context";
import { queryRows } from "../db/client";
import { runs } from "../db/schema";
import { bad, decodeBase64, HttpError, isInt, readJson } from "../http";
import { MAX_INPUT_BYTES, MAX_INPUTS } from "../levels";

/**
 * POST /api/v2/runs: like /api/runs, but re-simulated with sim v2. Stored in the same
 * runs table, so leaderboards and replays work unchanged (GET /api/leaderboards/:levelId).
 */
export function runV2Routes(app: App, ctx: Ctx): void {
  app.post("/api/v2/runs", async (c) => {
    const p = requirePlayer(c);
    rateLimit(ctx, (l) => l.runs, p.id);
    const body = await readJson(c);
    const { levelId, simVersion, claimedScore } = body;
    if (simVersion !== SIM2_VERSION) throw new HttpError(409, "sim_version", `This endpoint runs sim version ${SIM2_VERSION}`, { simVersion: SIM2_VERSION });
    const entry = typeof levelId === "string" ? LEVELS2[levelId] : undefined;
    if (!entry) throw new HttpError(404, "unknown_level", `Unknown v2 level "${String(levelId)}"`);
    if (typeof claimedScore !== "number" || !Number.isFinite(claimedScore)) throw bad("claimedScore must be a number");
    const { level } = entry;
    if (!isInt(body.ticks, 0, level.timeLimit + 1)) throw bad("ticks outside the level's time limit");
    const ticks = body.ticks as number;
    let inputs: Input[];
    try {
      inputs = JSON.parse(new TextDecoder().decode(decodeBase64(body.inputs, MAX_INPUT_BYTES))) as Input[];
      if (!Array.isArray(inputs)) throw new Error();
    } catch {
      throw bad("inputs must be base64 JSON", "invalid_inputs");
    }
    if (inputs.length > MAX_INPUTS) throw new HttpError(413, "too_many_inputs", `At most ${MAX_INPUTS} inputs per replay`);
    for (const inp of inputs) {
      if (inp.tick < 0 || inp.tick > ticks) throw bad("Input tick outside the run", "invalid_inputs");
      if (inp.kind === "assign" && (!isInt(inp.lemming, 0, level.lemmings - 1) || !(SKILLS as readonly string[]).includes(inp.skill))) throw bad("Bad assignment", "invalid_inputs");
      if ((inp as { kind: string }).kind !== "assign" && inp.kind !== "nuke") throw bad("Unsupported input", "invalid_inputs");
    }

    const t0 = performance.now();
    const { saved, timeTicks, score: s } = await guardVerify(ctx.verifier.verify2({ v2: true, levelId: level.id, inputs, ticks, seed: isInt(body.seed, 0, 0xffffffff) ? (body.seed as number) : 1 }));
    const verifyMs = Math.round(performance.now() - t0);
    if (Math.round(claimedScore) !== s.total) {
      return c.json({ error: "score_mismatch", message: `Claimed score ${claimedScore} does not match the verified score ${s.total}`, serverScore: s.total, breakdown: s }, 409);
    }

    const [prev] = await ctx.db.select({ best: sql<number | null>`max(${runs.score})` }).from(runs).where(and(eq(runs.playerId, p.id), eq(runs.levelId, level.id)));
    const prevBest = prev?.best == null ? null : Number(prev.best);
    const [row] = await ctx.db
      .insert(runs)
      .values({
        playerId: p.id, levelId: level.id, simVersion: SIM2_VERSION, inputs: decodeBase64(body.inputs, MAX_INPUT_BYTES), ticks,
        saved, score: s.total, timeTicks, stars: s.stars, passed: s.passed, rewinds: 0, perkMult: 1,
        perks: [], mods: [], verified: true, dailyDay: null, dailyOfficial: false,
      })
      .returning({ id: runs.id });
    const best = Math.max(prevBest ?? -Infinity, s.total);
    const [rankRow] = await queryRows<{ n: number | string }>(
      ctx.db,
      sql`SELECT count(*) + 1 AS n FROM (SELECT player_id, max(score) AS best FROM runs WHERE level_id = ${level.id} AND verified GROUP BY player_id) t WHERE t.best > ${best}`,
    );
    return c.json({
      runId: row!.id, levelId: level.id, score: s.total, stars: s.stars, saved, timeTicks, passed: s.passed, breakdown: s,
      personalBest: prevBest == null || s.total > prevBest, rank: Number(rankRow?.n ?? 1), verifyMs,
    });
  });
}
