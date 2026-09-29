import type { Input, Level, ScoreBreakdown } from "@lr/sim";
import type { Input as Input2, Score2 } from "@lr/sim2";

export interface VerifyJob {
  level: Level;
  simVersion: number;
  inputs: Input[];
  ticks: number;
  rewinds: number;
  perks: string[];
  mods: string[];
}

export interface VerifyResult {
  saved: number;
  timeTicks: number;
  finished: boolean;
  hash: number;
  score: ScoreBreakdown;
}

/** A sim v2 replay: the worker loads the level's baked terrain itself. */
export interface VerifyJob2 {
  v2: true;
  levelId: string;
  inputs: Input2[];
  ticks: number;
  seed?: number;
}

export interface VerifyResult2 {
  saved: number;
  timeTicks: number;
  score: Score2;
}

export type WorkerRequest = { id: number; job: VerifyJob | VerifyJob2 };
export type WorkerResponse = { id: number; ok: true; result: VerifyResult | VerifyResult2 } | { id: number; ok: false; error: string };
