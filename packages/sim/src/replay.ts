import { Simulation, SIM_MODS, type SimMod } from "./sim";
import { computeScore, type ScoreBreakdown } from "./score";
import { perkEffects } from "./perks";
import type { Input, Level, Skill } from "./types";

export const SIM_VERSION = 1;

export interface Replay {
  simVersion: number;
  levelId: string;
  inputs: Input[];
  /** Tick at which the run ended (finished or quit). */
  ticks: number;
  rewinds: number;
  /** Equipped perk ids. The multiplier, sim mods and gem value are derived from these, never trusted from the client. */
  perks?: string[];
  /** Skill-tree upgrades that change the simulation (e.g. bridgeBuilder). */
  mods?: SimMod[];
}

export interface ReplayResult {
  sim: Simulation;
  hash: number;
  score: ScoreBreakdown;
}

export function skillsAllowed(level: Level): number {
  return Object.values(level.skills).reduce((a: number, n) => a + (n ?? 0), 0);
}

/** Re-simulate a replay from scratch. This is what the server runs to verify a score. */
export function runReplay(level: Level, replay: Replay, maxTicks = level.timeLimit): ReplayResult {
  if (replay.simVersion !== SIM_VERSION) throw new Error(`Unsupported sim version ${replay.simVersion}`);
  const perks = perkEffects(replay.perks ?? []);
  const mods = [...new Set([...(replay.mods ?? []), ...perks.mods])].filter((m) => SIM_MODS.includes(m));
  const sim = new Simulation(level, mods);
  const inputs = [...replay.inputs].sort((a, b) => a.tick - b.tick);
  let k = 0;
  const end = Math.min(maxTicks, replay.ticks);
  while (!sim.finished && sim.tick < end) {
    while (k < inputs.length && inputs[k]!.tick <= sim.tick) sim.push(inputs[k++]!);
    sim.step();
  }
  const score = computeScore({
    stats: sim.stats,
    lemmings: level.lemmings,
    saveQuota: level.saveQuota,
    ticks: sim.tick,
    parTime: level.parTime,
    skillsAllowed: skillsAllowed(level),
    perkMult: perks.mult,
    rewinds: perks.noRewind ? 0 : Math.max(0, Math.min(20, replay.rewinds)),
    gemValue: perks.gemValue,
  });
  return { sim, hash: sim.hash(), score };
}

/** Compact binary replay encoding: varint delta ticks. Keeps uploads to a few hundred bytes. */
const SKILL_CODES: Skill[] = ["climber", "floater", "bomber", "blocker", "builder", "basher", "digger", "turner", "shifter", "gravitator"];

export function encodeInputs(inputs: Input[]): Uint8Array {
  const out: number[] = [];
  const varint = (v: number) => {
    while (v >= 0x80) {
      out.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    out.push(v);
  };
  let last = 0;
  for (const inp of [...inputs].sort((a, b) => a.tick - b.tick)) {
    varint(inp.tick - last);
    last = inp.tick;
    if (inp.kind === "nuke") out.push(0xff);
    else if (inp.kind === "snap") out.push(0xfe, inp.snap);
    else {
      out.push(SKILL_CODES.indexOf(inp.skill) | ((inp.param ?? 1) << 4));
      varint(inp.lemming);
    }
  }
  return Uint8Array.from(out);
}

export function decodeInputs(buf: Uint8Array): Input[] {
  const res: Input[] = [];
  let p = 0;
  const varint = () => {
    let v = 0, s = 0, b = 0;
    do {
      b = buf[p++]!;
      v |= (b & 0x7f) << s;
      s += 7;
    } while (b & 0x80);
    return v >>> 0;
  };
  let tick = 0;
  while (p < buf.length) {
    tick += varint();
    const op = buf[p++]!;
    if (op === 0xff) res.push({ tick, kind: "nuke" });
    else if (op === 0xfe) res.push({ tick, kind: "snap", snap: buf[p++]! });
    else res.push({ tick, kind: "assign", skill: SKILL_CODES[op & 0x0f]!, param: op >> 4, lemming: varint() });
  }
  return res;
}
