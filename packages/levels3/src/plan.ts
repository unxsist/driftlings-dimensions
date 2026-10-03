import { LState, PathSim, edgeLen, type Input, type Skill } from "@driftlings/pathsim";
import type { Compiled } from "./compile";

/**
 * A way to play a level, written as steps (for tests and demos):
 *   { driftling: 0, skill: "builder" }                       give driftling 0 a builder kit
 *   { driftling: 1, guide: "fork", point: "bank" }            driftling 1 stands at `fork`, pointing to `bank`
 *   { driftling: 1, release: true, after: { saved: 8 } }      let the guide go once 8 are home
 *   { driftling: 3, skill: "bomber", near: "wall", within: 2 }  light it when it's near node `wall`
 *   { driftling: 0, rate: 99 }                                 release the rest faster (once driftling 0 is out)
 *   { driftling: 0, post: "beach", point: "bay" }               plant a signpost at `beach` pointing to `bay` (or
 *                                                              point the guide standing there)
 * Each step waits for its driftling (and its `after` condition), then acts once. A guide step for
 * a driftling already standing there (with a later `after`) points it somewhere else.
 */
export interface PlanStep {
  driftling: number;
  skill?: Skill;
  guide?: string;
  point?: string;
  release?: boolean;
  /** Set the release rate (1 … 99). */
  rate?: number;
  /** Plant a signpost at this node, pointing to `point` (a guide already there turns that way). */
  post?: string;
  /** Only once this node is within `within` units (along its path) ahead. */
  near?: string;
  within?: number;
  /** Wait: until a tick, until so many are home, or until this driftling stands as a guide. */
  after?: { tick?: number; saved?: number; guiding?: boolean };
}

export function runPlan(c: Compiled, steps: PlanStep[], seed = 1, until = c.level.timeLimit) {
  const sim = new PathSim(c.level, seed);
  const node = (n: string) => c.nodeNames.indexOf(n);
  // The edge from node n toward `to` (a neighbouring node's name, or an edge's name).
  const toward = (n: number, to: string) => sim.edgesAt(n).find((x) => {
    const E = c.level.edges[x.edge]!;
    return c.nodeNames[E.a === n ? E.b : E.a] === to || c.edges[x.edge]!.name === to;
  })?.edge;
  const done = steps.map(() => false);
  const log: Input[] = [];
  const push = (i: Input) => {
    sim.push(i);
    log.push(i);
  };
  // The distance (Q) from driftling i to node n along its edge, if it's heading there.
  const aheadTo = (i: number, n: number) => {
    const L = sim.lem, e = c.level.edges[L.edge[i]!]!;
    const to = L.dir[i]! > 0 ? e.b : e.a;
    if (to !== n) return Infinity;
    return L.dir[i]! > 0 ? edgeLen(e) - L.s[i]! : L.s[i]!;
  };
  while (!sim.finished && sim.tick < until) {
    steps.forEach((st, k) => {
      if (done[k] || st.driftling >= sim.stats.spawned) return;
      if (st.after?.tick !== undefined && sim.tick < st.after.tick) return;
      if (st.after?.saved !== undefined && sim.stats.saved < st.after.saved) return;
      const i = st.driftling, L = sim.lem;
      if (st.after?.guiding && L.state[i] !== LState.GUIDE) return;
      if (st.rate !== undefined) {
        push({ tick: sim.tick, kind: "rate", rate: st.rate });
        done[k] = true;
        return;
      }
      if (st.post !== undefined) {
        const n = node(st.post), e = toward(n, st.point ?? "");
        if (e !== undefined) push({ tick: sim.tick, kind: "post", node: n, edge: e });
        done[k] = true;
        return;
      }
      if (st.release) {
        if (L.state[i] === LState.GUIDE) {
          push({ tick: sim.tick, kind: "release", driftling: i });
          done[k] = true;
        }
        return;
      }
      if (st.guide !== undefined) {
        const n = node(st.guide);
        if (sim.guideNode(i) === n) {
          if (st.point) {
            const e = toward(n, st.point);
            if (e !== undefined) push({ tick: sim.tick, kind: "point", driftling: i, edge: e });
          }
          done[k] = true;
          return;
        }
        if (L.state[i] === LState.WALK && !L.pendingGuide[i] && aheadTo(i, n) < 1500 && sim.canAssign(i, "guide")) push({ tick: sim.tick, kind: "assign", driftling: i, skill: "guide" });
        return;
      }
      if (st.skill) {
        if (st.near !== undefined && aheadTo(i, node(st.near)) > (st.within ?? 1) * 1024) return;
        if (sim.canAssign(i, st.skill)) {
          push({ tick: sim.tick, kind: "assign", driftling: i, skill: st.skill });
          done[k] = true;
        }
      }
    });
    sim.step();
  }
  return { sim, inputs: log };
}
