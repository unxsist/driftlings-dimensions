import type { DensityField } from "@lr/field";
import { Sim2, type Stats } from "./sim";
import type { Input, Level2 } from "./types";

export const SIM2_VERSION = 2;

export interface Replay2 {
  simVersion: number;
  levelId: string;
  inputs: Input[];
  ticks: number;
  /** The run's seed (lemmings' meanders and personalities). */
  seed?: number;
}

export interface Score2 {
  base: number;
  combo: number;
  bestChain: number;
  timeMult: number;
  skillMult: number;
  total: number;
  stars: 0 | 1 | 2 | 3;
  passed: boolean;
}

const COMBO_WINDOW = 40;

export function score2(level: Level2, stats: Stats, ticks: number): Score2 {
  const passed = stats.saved >= level.saveQuota;
  const chains: number[] = [];
  let len = 0, last = -1e9;
  for (const t of stats.exitTicks) {
    if (t - last <= COMBO_WINDOW) len++;
    else {
      if (len) chains.push(len);
      len = 1;
    }
    last = t;
  }
  if (len) chains.push(len);
  const combo = Math.round(chains.reduce((a, n) => a + (n > 1 ? 50 * n ** 1.5 : 0), 0));
  const allowed = Object.values(level.skills).reduce((a: number, n) => a + (n ?? 0), 0);
  const base = stats.saved * 1000;
  const timeMult = passed ? Math.min(2, Math.max(0.5, level.parTime / Math.max(1, ticks))) : 0.5;
  const skillMult = allowed ? 1 + (0.1 * Math.max(0, allowed - stats.skillsUsed)) / allowed : 1;
  const total = Math.round((base + combo) * timeMult * skillMult);
  let stars: 0 | 1 | 2 | 3 = 0;
  if (passed) {
    stars = 1;
    if (ticks <= level.parTime) stars = 2;
    if (stats.saved >= (level.perfect ?? level.lemmings)) stars = 3;
  }
  return { base, combo, bestChain: Math.max(0, ...chains), timeMult, skillMult, total, stars, passed };
}

/** Re-simulate a replay from the baked terrain. This is what the server runs to verify. */
export function runReplay2(level: Level2, field: DensityField, r: Replay2, echo: DensityField | null = null) {
  if (r.simVersion !== SIM2_VERSION) throw new Error(`Unsupported sim version ${r.simVersion}`);
  const sim = new Sim2(level, field.clone(), echo?.clone() ?? null, r.seed ?? 1);
  const inputs = [...r.inputs].sort((a, b) => a.tick - b.tick);
  let k = 0;
  const end = Math.min(level.timeLimit, r.ticks);
  while (!sim.finished && sim.tick < end) {
    while (k < inputs.length && inputs[k]!.tick <= sim.tick) sim.push(inputs[k++]!);
    sim.step();
  }
  return { sim, score: score2(level, sim.stats, sim.tick), hash: sim.hash() };
}
