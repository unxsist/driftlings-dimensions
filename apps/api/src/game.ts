import type { Problem, World } from "@driftlings/net";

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
  /** A campaign level's world, English name and star thresholds (for the campaign boards), or null. */
  campaignInfo(file: string): CampaignInfo | null;
  /** Decode a replay for a level strictly (caps from the level); throws on anything malformed. */
  decodeReplay(text: string, level: unknown): Replay;
  /** Re-run a replay on a level and score it (pure and deterministic). */
  verify(level: unknown, replay: Replay): Verdict;
  /**
   * A replay recorded under an older simulation version, carried over to this one: the same
   * inputs, marked with the current version (null if it can't be read at all). The new rules may
   * play it out differently, so verify it again before keeping it.
   */
  carryOver(text: string): string | null;
  /** Limits read from a compiled level. */
  limits(level: unknown): { maxTicks: number; quota: number };
  /** Every problem with a written level (levels3's `validate`). Errors block publishing. */
  validate(spec: unknown): Problem[];
  /** Compile a written level; throws if it can't be compiled. */
  compile(spec: unknown): PreparedLevel;
}

/** What the campaign boards need to know about a campaign level. */
export interface CampaignInfo {
  world: World;
  name: string;
  /** The scores for 2 and 3 stars (a clear is 1). */
  stars: [number, number];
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
  /** The level was over exactly on the replay's last tick (not cut short, not run on past it). */
  complete: boolean;
  score: number;
  stars: number;
  passed: boolean;
  hash: string | number;
}
