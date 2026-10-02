/// <reference lib="webworker" />
import { LState, PathSim, decodeReplay, verifyReplay } from "@driftlings/pathsim";
import { compile, type LevelSpec } from "@driftlings/levels3";

/**
 * The flow test, off the main thread: the level left alone (nobody guides anyone), and, if the
 * maker kept a clear, that clear played on the level as it is now. Sends back how many came home
 * and footprints along the way (x, y, z and 1 for a Driftling that got home, 0 for one that didn't).
 */
export interface FlowRequest {
  gen: number;
  spec: LevelSpec;
  clear?: string;
}
export interface FlowResult {
  gen: number;
  ok: boolean;
  saved: number;
  lost: number;
  total: number;
  quota: number;
  ticks: number;
  /** x, y, z, fate per footprint. */
  dots: Float32Array;
  clear?: { saved: number; passed: boolean; score: number; stars: number } | null;
  error?: string;
}

/** Longest a flow test runs (five minutes of play). */
const MAX_TICKS = 60 * 60 * 5;
const MAX_DOTS = 1400;

self.onmessage = (ev: MessageEvent<FlowRequest>) => {
  const { gen, spec, clear } = ev.data;
  const post = (r: FlowResult) => (self as unknown as Worker).postMessage(r, [r.dots.buffer]);
  try {
    const level = compile(spec).level;
    const sim = new PathSim(level, 1);
    const trails: number[][] = [];
    while (!sim.finished && sim.tick < Math.min(MAX_TICKS, level.timeLimit)) {
      sim.step();
      if (sim.tick % 14) continue;
      for (let i = 0; i < sim.stats.spawned; i++) {
        const s = sim.lem.state[i]!;
        if (s === LState.DEAD || s === LState.SAVED || s === LState.ARRIVE) continue;
        const p = sim.posOf(i);
        (trails[i] ??= []).push(p[0] / 1024, p[1] / 1024, p[2] / 1024);
      }
    }
    const total = trails.reduce((n, t) => n + (t ? t.length / 3 : 0), 0);
    const every = Math.max(1, Math.ceil(total / MAX_DOTS));
    const out: number[] = [];
    trails.forEach((t, i) => {
      if (!t) return;
      const home = sim.lem.state[i] === LState.SAVED || sim.lem.state[i] === LState.EXITING ? 1 : 0;
      for (let k = 0; k < t.length / 3; k += every) out.push(t[k * 3]!, t[k * 3 + 1]!, t[k * 3 + 2]!, home);
    });
    let kept: FlowResult["clear"] = null;
    if (clear) {
      try {
        const v = verifyReplay(level, decodeReplay(clear));
        kept = { saved: v.saved, passed: v.passed, score: v.score, stars: v.stars };
      } catch {
        kept = { saved: 0, passed: false, score: 0, stars: 0 };
      }
    }
    post({ gen, ok: true, saved: sim.stats.saved, lost: sim.stats.dead, total: level.driftlings, quota: level.saveQuota, ticks: sim.tick, dots: new Float32Array(out), clear: kept });
  } catch (e) {
    post({ gen, ok: false, saved: 0, lost: 0, total: spec.driftlings, quota: spec.quota, ticks: 0, dots: new Float32Array(0), error: (e as Error).message });
  }
};
