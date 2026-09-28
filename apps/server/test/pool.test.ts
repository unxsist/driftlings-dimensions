import { describe, expect, it } from "bun:test";
import { SIM_VERSION } from "@lr/sim";
import { VerifyPool, VerifyTimeoutError } from "../src/verify/pool";
import { solvedReplay } from "./helpers";

const { level, inputs, ticks } = solvedReplay("meadow-2");
const job = { level, simVersion: SIM_VERSION, inputs, ticks, rewinds: 0, perks: [], mods: [] };

describe("verify pool", () => {
  it("verifies concurrently and deterministically", async () => {
    const pool = new VerifyPool({ size: 2, timeoutMs: 10_000 });
    const results = await Promise.all([pool.verify(job), pool.verify(job), pool.verify(job)]);
    expect(new Set(results.map((r) => r.hash)).size).toBe(1);
    expect(results[0]!.saved).toBeGreaterThanOrEqual(level.saveQuota);
    await expect(pool.verify({ ...job, simVersion: 999 })).rejects.toThrow(/sim version/i);
    pool.close();
  });

  it("kills a worker that exceeds the time budget", async () => {
    const pool = new VerifyPool({ size: 1, timeoutMs: 300, workerUrl: new URL("./fixtures/hang-worker.ts", import.meta.url).href });
    const t = performance.now();
    await expect(pool.verify(job)).rejects.toBeInstanceOf(VerifyTimeoutError);
    expect(performance.now() - t).toBeLessThan(2000);
    // The replacement worker hangs too, but the pool keeps answering (with timeouts).
    await expect(pool.verify(job)).rejects.toBeInstanceOf(VerifyTimeoutError);
    pool.close();
  });
});
