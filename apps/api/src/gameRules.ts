import { SIM_VERSION, decodeReplay, encodeReplay, fingerprint, replayLimits, verifyReplay, type PathLevel, type Replay as SimReplay } from "@driftlings/pathsim";
import { CAMPAIGN3, compile, parseSpec, runPlan, validate, type LevelSpec } from "@driftlings/levels3";
import type { Problem, World } from "@driftlings/net";
import type { CampaignInfo, GameRules, PreparedLevel, Verdict } from "./game";

/** Where the campaign's level files come from (the Node entry reads them from disk). */
export interface CampaignSource {
  /** The text of `<file>.level.json5`, or null if there's no such file. */
  read(file: string): string | null;
}

/** The real rules: levels3 validates and compiles, pathsim decodes, verifies and fingerprints. */
export function realGameRules(source: CampaignSource): GameRules {
  const campaign = new Map<string, PreparedLevel | null>();
  const info = new Map<string, CampaignInfo | null>();
  const prepare = (spec: LevelSpec): PreparedLevel => {
    const level = compile(spec).level;
    return { level, fingerprint: fingerprint(level) };
  };
  return {
    label: "pathsim",
    simVersion: String(SIM_VERSION),
    campaignKeys: CAMPAIGN3,
    campaignLevel(file) {
      if (!(CAMPAIGN3 as readonly string[]).includes(file)) return null;
      if (!campaign.has(file)) {
        const text = source.read(file);
        campaign.set(file, text === null ? null : prepare(parseSpec(text)));
      }
      return campaign.get(file) ?? null;
    },
    campaignInfo(file) {
      if (!info.has(file)) {
        const prepared = this.campaignLevel(file);
        const text = prepared ? source.read(file) : null;
        const spec = text === null ? null : parseSpec(text);
        const st = prepared ? (prepared.level as PathLevel).stars : null;
        info.set(file, st && spec ? { world: spec.world as World, name: spec.name, stars: [st[0], st[1]] } : null);
      }
      return info.get(file) ?? null;
    },
    decodeReplay(text, level) {
      // Caps from the level: its Driftlings, nodes and edges, and its time.
      return decodeReplay(text, replayLimits(level as PathLevel));
    },
    verify(level, replay): Verdict {
      const r = verifyReplay(level as PathLevel, replay as SimReplay);
      return { saved: r.saved, dead: r.dead, ticks: r.ticks, complete: r.complete, score: r.score, stars: r.stars, passed: r.passed, hash: r.hash };
    },
    carryOver(text) {
      // "<v>;<seed>;<ticks>;<inputs>": only the version changes.
      const m = /^\d{1,9};/.exec(text);
      return m ? `${SIM_VERSION};${text.slice(m[0].length)}` : null;
    },
    limits(level) {
      const l = level as PathLevel;
      return { maxTicks: l.timeLimit, quota: l.saveQuota };
    },
    validate(spec): Problem[] {
      return validate(spec as LevelSpec);
    },
    compile(spec) {
      return prepare(spec as LevelSpec);
    },
  };
}

/**
 * A level's reference solution (`spec.solution`) as a run: its replay string and the result to
 * claim. For tests and the smoke script (`scripts/api-smoke.mjs`), not the server.
 */
export function solutionRun(rules: GameRules, spec: LevelSpec): { replay: string; claimed: { saved: number; score: number; ticks: number } } {
  const compiled = compile(spec);
  const { inputs, sim } = runPlan(compiled, spec.solution ?? []);
  const replay = encodeReplay({ v: SIM_VERSION, seed: 1, ticks: sim.tick, inputs });
  const v = rules.verify(compiled.level, rules.decodeReplay(replay, compiled.level));
  return { replay, claimed: { saved: v.saved, score: v.score, ticks: v.ticks } };
}
