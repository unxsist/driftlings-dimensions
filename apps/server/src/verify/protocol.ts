import type { Input, Level, ScoreBreakdown } from "@lr/sim";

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

export type WorkerRequest = { id: number; job: VerifyJob };
export type WorkerResponse = { id: number; ok: true; result: VerifyResult } | { id: number; ok: false; error: string };
