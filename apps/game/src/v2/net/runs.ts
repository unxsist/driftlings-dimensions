import type { LeaderboardResponse, LevelKey, ReplayResponse, RunRequest, RunResponse } from "@driftlings/net";
import { SIM_VERSION, encodeReplay, type Input } from "@driftlings/pathsim";
import { authed, maybeAuthed } from "./account";
import { OfflineError } from "./client";
import { markOffline, serverStatus } from "./health";
import { enqueueRun } from "./queue";

/**
 * Ranked runs and leaderboards. A finished run goes to the server, which plays it again and
 * ranks its score; while the server is out of reach it waits in the offline queue.
 */

export interface PlayedRun {
  /** `c:<campaign file>` or `u:<community code>`. */
  levelKey: LevelKey;
  /** Every input of the run, in tick order (pathsim's `Input`s, from the session). */
  inputs: Input[];
  /** Ranked runs are played with seed 1. */
  seed: number;
  /** The tick the run ended on. */
  ticks: number;
  saved: number;
  score: number;
  /** pathsim's `fingerprint()` of the compiled level the run was played on. */
  fingerprint: string;
}

/** What became of a run: ranked now, or waiting for the server. */
export type SubmitOutcome = ({ queued: false } & RunResponse) | { queued: true };

/** The request body for a run (also what the offline queue keeps). */
export function runRequest(r: PlayedRun): RunRequest {
  return {
    levelKey: r.levelKey,
    replay: encodeReplay({ v: SIM_VERSION, seed: r.seed, ticks: r.ticks, inputs: r.inputs }),
    claimed: { saved: r.saved, score: r.score, ticks: r.ticks },
    simVersion: String(SIM_VERSION),
    fingerprint: r.fingerprint,
  };
}

/**
 * Send a finished run to be ranked. Offline (or the server can't be reached) it's queued and
 * `{ queued: true }` comes back; an outdated game throws ApiError `sim_outdated`.
 */
export async function submitRun(r: PlayedRun): Promise<SubmitOutcome> {
  const body = runRequest(r);
  const status = await serverStatus();
  if (status === "offline") {
    enqueueRun(body);
    return { queued: true };
  }
  try {
    const res = await authed<RunResponse>("POST", "/api/runs", body);
    return { queued: false, ...res };
  } catch (e) {
    if (!(e instanceof OfflineError)) throw e;
    markOffline();
    enqueueRun(body);
    return { queued: true };
  }
}

/** A level key in a path (the colon stays readable: `/api/leaderboard/c:first-steps`). */
const keyPath = (key: LevelKey) => encodeURIComponent(key).replace(/%3A/gi, ":");

/** A level's board: the top `limit` (default 10), plus the player's row and their neighbours. */
export function leaderboard(levelKey: LevelKey, opts: { around?: "me"; limit?: number } = {}): Promise<LeaderboardResponse> {
  const q = new URLSearchParams();
  if (opts.limit) q.set("limit", String(opts.limit));
  if (opts.around) q.set("around", opts.around);
  const qs = q.toString();
  return maybeAuthed<LeaderboardResponse>("GET", `/api/leaderboard/${keyPath(levelKey)}${qs ? `?${qs}` : ""}`);
}

/** A ranked run to watch (decode `replay` with pathsim's `decodeReplay`). */
export function replay(levelKey: LevelKey, playerId: string): Promise<ReplayResponse> {
  return maybeAuthed<ReplayResponse>("GET", `/api/replays/${keyPath(levelKey)}/${encodeURIComponent(playerId)}`);
}
