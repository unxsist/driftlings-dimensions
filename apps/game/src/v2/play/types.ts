import type { Input, PathSim } from "@driftlings/pathsim";
import type { Generated } from "@driftlings/levels3";
import type { World } from "../world/world";
import type { SimDriftlings } from "../actors/simDriftlings";
import type { PlayControls } from "./controls";

/**
 * How a level is being played:
 * - `campaign`: progress is recorded, the results offer the next level.
 * - `community`: someone's shared level; no campaign progress, no "next".
 * - `test`: the editor's play-test; the results lead back to editing, and keep the run.
 */
export type PlayMode = "campaign" | "community" | "test";

/** A finished run, with what's needed to replay (and verify) it. */
export interface RunResult {
  passed: boolean;
  saved: number;
  total: number;
  score: number;
  /** 0 when the run didn't pass. */
  stars: number;
  ticks: number;
  seed: number;
  inputs: Input[];
  levelKey?: string;
  /** The level's fingerprint (pathsim `fingerprint()`): the run holds while this is unchanged. */
  fingerprint?: string;
  /** The run as a replay string (pathsim `encodeReplay`, at `SIM_VERSION`). */
  replay?: string;
  /** The level's own solution played it (`solve()`): never ranked or recorded. */
  solved?: boolean;
}

export interface AttachOptions {
  /** The shell and island to play on (it stays when the session detaches). */
  world: World;
  gen: Generated;
  /** The level's key: a campaign file name, a community code, or the editor's draft id. */
  level: string;
  /** The pristine baked terrain (restart and rewind start from it). */
  fieldBytes: Uint8Array;
  mode: PlayMode;
  /** The page's camera and gestures (they stay when the session detaches). */
  controls: PlayControls;
  /** The random seed (default 1). */
  seed?: number;
  /** Show the intro card and hold the Driftlings until it's closed (default true). */
  intro?: boolean;
  /** The Driftlings' models, if they're already loading (else `/assets/driftling.glb`). */
  driftlings?: Promise<SimDriftlings> | SimDriftlings;
  /** A run has finished (before the results card shows). */
  onFinish?(result: RunResult): void;
  /** The level started: the first time (`was` null), or again, with how the run before it stood. */
  onStart?(was: { ticks: number; finished: boolean } | null): void;
  /** The player leaves: the galaxy (campaign, community) or back to editing (test). */
  onExit(): void;
  /** The results card is up: `slot` is an empty place on it for the run's ranking. */
  onResults?(slot: HTMLElement, result: RunResult): void;
}

/** A level being played on a world; `detach()` leaves the world as it was found. */
export interface PlayHandle {
  /** Run and draw one frame (`now` in ms, `dt` in seconds). */
  frame(now: number, dt: number): void;
  /** Remove everything the session added: actors, props, HUD, cards, listeners, timers. */
  detach(): void;
  /** The inputs of the run so far (a replay, with the seed). */
  readonly inputs: Input[];
  /** The last finished run's result, if any. */
  readonly result: RunResult | null;
  /** Start over and play the level's own solution. */
  solve(): void;
  readonly sim: PathSim;
}
