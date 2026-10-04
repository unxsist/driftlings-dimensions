import type { LevelKey } from "@driftlings/net";
import type { PathSim } from "@driftlings/pathsim";
import { beforePageHide, track } from "../net/telemetry";
import type { AttachOptions, RunResult } from "./types";

/**
 * A level's play statistics (net/telemetry.ts): started, started again, finished (stars and game
 * time), or left mid-run. Campaign levels and community islands only (not the editor's tests or
 * loose files). Times are game time, in whole seconds.
 */
export function levelStats(level: LevelKey | null, sim: () => PathSim | null) {
  const secs = (ticks: number) => Math.round(ticks / 60);
  /** Left mid-run (to the map, or the page closing): said once. */
  let quitSaid = false;
  const quit = () => {
    const s = sim();
    if (!level || quitSaid || !s || s.finished || s.tick === 0) return;
    quitSaid = true;
    track({ k: "quit", t: Date.now(), level, secs: secs(s.tick) });
  };
  if (level) beforePageHide(quit);
  return {
    onStart: ((was) => {
      if (!level) return;
      quitSaid = false;
      if (!was) track({ k: "start", t: Date.now(), level });
      else track({ k: "restart", t: Date.now(), level, secs: secs(was.ticks) });
    }) satisfies AttachOptions["onStart"],
    onFinish(r: RunResult) {
      if (!level || r.solved) return;
      track({ k: "finish", t: Date.now(), level, passed: r.passed, stars: r.passed ? r.stars : 0, secs: secs(r.ticks) });
    },
    quit,
  };
}
