import type { LevelSpec } from "@driftlings/levels3";
import type { FlowRequest, FlowResult } from "./flowWorker";

/**
 * The flow layer: about 250 ms after the level changes, a worker plays it left alone (and the
 * kept clear, if any) and the editor shows the footprints and "left alone, 12 of 20 get home".
 * Only the latest request's answer counts; a request made while one runs waits its turn (a test
 * takes a moment at most).
 */
export class Flow {
  result: FlowResult | null = null;
  onResult: (r: FlowResult) => void = () => {};
  private worker = new Worker(new URL("./flowWorker.ts", import.meta.url), { type: "module" });
  private gen = 0;
  private running = false;
  private next: FlowRequest | null = null;
  private timer = 0;

  constructor() {
    this.worker.onmessage = (ev: MessageEvent<FlowResult>) => {
      this.running = false;
      if (ev.data.gen === this.gen) {
        this.result = ev.data;
        this.onResult(ev.data);
      }
      this.pump();
    };
    this.worker.onerror = (e) => {
      console.error("[create] flow worker:", e.message);
      this.running = false;
      this.pump();
    };
  }

  request(spec: LevelSpec, clear: string | undefined, delay = 250) {
    window.clearTimeout(this.timer);
    const gen = ++this.gen;
    this.timer = window.setTimeout(() => {
      this.next = { gen, spec: structuredClone(spec), clear };
      this.pump();
    }, delay);
  }

  private pump() {
    if (this.running || !this.next) return;
    this.running = true;
    this.worker.postMessage(this.next);
    this.next = null;
  }

  dispose() {
    this.worker.terminate();
  }
}
