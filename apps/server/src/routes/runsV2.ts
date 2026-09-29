import { and, eq, sql } from "drizzle-orm";
import { deserializeField, type DensityField } from "@lr/field";
import { decodeInputs } from "@lr/sim";
import { SIM2_VERSION, runReplay2, type Input, type Level2 } from "@lr/sim2";
import { MEADOW_BROOK } from "@lr/levels2";
import { requirePlayer } from "../auth";
import type { App, Ctx } from "../context";
import { rateLimit } from "../context";
import { queryRows } from "../db/client";
import { runs } from "../db/schema";
import { bad, decodeBase64, HttpError, isInt, readJson } from "../http";
import { MAX_INPUT_BYTES, MAX_INPUTS } from "../levels";

/** v2 levels (continuous sim on baked terrain). The baked bytes are the same file the game ships. */
const LEVELS: Record<string, { level: Level2; file: string }> = {
  [MEADOW_BROOK.id]: { level: MEADOW_BROOK, file: "meadow-brook.lrf" },
};
const fields = new Map<string, DensityField>();
async function fieldFor(id: string): Promise<DensityField> {
  let f = fields.get(id);
  if (!f) {
    const url = import.meta.resolve(`@lr/levels2/baked/${LEVELS[id]!.file}`);
    f = deserializeField(new Uint8Array(await Bun.file(new URL(url)).arrayBuffer()));
    fields.set(id, f);
  }
  return f;
}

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
    const entry = typeof levelId === "string" ? LEVELS[levelId] : undefined;
    if (!entry) throw new HttpError(404, "unknown_level", `Unknown v2 level "${String(levelId)}"`);
    if (typeof claimedScore !== "number" || !Number.isFinite(claimedScore)) throw bad("claimedScore must be a number");
    const { level } = entry;
    if (!isInt(body.ticks, 0, level.timeLimit + 1)) throw bad("ticks outside the level's time limit");
    const ticks = body.ticks as number;
    const inputs = decodeInputs(decodeBase64(body.inputs, MAX_INPUT_BYTES)) as Input[];
    if (inputs.length > MAX_INPUTS) throw new HttpError(413, "too_many_inputs", `At most ${MAX_INPUTS} inputs per replay`);
    for (const inp of inputs) {
      if (inp.tick < 0 || inp.tick > ticks) throw bad("Input tick outside the run", "invalid_inputs");
      if (inp.kind === "assign" && !isInt(inp.lemming, 0, level.lemmings - 1)) throw bad("Lemming index out of range", "invalid_inputs");
      if ((inp as { kind: string }).kind !== "assign" && inp.kind !== "nuke") throw bad("Unsupported input", "invalid_inputs");
    }

    const t0 = performance.now();
    const { sim, score: s } = runReplay2(level, await fieldFor(level.id), { simVersion: SIM2_VERSION, levelId: level.id, inputs, ticks });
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
        saved: sim.stats.saved, score: s.total, timeTicks: sim.tick, stars: s.stars, passed: s.passed, rewinds: 0, perkMult: 1,
        perks: [], mods: [], verified: true, dailyDay: null, dailyOfficial: false,
      })
      .returning({ id: runs.id });
    const best = Math.max(prevBest ?? -Infinity, s.total);
    const [rankRow] = await queryRows<{ n: number | string }>(
      ctx.db,
      sql`SELECT count(*) + 1 AS n FROM (SELECT player_id, max(score) AS best FROM runs WHERE level_id = ${level.id} AND verified GROUP BY player_id) t WHERE t.best > ${best}`,
    );
    return c.json({
      runId: row!.id, levelId: level.id, score: s.total, stars: s.stars, saved: sim.stats.saved, timeTicks: sim.tick, passed: s.passed, breakdown: s,
      personalBest: prevBest == null || s.total > prevBest, rank: Number(rankRow?.n ?? 1), verifyMs,
    });
  });
}
