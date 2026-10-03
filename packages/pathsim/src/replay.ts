import { score3 } from "./score";
import { PathSim, type Stats } from "./sim";
import { SKILLS, type Input, type PathLevel } from "./types";
import { SIM_VERSION } from "./version";

/**
 * A recorded run: the sim version it was played on, the seed, the tick it ended on, and every
 * input in tick order. Replaying the inputs on a fresh sim of the same level (same fingerprint)
 * plays the run again exactly.
 */
export interface Replay {
  v: number;
  seed: number;
  ticks: number;
  inputs: Input[];
}

/** Why a replay was refused (`code` is stable, for servers and logs). */
export type ReplayErrorCode = "format" | "version" | "too-long" | "too-many" | "kind" | "range" | "unsorted";

export class ReplayError extends Error {
  readonly code: ReplayErrorCode;
  constructor(code: ReplayErrorCode, message: string) {
    super(message);
    this.name = "ReplayError";
    this.code = code;
  }
}

export interface ReplayLimits {
  /** Most inputs allowed (default 3000). */
  maxInputs?: number;
  /** Driftling indices must be below this (default 100: the level cap). */
  driftlings?: number;
  /** Node indices must be below this (default 150). */
  nodes?: number;
  /** Edge indices must be below this (default 250). */
  edges?: number;
  /** The run may last at most this many ticks (default 216000: an hour). */
  maxTicks?: number;
}

const DEFAULTS: Required<ReplayLimits> = { maxInputs: 3000, driftlings: 100, nodes: 150, edges: 250, maxTicks: 60 * 60 * 60 };

/** The limits that fit one level: its driftlings, nodes and edges, and its time limit. */
export function replayLimits(level: PathLevel, maxInputs = DEFAULTS.maxInputs): Required<ReplayLimits> {
  return { maxInputs, driftlings: level.driftlings, nodes: level.nodes.length, edges: level.edges.length, maxTicks: level.timeLimit };
}

/*
 * The text form: "<v>;<seed>;<ticks>;" (decimal), then the inputs as comma-separated tokens.
 * Each token is the ticks since the previous input (base 36), a capital letter for the kind,
 * then its numbers in base 36, separated by dots:
 *
 *   A<driftling>.<skill>   assign (the skill's index in SKILLS)
 *   P<driftling>.<edge>    point a guide
 *   R<driftling>           release a guide
 *   S<node>.<edge>         plant a signpost
 *   U<node>                pull up a signpost (or let go of the guide there)
 *   T<rate>                release rate
 *   N                      nuke
 *
 * e.g. "1;1;4210;2kA0.1,1aS4.7,0A3.4" — every number is canonical (no leading zeros), so a
 * replay has exactly one text form.
 */
const LETTER = { assign: "A", point: "P", release: "R", post: "S", unpost: "U", rate: "T", nuke: "N" } as const;
const ARITY: Record<string, number> = { A: 2, P: 2, R: 1, S: 2, U: 1, T: 1, N: 0 };
const NUM = /^(?:0|[1-9a-z][0-9a-z]{0,6})$/;
const DEC = /^(?:0|[1-9][0-9]{0,9})$/;
const MAX_SEED = 0xffffffff;
/** 36^7: the most a seven-digit base-36 number can hold. */
const MAX_NUM = 78364164096;

/** Write a replay as compact text. Throws a ReplayError if it isn't well-formed. */
export function encodeReplay(r: Replay): string {
  checkHeader(r.v, r.seed, r.ticks, MAX_NUM - 1);
  const out: string[] = [];
  let last = 0;
  for (const inp of r.inputs) {
    if (!isNat(inp.tick)) throw new ReplayError("range", `input tick ${inp.tick} isn't a whole number`);
    if (inp.tick < last) throw new ReplayError("unsorted", `inputs aren't in tick order (${inp.tick} after ${last})`);
    if (inp.tick >= r.ticks) throw new ReplayError("range", `an input at tick ${inp.tick}, after the run ended (${r.ticks})`);
    const args = argsOf(inp);
    for (const a of args) if (!isNat(a) || a >= MAX_NUM) throw new ReplayError("range", `input ${inp.kind} has a bad number (${a})`);
    out.push((inp.tick - last).toString(36) + LETTER[inp.kind] + args.map((a) => a.toString(36)).join("."));
    last = inp.tick;
  }
  return `${r.v};${r.seed};${r.ticks};${out.join(",")}`;
}

function argsOf(inp: Input): number[] {
  switch (inp.kind) {
    case "assign": {
      const k = SKILLS.indexOf(inp.skill);
      if (k < 0) throw new ReplayError("kind", `unknown skill "${String(inp.skill)}"`);
      return [inp.driftling, k];
    }
    case "point": return [inp.driftling, inp.edge];
    case "release": return [inp.driftling];
    case "post": return [inp.node, inp.edge];
    case "unpost": return [inp.node];
    case "rate":
      if (!(inp.rate >= 1 && inp.rate <= 99)) throw new ReplayError("range", `release rate ${inp.rate} is out of range`);
      return [inp.rate];
    case "nuke": return [];
    default: throw new ReplayError("kind", `unknown input kind "${String((inp as { kind: unknown }).kind)}"`);
  }
}

const isNat = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

function checkHeader(v: number, seed: number, ticks: number, maxTicks: number) {
  if (v !== SIM_VERSION) throw new ReplayError("version", `replay is for sim version ${v}, this is ${SIM_VERSION}`);
  if (!isNat(seed) || seed > MAX_SEED) throw new ReplayError("range", `bad seed ${seed}`);
  if (!isNat(ticks) || ticks > maxTicks) throw new ReplayError("range", `bad tick count ${ticks}`);
}

/**
 * Read a replay back, strictly: anything malformed, an unknown kind or skill, an index out of
 * range, an input at or after the final tick, or more than `maxInputs` inputs throws a
 * ReplayError. Never throws anything else, and runs in time linear in the text.
 */
export function decodeReplay(s: string, limits: ReplayLimits = {}): Replay {
  const lim = { ...DEFAULTS, ...limits };
  if (typeof s !== "string") throw new ReplayError("format", "a replay is text");
  // Header (≤ 40 chars) plus at most 32 chars per token: refuse anything longer before looking.
  if (s.length > 40 + lim.maxInputs * 32) throw new ReplayError("too-long", "replay text is too long");
  const parts = s.split(";");
  if (parts.length !== 4) throw new ReplayError("format", "a replay has a header of three numbers, then the inputs");
  const [vs, seeds, tickss, body] = parts as [string, string, string, string];
  for (const p of [vs, seeds, tickss]) if (!DEC.test(p)) throw new ReplayError("format", `"${p.slice(0, 12)}" isn't a number`);
  const v = Number(vs), seed = Number(seeds), ticks = Number(tickss);
  checkHeader(v, seed, ticks, lim.maxTicks);
  const inputs: Input[] = [];
  if (body === "") return { v, seed, ticks, inputs };
  const tokens = body.split(",");
  if (tokens.length > lim.maxInputs) throw new ReplayError("too-many", `more than ${lim.maxInputs} inputs`);
  let tick = 0;
  for (const tok of tokens) {
    const m = /^([0-9a-z]+)([A-Z])(.*)$/.exec(tok);
    if (!m) throw new ReplayError("format", `can't read input "${tok.slice(0, 24)}"`);
    const [, dts, letter, rest] = m as unknown as [string, string, string, string];
    const arity = ARITY[letter];
    if (arity === undefined) throw new ReplayError("kind", `unknown input kind "${letter}"`);
    const nums = rest === "" ? [] : rest.split(".");
    if (nums.length !== arity) throw new ReplayError("format", `input "${tok.slice(0, 24)}" needs ${arity} numbers`);
    for (const n of [dts, ...nums]) if (!NUM.test(n)) throw new ReplayError("format", `"${n.slice(0, 12)}" isn't a number`);
    tick += parseInt(dts, 36);
    if (tick >= ticks) throw new ReplayError("range", `an input at tick ${tick}, after the run ended (${ticks})`);
    const a = nums.map((n) => parseInt(n, 36));
    const below = (x: number, cap: number, what: string) => {
      if (x >= cap) throw new ReplayError("range", `${what} ${x} is out of range`);
      return x;
    };
    switch (letter) {
      case "A": {
        const skill = SKILLS[a[1]!];
        if (skill === undefined) throw new ReplayError("kind", `unknown skill ${a[1]}`);
        inputs.push({ tick, kind: "assign", driftling: below(a[0]!, lim.driftlings, "driftling"), skill });
        break;
      }
      case "P": inputs.push({ tick, kind: "point", driftling: below(a[0]!, lim.driftlings, "driftling"), edge: below(a[1]!, lim.edges, "edge") }); break;
      case "R": inputs.push({ tick, kind: "release", driftling: below(a[0]!, lim.driftlings, "driftling") }); break;
      case "S": inputs.push({ tick, kind: "post", node: below(a[0]!, lim.nodes, "node"), edge: below(a[1]!, lim.edges, "edge") }); break;
      case "U": inputs.push({ tick, kind: "unpost", node: below(a[0]!, lim.nodes, "node") }); break;
      case "T": {
        if (a[0]! < 1 || a[0]! > 99) throw new ReplayError("range", `release rate ${a[0]} is out of range`);
        inputs.push({ tick, kind: "rate", rate: a[0]! });
        break;
      }
      case "N": inputs.push({ tick, kind: "nuke" }); break;
    }
  }
  return { v, seed, ticks, inputs };
}

export interface Verified {
  saved: number;
  dead: number;
  /** The tick the run ended on (finished, or the replay's own end). */
  ticks: number;
  /**
   * The level was over exactly on the replay's last tick: a whole run. A replay cut short (the
   * last Driftlings still strolling home) or running on past the end isn't one, and a server
   * mustn't rank it: the game only ever records a run once the level is over.
   */
  complete: boolean;
  score: number;
  stars: number;
  /** Enough came home (saved ≥ the quota). */
  passed: boolean;
  /** The sim's hash at the end. */
  hash: number;
  stats: Stats;
}

/**
 * Play a replay on a fresh sim of `level` and score it: the same result the player saw, if the
 * level (fingerprint) and SIM_VERSION match. Steps until the sim finishes or reaches the
 * replay's tick count (or `maxTicks`); `complete` says whether the level was over right then.
 * Pure: no clocks, no randomness, no shared state.
 */
export function verifyReplay(level: PathLevel, r: Replay, opts: { maxTicks?: number } = {}): Verified {
  if (r.v !== SIM_VERSION) throw new ReplayError("version", `replay is for sim version ${r.v}, this is ${SIM_VERSION}`);
  const sim = new PathSim(level, r.seed);
  const end = Math.min(r.ticks, opts.maxTicks ?? Infinity);
  // Feed each input just before its tick (as the game does): the same order, and the sim never
  // holds more than a tick's worth of inputs.
  const inputs = r.inputs;
  for (let j = 1; j < inputs.length; j++) if (inputs[j]!.tick < inputs[j - 1]!.tick) throw new ReplayError("unsorted", "inputs aren't in tick order");
  let k = 0;
  while (!sim.finished && sim.tick < end) {
    while (k < inputs.length && inputs[k]!.tick <= sim.tick) sim.push(inputs[k++]!);
    sim.step();
  }
  const sc = score3(level, sim.stats, sim.tick, sim.skills);
  // Whole only if the level ended exactly where the replay does: not cut short, not padded.
  const complete = sim.finished && sim.tick === r.ticks;
  return {
    saved: sim.stats.saved, dead: sim.stats.dead, ticks: sim.tick, complete, score: sc.total, stars: sc.stars, passed: sim.stats.saved >= level.saveQuota,
    hash: sim.hash(), stats: sim.stats,
  };
}
