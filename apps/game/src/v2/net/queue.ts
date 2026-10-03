import type { ApiErrorCode, RunRequest, RunResponse } from "@driftlings/net";
import { authed } from "./account";
import { ApiError, NET_KEYS, OfflineError, store } from "./client";
import { markOffline } from "./health";

/**
 * Runs that couldn't reach the server wait here (localStorage `driftlings.net.queue`) and go up
 * when it's back: on the next page load, and when the browser comes online. The queue is capped;
 * runs the server can never accept are dropped rather than retried forever.
 */

export interface QueuedRun {
  /** Unique within this device's queue. */
  id: string;
  run: RunRequest;
  /** When it was played (ms). */
  at: number;
  /** Failed attempts that might work later (server errors). */
  tries: number;
}

/** At most this many runs wait; the oldest go first when it's full. */
export const QUEUE_CAP = 40;
/** A run that keeps failing on the server's side is given up after this many tries. */
const MAX_TRIES = 5;

/** The server will never take these, however often we ask. */
export const NON_RETRYABLE: readonly ApiErrorCode[] = [
  "sim_outdated", "score_mismatch", "level_mismatch", "bad_replay", "run_unfinished",
  "bad_request", "too_large", "not_found", "forbidden", "banned",
];

export function queued(): QueuedRun[] {
  try {
    const v = JSON.parse(store.get(NET_KEYS.queue) ?? "[]") as unknown;
    return Array.isArray(v) ? (v as QueuedRun[]).filter((q) => q && typeof q.id === "string" && q.run) : [];
  } catch {
    return [];
  }
}

function save(list: QueuedRun[]) {
  store.set(NET_KEYS.queue, list.length ? JSON.stringify(list) : null);
}

/** Put a run in the queue for later. */
export function enqueueRun(run: RunRequest, at = Date.now()): QueuedRun {
  const entry: QueuedRun = { id: `${at.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, run, at, tries: 0 };
  const list = [...queued(), entry];
  save(list.slice(Math.max(0, list.length - QUEUE_CAP)));
  return entry;
}

export interface FlushResult {
  sent: { entry: QueuedRun; result: RunResponse }[];
  dropped: { entry: QueuedRun; code: ApiErrorCode }[];
  /** Still waiting (the server went away, or asked us to slow down). */
  left: number;
}

let flushing: Promise<FlushResult> | null = null;

/** Send every waiting run, oldest first. Stops at the first sign the server is out of reach. */
export function flushQueue(): Promise<FlushResult> {
  flushing ??= (async () => {
    const out: FlushResult = { sent: [], dropped: [], left: 0 };
    try {
      for (const entry of queued()) {
        try {
          const result = await authed<RunResponse>("POST", "/api/runs", entry.run);
          out.sent.push({ entry, result });
          remove(entry.id);
        } catch (e) {
          if (e instanceof OfflineError) {
            markOffline();
            break;
          }
          if (e instanceof ApiError && NON_RETRYABLE.includes(e.code)) {
            out.dropped.push({ entry, code: e.code });
            remove(entry.id);
            continue;
          }
          if (e instanceof ApiError && (e.code === "rate_limited" || e.code === "quota")) break;
          // Something else on the server's side: try again another time, but not forever.
          bump(entry.id);
        }
      }
    } finally {
      out.left = queued().length;
      flushing = null;
    }
    return out;
  })();
  return flushing;
}

function remove(id: string) {
  save(queued().filter((q) => q.id !== id));
}

function bump(id: string) {
  save(queued().flatMap((q) => (q.id !== id ? [q] : q.tries + 1 >= MAX_TRIES ? [] : [{ ...q, tries: q.tries + 1 }])));
}

let watching = false;

/** Flush now, and whenever the browser comes back online (once per page). */
export function watchQueue(): void {
  if (watching || typeof window === "undefined") return;
  watching = true;
  window.addEventListener("online", () => void flushQueue());
  if (queued().length) void flushQueue();
}
