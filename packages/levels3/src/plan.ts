import { LState, PathSim, edgeLen, type Input, type Skill } from "@lr/pathsim";
import type { Compiled } from "./compile";

/**
 * A way to play a level, written as steps (for tests and demos):
 *   { lemming: 0, skill: "builder" }                       give lemming 0 a builder kit
 *   { lemming: 1, guide: "fork", point: "bank" }            lemming 1 stands at `fork`, pointing to `bank`
 *   { lemming: 1, release: true, after: { saved: 8 } }      let the guide go once 8 are home
 *   { lemming: 3, skill: "bomber", near: "wall", within: 2 }  light it when it's near node `wall`
 * Each step waits for its lemming (and its `after` condition), then acts once.
 */
export interface PlanStep {
  lemming: number;
  skill?: Skill;
  guide?: string;
  point?: string;
  release?: boolean;
  /** Only once this node is within `within` units (along its path) ahead. */
  near?: string;
  within?: number;
  /** Wait: until a tick, until so many are home, or until this lemming stands as a guide. */
  after?: { tick?: number; saved?: number; guiding?: boolean };
}

export function runPlan(c: Compiled, steps: PlanStep[], seed = 1, until = c.level.timeLimit) {
  const sim = new PathSim(c.level, seed);
  const node = (n: string) => c.nodeNames.indexOf(n);
  const done = steps.map(() => false);
  const log: Input[] = [];
  const push = (i: Input) => {
    sim.push(i);
    log.push(i);
  };
  // The distance (Q) from lemming i to node n along its edge, if it's heading there.
  const aheadTo = (i: number, n: number) => {
    const L = sim.lem, e = c.level.edges[L.edge[i]!]!;
    const to = L.dir[i]! > 0 ? e.b : e.a;
    if (to !== n) return Infinity;
    return L.dir[i]! > 0 ? edgeLen(e) - L.s[i]! : L.s[i]!;
  };
  while (!sim.finished && sim.tick < until) {
    steps.forEach((st, k) => {
      if (done[k] || st.lemming >= sim.stats.spawned) return;
      if (st.after?.tick !== undefined && sim.tick < st.after.tick) return;
      if (st.after?.saved !== undefined && sim.stats.saved < st.after.saved) return;
      const i = st.lemming, L = sim.lem;
      if (st.after?.guiding && L.state[i] !== LState.GUIDE) return;
      if (st.release) {
        if (L.state[i] === LState.GUIDE) {
          push({ tick: sim.tick, kind: "release", lemming: i });
          done[k] = true;
        }
        return;
      }
      if (st.guide !== undefined) {
        const n = node(st.guide);
        if (sim.guideNode(i) === n) {
          if (st.point) {
            const e = sim.edgesAt(n).find((x) => {
              const E = c.level.edges[x.edge]!;
              return c.nodeNames[E.a === n ? E.b : E.a] === st.point || c.edges[x.edge]!.name === st.point;
            });
            if (e) push({ tick: sim.tick, kind: "point", lemming: i, edge: e.edge });
          }
          done[k] = true;
          return;
        }
        if (L.state[i] === LState.WALK && !L.pendingGuide[i] && aheadTo(i, n) < 1500 && sim.canAssign(i, "guide")) push({ tick: sim.tick, kind: "assign", lemming: i, skill: "guide" });
        return;
      }
      if (st.skill) {
        if (st.near !== undefined && aheadTo(i, node(st.near)) > (st.within ?? 1) * 1024) return;
        if (sim.canAssign(i, st.skill)) {
          push({ tick: sim.tick, kind: "assign", lemming: i, skill: st.skill });
          done[k] = true;
        }
      }
    });
    sim.step();
  }
  return { sim, inputs: log };
}
