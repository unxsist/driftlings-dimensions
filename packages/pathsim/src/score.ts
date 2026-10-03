import { isqrt } from "./detMath";
import type { Stats } from "./sim";
import type { PathLevel, Skill } from "./types";

/**
 * Score: the saves, how quickly (against par), how cleverly (links opened, heroes, skills
 * left unused, saves arriving in quick chains), which way (hard and secret routes, things
 * collected) and how completely (the perfect bonus). Stars: 1 for the quota, then the level's
 * two thresholds. Integer-only, so a server re-checking a run gets exactly the same score.
 */
export interface Score3 {
  saved: number;
  base: number;
  time: number;
  technique: number;
  route: number;
  perfect: number;
  total: number;
  /** The time multiplier (display only: `time` is worked out in whole thousandths). */
  timeMult: number;
  bestChain: number;
  stars: 0 | 1 | 2 | 3;
  passed: boolean;
  /** The score's lines: `code` names each for the game to say in the player's words, `label` is the English. */
  lines: { code: "home" | "quick" | "slow" | "technique" | "route" | "perfect"; label: string; points: number }[];
}

const CHAIN_WINDOW = 40;

export function score3(level: PathLevel, stats: Stats, ticks: number, skillsLeft: Partial<Record<Skill, number>>): Score3 {
  const passed = stats.saved >= level.saveQuota;
  const base = stats.saved * 1000;
  // Quicker than par pays, up to double; slower costs, down to half (in thousandths).
  const milli = passed ? Math.max(500, Math.min(2000, Math.trunc((level.parTime * 1000) / Math.max(1, ticks)))) : 500;
  const time = stats.saved * (milli - 1000);
  const timeMult = milli / 1000;
  // Chains: saves arriving within a moment of each other.
  let bestChain = 1, chain = 1, chainPts = 0;
  const t = stats.exitTicks;
  for (let k = 1; k <= t.length; k++) {
    if (k < t.length && t[k]! - t[k - 1]! <= CHAIN_WINDOW) chain++;
    else {
      // 40 · chain^1.5, rounded: (√(6400·chain³) + 1) / 2, in whole numbers.
      if (chain > 1) chainPts += (isqrt(6400 * chain * chain * chain) + 1) >> 1;
      bestChain = Math.max(bestChain, chain);
      chain = 1;
    }
  }
  const unused = Object.values(skillsLeft).reduce((a, b) => a + (b ?? 0), 0);
  const technique = passed ? stats.linksOpened * 250 + stats.heroes * 600 + unused * 80 + chainPts : 0;
  const route = passed ? stats.routes[1] * 120 + stats.routes[2] * 250 + stats.collected * 750 : 0;
  const perfect = passed && stats.saved >= (level.perfect ?? level.driftlings) ? 2000 : 0;
  const total = Math.max(0, base + time + technique + route + perfect);
  const stars: 0 | 1 | 2 | 3 = !passed ? 0 : total >= level.stars[1] ? 3 : total >= level.stars[0] ? 2 : 1;
  const lines: Score3["lines"] = [
    { code: "home", label: `${stats.saved} home`, points: base },
    timeMult >= 1 ? { code: "quick", label: "quick", points: time } : { code: "slow", label: "slow", points: time },
    { code: "technique", label: "technique", points: technique },
    { code: "route", label: "route", points: route },
    { code: "perfect", label: "all home", points: perfect },
  ];
  return { saved: stats.saved, base, time, technique, route, perfect, total, timeMult, bestChain, stars, passed, lines };
}
