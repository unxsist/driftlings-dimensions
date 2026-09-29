/**
 * Replay verification worker: re-simulates a replay off the main thread.
 * The pool terminates this worker if a job exceeds its time budget.
 */
import { verifyJob } from "./run";
import { verifyJob2 } from "./run2";
import type { WorkerRequest, WorkerResponse } from "./protocol";

declare const self: { onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null; postMessage(msg: WorkerResponse): void };

self.onmessage = (e) => {
  const { id, job } = e.data;
  let msg: WorkerResponse;
  try {
    msg = { id, ok: true, result: "v2" in job ? verifyJob2(job) : verifyJob(job) };
  } catch (err) {
    msg = { id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(msg);
};
