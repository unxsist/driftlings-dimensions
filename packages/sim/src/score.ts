import type { SimStats } from "./sim";

/** Exits within this many ticks of each other extend a combo chain. */
export const COMBO_WINDOW = 40;

export interface ScoreInput {
  stats: SimStats;
  lemmings: number;
  saveQuota: number;
  ticks: number;
  parTime: number;
  skillsAllowed: number;
  perkMult?: number;
  rewinds?: number;
  gemValue?: number;
}

export interface ScoreBreakdown {
  base: number;
  combo: number;
  bestChain: number;
  collect: number;
  timeMult: number;
  skillMult: number;
  goldenMult: number;
  perkMult: number;
  rewindMult: number;
  total: number;
  stars: 0 | 1 | 2 | 3;
  passed: boolean;
}

export function comboChains(exitTicks: readonly number[]): number[] {
  const chains: number[] = [];
  let len = 0;
  let last = -Infinity;
  for (const t of exitTicks) {
    if (t - last <= COMBO_WINDOW) len++;
    else {
      if (len) chains.push(len);
      len = 1;
    }
    last = t;
  }
  if (len) chains.push(len);
  return chains;
}

/** The one scoring function; client, server verifier and leaderboards all call this. */
export function computeScore(inp: ScoreInput): ScoreBreakdown {
  const { stats } = inp;
  const passed = stats.saved >= inp.saveQuota && !(stats.vipLost > 0);
  const base = stats.saved * 1000;
  const chains = comboChains(stats.exitTicks);
  const combo = Math.round(chains.reduce((a, n) => a + (n > 1 ? 50 * n ** 1.5 : 0), 0));
  const collect = stats.gems * (inp.gemValue ?? 200) + (stats.vipSaved ?? 0) * 750;
  const timeMult = passed ? Math.min(2, Math.max(0.5, inp.parTime / Math.max(1, inp.ticks))) : 0.5;
  const skillMult = inp.skillsAllowed > 0 ? 1 + (0.1 * Math.max(0, inp.skillsAllowed - stats.skillsUsed)) / inp.skillsAllowed : 1;
  const goldenMult = 1.25 ** stats.golden;
  const perkMult = inp.perkMult ?? 1;
  const rewindMult = Math.max(0.5, 1 - 0.03 * (inp.rewinds ?? 0));
  const total = Math.round((base + combo + collect) * timeMult * skillMult * goldenMult * perkMult * rewindMult);
  let stars: 0 | 1 | 2 | 3 = 0;
  if (passed) {
    stars = 1;
    if (inp.ticks <= inp.parTime) stars = 2;
    if (stats.saved === inp.lemmings || (stats.gems + stats.golden > 0 && stars === 2)) stars = 3;
  }
  return { base, combo, bestChain: Math.max(0, ...chains), collect, timeMult, skillMult, goldenMult, perkMult, rewindMult, total, stars, passed };
}
