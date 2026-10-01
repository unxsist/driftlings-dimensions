// @ts-nocheck
// TODO(merge): remove the @ts-nocheck above once the sim track lands in main. This file is the
// real `GameRules`, built on names that track adds: pathsim's `SIM_VERSION`, `fingerprint`,
// `decodeReplay` and `verifyReplay`, and levels3's `validate`. Until then it can't typecheck (and
// it's left out of tsconfig.json); tests and `GAME_RULES=fake` use `fakeGame.ts` instead. After the
// merge: drop the nocheck line, add this file back to tsconfig.json, and run test/gameRules.test.ts.
import * as pathsim from "@driftlings/pathsim";
import { SIM_VERSION, decodeReplay, encodeReplay, fingerprint, verifyReplay, type PathLevel, type Replay as SimReplay } from "@driftlings/pathsim";
import { CAMPAIGN3, compile, parseSpec, runPlan, validate, type LevelSpec } from "@driftlings/levels3";
import type { Problem } from "@driftlings/net";
import type { GameRules, PreparedLevel, Replay, Verdict } from "./game";

/** Where the campaign's level files come from (the Node entry reads them from disk). */
export interface CampaignSource {
  /** The text of `<file>.level.json5`, or null if there's no such file. */
  read(file: string): string | null;
}

/** Caps for replays sent to the server (generous for any real run, tight for abuse). */
const REPLAY_LIMITS = { maxInputs: 4000, maxTicks: 60 * 60 * 60 };

/** The real rules: levels3 compiles and validates, pathsim decodes, verifies and fingerprints. */
export function realGameRules(source: CampaignSource): GameRules {
  const campaign = new Map<string, PreparedLevel | null>();
  const prepare = (spec: LevelSpec): PreparedLevel => {
    const level = compile(spec).level;
    return { level, fingerprint: fingerprint(level) };
  };
  return {
    label: "pathsim",
    simVersion: String(SIM_VERSION),
    campaignKeys: CAMPAIGN3,
    campaignLevel(file: string) {
      if (!(CAMPAIGN3 as readonly string[]).includes(file)) return null;
      if (!campaign.has(file)) {
        const text = source.read(file);
        campaign.set(file, text === null ? null : prepare(parseSpec(text)));
      }
      return campaign.get(file) ?? null;
    },
    decodeReplay(text: string): Replay {
      return decodeReplay(text, REPLAY_LIMITS) as Replay;
    },
    verify(level: unknown, replay: Replay): Verdict {
      const r = verifyReplay(level as PathLevel, replay as SimReplay);
      return { saved: r.saved, dead: r.dead, ticks: r.ticks, score: r.score, stars: r.stars, passed: r.passed, hash: r.hash };
    },
    limits(level: unknown) {
      const l = level as PathLevel;
      return { maxTicks: l.timeLimit, quota: l.saveQuota };
    },
    validate(spec: unknown): Problem[] {
      return validate(spec as LevelSpec) as Problem[];
    },
    compile(spec: unknown): PreparedLevel {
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
  // TODO(merge): use pathsim's replay version constant if it exports one under another name.
  const replay = encodeReplay({ v: pathsim.REPLAY_VERSION ?? 1, seed: 1, ticks: sim.tick, inputs });
  const v = rules.verify(compiled.level, rules.decodeReplay(replay));
  return { replay, claimed: { saved: v.saved, score: v.score, ticks: v.ticks } };
}
