import { runReplay, SIM_MODS, type SimMod } from "@lr/sim";
import type { VerifyJob, VerifyResult } from "./protocol";

/** Pure re-simulation; used by the worker (and directly when workers are disabled). */
export function verifyJob(job: VerifyJob): VerifyResult {
  const mods = job.mods.filter((m): m is SimMod => (SIM_MODS as readonly string[]).includes(m));
  const { sim, hash, score } = runReplay(job.level, {
    simVersion: job.simVersion,
    levelId: job.level.id,
    inputs: job.inputs,
    ticks: job.ticks,
    rewinds: job.rewinds,
    perks: job.perks,
    mods,
  });
  return { saved: sim.stats.saved, timeTicks: sim.tick, finished: sim.finished, hash, score };
}
