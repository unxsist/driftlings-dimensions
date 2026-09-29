import type { PerkId, SimMod, Skill } from "@lr/sim";

export interface LevelRecord {
  stars: number;
  bestScore: number;
  bestTicks: number | null;
  bestSaved: number;
  cleared: boolean;
  secret: boolean;
  plays: number;
  gemsTaken: number;
  goldenTaken: number;
  /** Personal-best replay (base64 input log + rules) for ghost racing. */
  best?: { inputs: string; perks: string[]; mods: string[] };
}

export interface Settings {
  master: number;
  music: number;
  sfx: number;
  voice: number;
  quality: "auto" | "high" | "medium" | "low";
  dof: number;
  reducedMotion: boolean;
  calm: boolean;
  showFps: boolean;
  followGravity: boolean;
  /** High-contrast hatched ghost for the other world. */
  accessiblePhases: boolean;
}

export interface Lifetime {
  saved: number;
  lost: number;
  dug: number;
  built: number;
  exploded: number;
  cleared: number;
  secrets: number;
  gems: number;
  golden: number;
  rewinds: number;
  perfect: number;
  bestChain: number;
  nukes: number;
  shifts: number;
  flips: number;
  links: number;
  photos: number;
  pokes: number;
  playSeconds: number;
  noBlockerClears: number;
  glassCannonClears: number;
  dailies: number;
}

export interface SaveData {
  v: 1;
  levels: Record<string, LevelRecord>;
  gems: number;
  upgrades: SimMod[];
  perks: PerkId[];
  equipped: PerkId[];
  achievements: Record<string, number>;
  hats: string[];
  hat: string | null;
  seenSkills: Skill[];
  settings: Settings;
  stats: Lifetime;
  daily: Record<string, { score: number; submitted: boolean }>;
  tutorialDone: boolean;
}

const KEY = "driftlings:save:v1";

export function defaultSave(): SaveData {
  return {
    v: 1, levels: {}, gems: 0, upgrades: [], perks: ["secondWind", "steadyHands"], equipped: [], achievements: {}, hats: [], hat: null, seenSkills: [],
    settings: { master: 0.8, music: 0.6, sfx: 0.8, voice: 0.7, quality: "auto", dof: 0.6, reducedMotion: false, calm: false, showFps: false, followGravity: false, accessiblePhases: false },
    stats: {
      saved: 0, lost: 0, dug: 0, built: 0, exploded: 0, cleared: 0, secrets: 0, gems: 0, golden: 0, rewinds: 0, perfect: 0, bestChain: 0, nukes: 0,
      shifts: 0, flips: 0, links: 0, photos: 0, pokes: 0, playSeconds: 0, noBlockerClears: 0, glassCannonClears: 0, dailies: 0,
    },
    daily: {},
    tutorialDone: false,
  };
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultSave();
    const d = JSON.parse(raw) as Partial<SaveData>;
    const base = defaultSave();
    return { ...base, ...d, settings: { ...base.settings, ...d.settings }, stats: { ...base.stats, ...d.stats } };
  } catch {
    return defaultSave();
  }
}

export function writeSave(s: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode or quota: progress stays in memory for this session */
  }
}

export function totalStars(s: SaveData): number {
  return Object.values(s.levels).reduce((a, r) => a + r.stars, 0);
}
