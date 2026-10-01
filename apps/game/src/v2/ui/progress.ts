import { SAVE_PREFIX, migrateSaves } from "./saves";
/** The player's progress (localStorage `driftlings.progress`): best result per level, and the last played. */
export interface LevelBest {
  stars: number;
  score: number;
  saved: number;
}
interface Progress {
  levels: Record<string, LevelBest>;
  last?: string;
}
const KEY = SAVE_PREFIX + "progress";
migrateSaves();

function load(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null") as Progress | null;
    return p && typeof p === "object" && p.levels ? p : { levels: {} };
  } catch {
    return { levels: {} };
  }
}
function save(p: Progress) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode */
  }
}

export function bestOf(level: string): LevelBest | null {
  return load().levels[level] ?? null;
}
export function lastPlayed(): string | null {
  return load().last ?? null;
}
export function markPlayed(level: string) {
  const p = load();
  p.last = level;
  save(p);
}
/** Record a finished run; returns true if it's a new best score. */
export function record(level: string, r: LevelBest): boolean {
  const p = load();
  const b = p.levels[level];
  const better = !b || r.score > b.score;
  if (r.stars > 0 || better) p.levels[level] = { stars: Math.max(b?.stars ?? 0, r.stars), score: Math.max(b?.score ?? 0, r.score), saved: Math.max(b?.saved ?? 0, r.saved) };
  save(p);
  return better && r.stars > 0;
}
/** A level is open if it's the first, or the one before it has a star. */
export function unlocked(order: string[], level: string): boolean {
  const k = order.indexOf(level);
  if (k <= 0) return true;
  if (new URLSearchParams(location.search).has("unlockAll")) return true;
  return (bestOf(order[k - 1]!)?.stars ?? 0) > 0;
}

/** What the player has already been introduced to: "skill:builder", "mech:gust", "world:meadow". */
const SEEN_KEY = SAVE_PREFIX + "seen";
function seenSet(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
export function hasSeen(key: string): boolean {
  return seenSet().has(key);
}
export function markSeen(keys: string[]) {
  const s = seenSet();
  for (const k of keys) s.add(k);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...s]));
  } catch {
    /* private mode */
  }
}
