import { QUEUE_GAP, TPS, WALK_SPEED, bakeEdge, edgeLen, type TideCycle } from "@driftlings/pathsim";
import { shape } from "./shape";
import { BASE_Y, TIDE_DEFAULT, type EdgeSpec } from "./spec";

/**
 * Tide crossings (Coral Cove): a sandbar's cycle in ticks, and whether the crowd waiting on its
 * shore can get across while the water's out. Nobody drowns in the cove, but a sandbar too long
 * for its low tide washes its slowest walkers back every time, for ever.
 */

/** The slowest a Driftling walks (Q/tick): every sandbar must suit it. */
export const SLOWEST_WALK = WALK_SPEED - 1;

/**
 * Dry ticks a sandbar `len` Q long needs for the crowd waiting on its shore to get across: on
 * the first dry tick they stand up, then the slowest walks the rest of the low tide.
 */
export function dryNeeded(len: number): number {
  return 1 + Math.ceil(len / SLOWEST_WALK);
}

/**
 * How many of a waiting crowd (all walking at the slowest pace) file across in one low tide: each
 * steps off once the one before is a pace out (QUEUE_GAP), while there's still time to get over.
 */
export function perLowTide(cycle: TideCycle, len: number): number {
  const spacing = Math.ceil(QUEUE_GAP / SLOWEST_WALK), slack = cycle.dry - dryNeeded(len);
  return slack < 0 ? 0 : Math.floor(slack / spacing) + 1;
}

/** Can the slowest Driftling, setting off as the water goes out, cross before it comes back? */
export function crossable(cycle: TideCycle, len: number): boolean {
  return cycle.dry >= dryNeeded(len);
}

/**
 * A tide crossing's cycle in ticks, from seconds: the level's own, or else TIDE_DEFAULT. A
 * sandbar (`len` Q) too long to cross in the default's low tide gets a longer one instead (whole
 * seconds, one to spare, and as long again under water), so a bar left on the default is always
 * crossable.
 */
export function tideCycle(t: EdgeSpec["tide"], len = 0): TideCycle {
  let secs = t ?? TIDE_DEFAULT;
  if (!t && Math.round(TIDE_DEFAULT.dry * TPS) < dryNeeded(len)) {
    const dry = Math.ceil(dryNeeded(len) / TPS) + 1;
    secs = { period: dry * 2, dry, phase: TIDE_DEFAULT.phase };
  }
  const period = Math.max(2, Math.round(secs.period * TPS));
  const dry = Math.min(period - 1, Math.max(1, Math.round(secs.dry * TPS)));
  const phase = ((Math.round((secs.phase ?? TIDE_DEFAULT.phase) * TPS) % period) + period) % period;
  return { period, dry, phase };
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isXZ = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);

/**
 * How long a tide crossing between two written points is (Q, as compile() bakes it), through its
 * bends: for validate() and the editor. Null while the points or bends aren't readable yet.
 */
export function sandbarLength(from: unknown, to: unknown, via: unknown = []): number | null {
  const a = from as { at?: unknown; h?: unknown } | null, b = to as { at?: unknown; h?: unknown } | null;
  if (!a || !b || !isXZ(a.at) || !isNum(a.h) || !isXZ(b.at) || !isNum(b.h)) return null;
  const bends = via ?? [];
  if (!Array.isArray(bends) || !bends.every((v) => Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every(isNum))) return null;
  const pa: [number, number, number] = [a.at[0], BASE_Y + a.h, a.at[1]], pb: [number, number, number] = [b.at[0], BASE_Y + b.h, b.at[1]];
  return edgeLen(bakeEdge(0, 1, "tide", shape("tide", pa, pb, bends as [number, number][])));
}
