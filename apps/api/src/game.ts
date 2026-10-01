import type { Problem } from "@driftlings/net";

/**
 * Everything the API needs from the game's rules, kept behind an interface so the server can be
 * tested with a stand-in (`fakeGame.ts`) and the real rules (`gameRules.ts`, built on pathsim and
 * levels3) can change without touching the routes.
 *
 * "Level" here is the compiled path level the simulation walks (pathsim's `PathLevel`): it is
 * stored as JSON for community levels, so it must survive `JSON.stringify` and `JSON.parse`.
 */
export interface GameRules {
  /** A name for logs and `/api/health` ("pathsim", "fake"). */
  readonly label: string;
  /** The simulation's version: replays and fingerprints only compare within one version. */
  readonly simVersion: string;
  /** The campaign's level files (keys are `c:<file>`). */
  readonly campaignKeys: readonly string[];
  /** A campaign level by file name, compiled, or null if there's no such level. */
  campaignLevel(file: string): PreparedLevel | null;
  /** Decode a replay string strictly; throws on anything malformed or over the caps. */
  decodeReplay(text: string): Replay;
  /** Re-run a replay on a level and score it (pure and deterministic). */
  verify(level: unknown, replay: Replay): Verdict;
  /** Limits read from a compiled level. */
  limits(level: unknown): { maxTicks: number; quota: number };
  /** Every problem with a written level (levels3's `validate`). Errors block publishing. */
  validate(spec: unknown): Problem[];
  /** Compile a written level; throws if it can't be compiled. */
  compile(spec: unknown): PreparedLevel;
}

/** A compiled level ready to verify against, and its fingerprint. */
export interface PreparedLevel {
  level: unknown;
  fingerprint: string;
}

/** A decoded replay (pathsim's `Replay`). */
export interface Replay {
  v: number;
  seed: number;
  ticks: number;
  inputs: readonly unknown[];
}

/** What re-running a replay gives (pathsim's `verifyReplay`). */
export interface Verdict {
  saved: number;
  dead: number;
  ticks: number;
  score: number;
  stars: number;
  passed: boolean;
  hash: string | number;
}
