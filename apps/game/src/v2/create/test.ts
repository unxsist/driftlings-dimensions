import { Vector3 } from "three/webgpu";
import { generate } from "@driftlings/levels3";
import { PlaySession } from "../play/session";
import { SimDriftlings } from "../actors/simDriftlings";
import type { PlayHandle, RunResult } from "../play/types";
import type { Editor } from "./editor";

/**
 * Testing in place: the level plays on the very island being edited (a PlaySession in "test"
 * mode, no intro), with the props merged as the game would have them. "Back to editing" (the
 * results card, or the HUD's map button) takes the session away and puts the editor and its
 * camera back. Every run that finishes is kept; the best passing one is offered as the clear.
 */
export class TestRun {
  session: (PlayHandle & { readonly debug: PlaySession }) | null = null;
  /** Runs finished in this test (best passing first, when asked). */
  runs: RunResult[] = [];
  private cam: { goal: Vector3; target: Vector3; yaw: number; pitch: number; zoom: number } | null = null;
  private driftlings: Promise<SimDriftlings> | null = null;
  onEnd: (best: RunResult | null) => void = () => {};

  constructor(private ed: Editor) {}

  /** The Driftlings' models, loading in the background from the start (tests begin quicker). */
  warm() {
    this.driftlings ??= SimDriftlings.create("/assets/driftling.glb");
  }

  get running() {
    return !!this.session;
  }

  async start() {
    const ed = this.ed;
    if (this.session) return;
    await ed.island.flush();
    const grown = ed.island.current;
    if (!grown) return;
    const gen = generate(structuredClone(ed.spec));
    const rig = ed.world.rig;
    this.cam = { goal: rig.goal.clone(), target: rig.target.clone(), yaw: rig.yaw, pitch: rig.pitchBias, zoom: rig.zoomGoal };
    ed.mode = "test";
    ed.overlay.visible = false;
    ed.labels.visible = false;
    ed.unstage();
    ed.props.hideGhost();
    await ed.props.mergeForTest(ed.spec.props);
    this.runs = [];
    this.warm();
    const driftlings = this.driftlings!;
    this.driftlings = null;
    this.session = await PlaySession.attach({
      world: ed.world, gen, level: ed.record.id, fieldBytes: grown.bytes, mode: "test", controls: ed.controls, intro: false, driftlings,
      onFinish: (r) => this.runs.push(r),
      onExit: () => this.stop(),
    });
    // Look at the portal as the game would.
    rig.yaw = 0.8;
    rig.pitchBias = 0.12;
    const ent = gen.compiled.nodePos[gen.level.entrance.node]!;
    rig.goal.set(ent[0], ent[1], ent[2]);
    rig.zoomGoal = 0.3;
    this.warm();
  }

  /** Back to editing: the session goes, the editor and its camera come back. */
  stop() {
    const ed = this.ed, s = this.session;
    if (!s) return;
    this.session = null;
    s.detach();
    ed.props.unmerge();
    ed.mode = "edit";
    ed.overlay.visible = true;
    ed.labels.visible = true;
    const rig = ed.world.rig, c = this.cam;
    if (c) {
      rig.goal.copy(c.goal);
      rig.target.copy(c.target);
      rig.yaw = c.yaw;
      rig.pitchBias = c.pitch;
      rig.zoomGoal = c.zoom;
    }
    const best = this.runs.filter((r) => r.passed).sort((a, b) => b.score - a.score)[0] ?? null;
    if (ed.island.current) void ed.restage(ed.island.current);
    this.onEnd(best);
  }

  frame(now: number, dt: number) {
    this.session?.frame(now, dt);
  }
}
