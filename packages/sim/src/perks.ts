import type { SimMod } from "./sim";

export type PerkId = "secondWind" | "glassCannon" | "eagerFeet" | "hoarder" | "steadyHands" | "tightBudget";

export interface PerkDef {
  id: PerkId;
  name: string;
  desc: string;
  /** Score multiplier: risky perks > 1, helpful perks < 1. */
  mult: number;
  mod?: SimMod;
  /** Client-side rule tweaks (verified by the replay's rewind count / pause-free runs). */
  extraRewinds?: number;
  noPause?: boolean;
  noRewind?: boolean;
  gemValue?: number;
}

export const PERKS: Record<PerkId, PerkDef> = {
  secondWind: { id: "secondWind", name: "Second Wind", desc: "+1 rewind charge.", mult: 0.9, extraRewinds: 1 },
  glassCannon: { id: "glassCannon", name: "Glass Cannon", desc: "No pause, no rewind. Nerves of steel.", mult: 1.5, noPause: true, noRewind: true },
  eagerFeet: { id: "eagerFeet", name: "Eager Feet", desc: "Lemmings walk 25% faster.", mult: 1.2, mod: "eagerFeet" },
  hoarder: { id: "hoarder", name: "Hoarder", desc: "Gems are worth double.", mult: 1, gemValue: 400 },
  steadyHands: { id: "steadyHands", name: "Steady Hands", desc: "Lemmings arrive 50% slower.", mult: 0.85, mod: "steadyRelease" },
  tightBudget: { id: "tightBudget", name: "Tight Budget", desc: "One less of every skill (min 1).", mult: 1.35, mod: "tightBudget" },
};

export const MAX_PERKS = 3;
export const MAX_PERK_MULT = 2.5;

export function perkEffects(ids: readonly string[]): { mult: number; mods: SimMod[]; gemValue: number; extraRewinds: number; noPause: boolean; noRewind: boolean } {
  const uniq = [...new Set(ids)].filter((id): id is PerkId => id in PERKS).slice(0, MAX_PERKS);
  let mult = 1, gemValue = 200, extraRewinds = 0, noPause = false, noRewind = false;
  const mods: SimMod[] = [];
  for (const id of uniq) {
    const p = PERKS[id];
    mult *= p.mult;
    if (p.mod) mods.push(p.mod);
    if (p.gemValue) gemValue = p.gemValue;
    extraRewinds += p.extraRewinds ?? 0;
    noPause ||= !!p.noPause;
    noRewind ||= !!p.noRewind;
  }
  return { mult: Math.min(MAX_PERK_MULT, Math.round(mult * 1000) / 1000), mods, gemValue, extraRewinds, noPause, noRewind };
}
