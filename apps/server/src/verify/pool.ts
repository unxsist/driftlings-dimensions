import { SIM_VERSION } from "@lr/sim";
import type { VerifyJob, VerifyJob2, VerifyResult, VerifyResult2, WorkerRequest, WorkerResponse } from "./protocol";

export class VerifyTimeoutError extends Error {
  override readonly name = "VerifyTimeoutError";
}
export class VerifyBusyError extends Error {
  override readonly name = "VerifyBusyError";
}
export class VerifyFailedError extends Error {
  override readonly name = "VerifyFailedError";
}

export interface Verifier {
  verify(job: VerifyJob): Promise<VerifyResult>;
  verify2(job: VerifyJob2): Promise<VerifyResult2>;
  close(): void;
}

interface Pending {
  id: number;
  job: VerifyJob | VerifyJob2;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resolve(r: any): void;
  reject(e: Error): void;
}

interface Slot {
  worker: Worker;
  busy: Pending | null;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface PoolOptions {
  size?: number;
  /** Max wall time for one re-simulation. */
  timeoutMs?: number;
  /** Max jobs waiting for a worker before new ones are rejected as busy. */
  maxQueue?: number;
  /** Worker module URL (tests). Defaults to ./worker.ts. */
  workerUrl?: string;
}

/** Fixed-size pool of Bun Workers running `worker.ts`. */
export class VerifyPool implements Verifier {
  private slots: Slot[] = [];
  private queue: Pending[] = [];
  private nextId = 1;
  private closed = false;
  private readonly timeoutMs: number;
  private readonly maxQueue: number;
  private readonly workerUrl: string;

  constructor(opts: PoolOptions = {}) {
    const size = Math.max(1, Math.min(8, opts.size ?? 2));
    this.timeoutMs = opts.timeoutMs ?? 5000;
    this.maxQueue = opts.maxQueue ?? 256;
    this.workerUrl = opts.workerUrl ?? new URL("./worker.ts", import.meta.url).href;
    for (let i = 0; i < size; i++) this.slots.push(this.spawn());
  }

  private spawn(): Slot {
    const worker = new Worker(this.workerUrl);
    const slot: Slot = { worker, busy: null, timer: null };
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const p = slot.busy;
      if (!p || e.data.id !== p.id) return;
      this.finish(slot);
      if (e.data.ok) p.resolve(e.data.result);
      else p.reject(new VerifyFailedError(e.data.error));
      this.pump();
    };
    worker.onerror = (e: ErrorEvent) => {
      const p = slot.busy;
      this.replace(slot);
      p?.reject(new VerifyFailedError(e.message || "worker crashed"));
      this.pump();
    };
    return slot;
  }

  private finish(slot: Slot): void {
    if (slot.timer) clearTimeout(slot.timer);
    slot.timer = null;
    slot.busy = null;
  }

  private replace(slot: Slot): void {
    this.finish(slot);
    try {
      slot.worker.terminate();
    } catch {
      /* ignore */
    }
    const i = this.slots.indexOf(slot);
    if (i >= 0 && !this.closed) this.slots[i] = this.spawn();
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (slot.busy) continue;
      const p = this.queue.shift();
      if (!p) return;
      slot.busy = p;
      slot.timer = setTimeout(() => {
        this.replace(slot);
        p.reject(new VerifyTimeoutError(`Replay verification exceeded ${this.timeoutMs}ms`));
        this.pump();
      }, this.timeoutMs);
      const msg: WorkerRequest = { id: p.id, job: p.job };
      slot.worker.postMessage(msg);
    }
  }

  verify(job: VerifyJob): Promise<VerifyResult> {
    // Reject what we can on this thread. Besides being cheaper, it sidesteps a bun quirk: a
    // worker's instant error reply is occasionally never delivered, so a replay that should
    // bounce at once would instead sit until the time budget runs out.
    if (job.simVersion !== SIM_VERSION) return Promise.reject(new VerifyFailedError(`Unsupported sim version ${job.simVersion}`));
    return this.enqueue(job);
  }

  verify2(job: VerifyJob2): Promise<VerifyResult2> {
    return this.enqueue(job);
  }

  private enqueue<R>(job: VerifyJob | VerifyJob2): Promise<R> {
    if (this.closed) return Promise.reject(new VerifyFailedError("pool closed"));
    if (this.queue.length >= this.maxQueue) return Promise.reject(new VerifyBusyError("verification queue full"));
    return new Promise((resolve, reject) => {
      this.queue.push({ id: this.nextId++, job, resolve, reject });
      this.pump();
    });
  }

  close(): void {
    this.closed = true;
    for (const s of this.slots) {
      s.busy?.reject(new VerifyFailedError("pool closed"));
      this.finish(s);
      s.worker.terminate();
    }
    for (const p of this.queue) p.reject(new VerifyFailedError("pool closed"));
    this.queue = [];
    this.slots = [];
  }
}
