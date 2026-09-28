import { PERKS, encodeInputs, type PerkId, type SimMod, type Skill } from "@lr/sim";
import { CONSTELLATION, type ConstellationNode } from "@lr/levels";
import type { RunResult } from "../game/session";
import { totalStars, type SaveData } from "./save";

// ─── Skill tree: upgrades that change how skills behave (recorded in replays) ─────

export interface Upgrade {
  id: SimMod;
  skill: Skill;
  name: string;
  desc: string;
  cost: number;
  stars: number;
}

export const UPGRADES: Upgrade[] = [
  { id: "quickDig", skill: "digger", name: "Power Shovel", desc: "Diggers dig 35% faster.", cost: 4, stars: 6 },
  { id: "bridgeBuilder", skill: "builder", name: "Bridge Builder", desc: "Builders lay 12 bricks instead of 8.", cost: 6, stars: 9 },
  { id: "quickBash", skill: "basher", name: "Jackhammer", desc: "Bashers tunnel 35% faster.", cost: 6, stars: 14 },
];

// ─── Perks: equip up to three before a level. Risky perks multiply your score. ───

export const PERK_UNLOCK: Record<PerkId, { stars: number; hint: string }> = {
  secondWind: { stars: 0, hint: "Unlocked from the start." },
  steadyHands: { stars: 0, hint: "Unlocked from the start." },
  eagerFeet: { stars: 8, hint: "Earn 8 stars." },
  hoarder: { stars: 12, hint: "Earn 12 stars." },
  tightBudget: { stars: 18, hint: "Earn 18 stars." },
  glassCannon: { stars: 24, hint: "Earn 24 stars." },
};

export function refreshUnlocks(s: SaveData): PerkId[] {
  const stars = totalStars(s);
  const fresh: PerkId[] = [];
  for (const id of Object.keys(PERKS) as PerkId[]) {
    if (!s.perks.includes(id) && stars >= PERK_UNLOCK[id].stars) {
      s.perks.push(id);
      fresh.push(id);
    }
  }
  return fresh;
}

// ─── Constellation unlock logic ───────────────────────────────────────────────

export function nodeState(s: SaveData, n: ConstellationNode): "cleared" | "open" | "locked" | "hidden" {
  if (s.levels[n.id]?.cleared) return "cleared";
  const stars = totalStars(s);
  const prereq = n.after.length === 0 || n.after.some((a) => s.levels[a]?.cleared);
  if (n.secret) {
    const found = n.after.some((a) => s.levels[a]?.secret);
    return found ? "open" : "hidden";
  }
  if (!prereq) return "locked";
  if ((n.stars ?? 0) > stars) return "locked";
  return "open";
}

export function nextOpenLevel(s: SaveData, after?: string): string | null {
  const open = CONSTELLATION.filter((n) => nodeState(s, n) === "open");
  const pref = open.find((n) => after && n.after.includes(after));
  return (pref ?? open[0])?.id ?? null;
}

// ─── Achievements ─────────────────────────────────────────────────────────────

export interface RunContext {
  run: RunResult;
  usedSkills: Skill[];
  perks: string[];
}

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  reward?: { gems?: number; hat?: string };
  check(s: SaveData, ctx?: RunContext): boolean;
}

const cleared = (s: SaveData, id: string) => !!s.levels[id]?.cleared;
const clearedWorld = (s: SaveData, prefix: string) => CONSTELLATION.filter((n) => n.id.startsWith(prefix) && !n.secret).every((n) => cleared(s, n.id));

export const ACHIEVEMENTS: Achievement[] = [
  { id: "first-steps", name: "Baby Steps", desc: "Clear your first level.", reward: { hat: "party" }, check: (s) => s.stats.cleared >= 1 },
  { id: "saved-50", name: "Shepherd", desc: "Save 50 lemmings.", reward: { gems: 3 }, check: (s) => s.stats.saved >= 50 },
  { id: "saved-250", name: "Lemming Whisperer", desc: "Save 250 lemmings.", reward: { gems: 6 }, check: (s) => s.stats.saved >= 250 },
  { id: "saved-1000", name: "Pied Piper", desc: "Save 1000 lemmings.", reward: { gems: 12 }, check: (s) => s.stats.saved >= 1000 },
  { id: "perfect", name: "Nobody Left Behind", desc: "Save every lemming in a level.", reward: { gems: 2 }, check: (_, c) => !!c && c.run.stats.saved === c.run.level.lemmings },
  { id: "perfect-5", name: "Lemming Therapist", desc: "Save 100% in five levels.", reward: { hat: "topHat" }, check: (s) => s.stats.perfect >= 5 },
  { id: "three-stars", name: "Star Pupil", desc: "Earn three stars on a level.", check: (_, c) => !!c && c.run.score.stars === 3 },
  { id: "stars-15", name: "Stargazer", desc: "Collect 15 stars.", reward: { gems: 4 }, check: (s) => totalStars(s) >= 15 },
  { id: "stars-30", name: "Constellation Keeper", desc: "Collect 30 stars.", reward: { hat: "crown" }, check: (s) => totalStars(s) >= 30 },
  { id: "stars-all", name: "The Whole Sky", desc: "Three stars on every level.", reward: { gems: 25 }, check: (s) => CONSTELLATION.every((n) => (s.levels[n.id]?.stars ?? 0) >= 3) },
  { id: "combo-3", name: "Conga Line", desc: "Chain 3 exits in a row.", check: (s) => s.stats.bestChain >= 3 },
  { id: "combo-6", name: "Rush Hour", desc: "Chain 6 exits in a row.", reward: { hat: "beanie" }, check: (s) => s.stats.bestChain >= 6 },
  { id: "combo-10", name: "Lemming Train", desc: "Chain 10 exits in a row.", reward: { gems: 8 }, check: (s) => s.stats.bestChain >= 10 },
  { id: "gem-1", name: "Shiny!", desc: "Collect a gem.", check: (s) => s.stats.gems >= 1 },
  { id: "gem-20", name: "Magpie", desc: "Collect 20 gems.", reward: { gems: 5 }, check: (s) => s.stats.gems >= 20 },
  { id: "golden-1", name: "Heart of Gold", desc: "Find a golden lemming statue.", reward: { gems: 2 }, check: (s) => s.stats.golden >= 1 },
  { id: "golden-5", name: "Gilded Age", desc: "Find five golden statues.", reward: { gems: 6 }, check: (s) => s.stats.golden >= 5 },
  { id: "secret", name: "Off the Map", desc: "Find a secret exit.", reward: { gems: 5 }, check: (s) => s.stats.secrets >= 1 },
  { id: "under-par", name: "Speed Walker", desc: "Clear a level under par time.", check: (_, c) => !!c && c.run.score.passed && c.run.ticks <= c.run.level.parTime },
  { id: "half-par", name: "Lemming Express", desc: "Clear a level in half the par time.", reward: { gems: 4 }, check: (_, c) => !!c && c.run.score.passed && c.run.ticks <= c.run.level.parTime / 2 },
  { id: "no-skills", name: "Hands Off", desc: "Clear a level that offers skills without using any.", reward: { gems: 3 }, check: (_, c) => !!c && c.run.score.passed && c.run.stats.skillsUsed === 0 && Object.values(c.run.level.skills).some((n) => (n ?? 0) > 0) },
  { id: "no-blocker", name: "Gentle Guidance", desc: "Clear 5 levels without a single Blocker.", check: (s) => s.stats.noBlockerClears >= 5 },
  { id: "digger-100", name: "Mole Patrol", desc: "Dig or bash 100 blocks.", check: (s) => s.stats.dug >= 100 },
  { id: "builder-100", name: "Master Mason", desc: "Lay 100 bricks.", check: (s) => s.stats.built >= 100 },
  { id: "boom-10", name: "Oh No! (Times Ten)", desc: "Detonate 10 bombers.", check: (s) => s.stats.exploded >= 10 },
  { id: "nuke", name: "Armageddon", desc: "Press the big red button.", check: (s) => s.stats.nukes >= 1 },
  { id: "shift-25", name: "Between Worlds", desc: "Shift 25 lemmings between phases.", check: (s) => s.stats.shifts >= 25 },
  { id: "flip-25", name: "Which Way Is Up?", desc: "Flip gravity for 25 lemmings.", check: (s) => s.stats.flips >= 25 },
  { id: "link-10", name: "Trompe-l'œil", desc: "Walk 10 lemmings over impossible bridges.", check: (s) => s.stats.links >= 10 },
  { id: "rewind-0", name: "No Take-Backs", desc: "Clear a level with 3 stars and no rewinds.", reward: { gems: 3 }, check: (_, c) => !!c && c.run.score.stars === 3 && c.run.replay.rewinds === 0 },
  { id: "glass", name: "Glass Cannon", desc: "Clear a level with the Glass Cannon perk.", reward: { gems: 5 }, check: (s) => s.stats.glassCannonClears >= 1 },
  { id: "three-perks", name: "Fully Loaded", desc: "Clear a level with three perks equipped.", check: (_, c) => !!c && c.run.score.passed && c.perks.length >= 3 },
  { id: "photo", name: "Say Cheese", desc: "Take a photo in photo mode.", check: (s) => s.stats.photos >= 1 },
  { id: "poke", name: "Boop", desc: "Poke a lemming on the title screen.", check: (s) => s.stats.pokes >= 1 },
  { id: "daily", name: "Daily Ritual", desc: "Complete a daily challenge.", reward: { gems: 3 }, check: (s) => s.stats.dailies >= 1 },
  { id: "meadow", name: "Meadow Graduate", desc: "Clear every Meadow level.", reward: { gems: 5 }, check: (s) => clearedWorld(s, "meadow") },
  { id: "clockwork", name: "Horologist", desc: "Clear the Clockwork.", check: (s) => clearedWorld(s, "clock") },
  { id: "mirror", name: "Through the Looking Glass", desc: "Clear the Mirror Realm.", check: (s) => clearedWorld(s, "mirror") },
  { id: "garden", name: "Gardener of Impossible Things", desc: "Clear the Impossible Garden.", reward: { hat: "flower" }, check: (s) => clearedWorld(s, "garden") },
  { id: "storm", name: "Stormchaser", desc: "Clear the Storm Isles.", check: (s) => clearedWorld(s, "storm") },
  { id: "void", name: "The Last Light", desc: "Reach the end of the Void.", reward: { gems: 10 }, check: (s) => cleared(s, "void-1") },
  { id: "hour", name: "Lemming Lifer", desc: "Play for an hour.", check: (s) => s.stats.playSeconds >= 3600 },
];

export function checkAchievements(s: SaveData, ctx?: RunContext): Achievement[] {
  const got: Achievement[] = [];
  for (const a of ACHIEVEMENTS) {
    if (s.achievements[a.id]) continue;
    let ok = false;
    try {
      ok = a.check(s, ctx);
    } catch {
      ok = false;
    }
    if (!ok) continue;
    s.achievements[a.id] = Date.now();
    if (a.reward?.gems) s.gems += a.reward.gems;
    if (a.reward?.hat && !s.hats.includes(a.reward.hat)) s.hats.push(a.reward.hat);
    got.push(a);
  }
  return got;
}

export const HAT_NAMES: Record<string, string> = { party: "Party Hat", crown: "Crown", flower: "Flower Crown", topHat: "Top Hat", beanie: "Beanie" };

/** Apply a finished run to the save; returns what changed for the results screen. */
export function recordRun(s: SaveData, ctx: RunContext): { newBest: boolean; firstClear: boolean; gemsEarned: number; achievements: Achievement[]; perks: PerkId[] } {
  const { run } = ctx;
  const id = run.level.id;
  const prev = s.levels[id] ?? { stars: 0, bestScore: 0, bestTicks: null, bestSaved: 0, cleared: false, secret: false, plays: 0, gemsTaken: 0, goldenTaken: 0 };
  const passed = run.score.passed;
  const newBest = passed && run.score.total > prev.bestScore;
  const firstClear = passed && !prev.cleared;
  // Gems only pay out once per gem per level (your best haul), so replaying isn't a grind.
  const gemsEarned = Math.max(0, run.stats.gems - prev.gemsTaken) + Math.max(0, run.stats.golden - prev.goldenTaken) * 2 + (firstClear ? 1 : 0);
  s.levels[id] = {
    stars: Math.max(prev.stars, run.score.stars),
    bestScore: Math.max(prev.bestScore, passed ? run.score.total : 0),
    bestTicks: passed ? Math.min(prev.bestTicks ?? Infinity, run.ticks) : prev.bestTicks,
    bestSaved: Math.max(prev.bestSaved, run.stats.saved),
    cleared: prev.cleared || passed,
    secret: prev.secret || run.stats.secretSaved > 0,
    plays: prev.plays + 1,
    gemsTaken: Math.max(prev.gemsTaken, run.stats.gems),
    goldenTaken: Math.max(prev.goldenTaken, run.stats.golden),
    ...(newBest
      ? { best: { inputs: btoa(String.fromCharCode(...encodeInputs(run.replay.inputs))), perks: run.replay.perks ?? [], mods: run.replay.mods ?? [] } }
      : prev.best ? { best: prev.best } : {}),
  };
  s.gems += gemsEarned;
  const st = s.stats;
  st.saved += run.stats.saved;
  st.lost += run.stats.dead;
  st.gems += run.stats.gems;
  st.golden += run.stats.golden;
  st.rewinds += run.replay.rewinds;
  st.secrets += run.stats.secretSaved > 0 && !prev.secret ? 1 : 0;
  if (passed) {
    st.cleared++;
    if (run.stats.saved === run.level.lemmings) st.perfect++;
    if (!ctx.usedSkills.includes("blocker")) st.noBlockerClears++;
    if (ctx.perks.includes("glassCannon")) st.glassCannonClears++;
    if (id.startsWith("daily-")) st.dailies++;
  }
  st.bestChain = Math.max(st.bestChain, run.score.bestChain);
  const perks = refreshUnlocks(s);
  const achievements = checkAchievements(s, ctx);
  return { newBest, firstClear, gemsEarned, achievements, perks };
}
