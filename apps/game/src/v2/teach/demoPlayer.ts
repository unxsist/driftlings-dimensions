import { Vector3, type Object3D } from "three/webgpu";
import { LState, PathSim, blastPoint, edgeLen, edgePoint, type Input, type SimEvent } from "@driftlings/pathsim";
import type { DemoKey } from "@driftlings/levels3";
import { SimDriftlings } from "../actors/simDriftlings";
import { Planks } from "../world/levelProps";
import { loadBridge } from "../world/decor";
import { PathView } from "../path/pathView";
import { SimEvents, type EventStage } from "../play/simEvents";
import { inset } from "../gfx/pipeline";
import { warmUp } from "../gfx/warmUp";
import { settings } from "../ui/settings";
import type { DemoIsland, DemoStage } from "./demoStage";
import { GroundProbe, type Carve } from "../terrain/groundProbe";
import { AirPaths } from "../path/airPaths";

const Q = 1024;
const DT = 1 / 60;
const wv = (p: readonly number[]) => new Vector3(p[0]! / Q, p[1]! / Q, p[2]! / Q);
/** The quiet before the first Driftling comes out goes by this much faster. */
const LEAD_IN = 4;
/** Seconds held on the finished island, and to fade out or in between two plays. */
const HOLD = 1.4, FADE = 0.35;

/**
 * Plays a demo island: its solution's inputs replayed in a fresh simulation (exactly as the
 * level would play them), the Driftlings, planks, signposts, links and terrain following it,
 * over and over (a soft fade between plays). With reduced motion it holds still frames instead:
 * the demo's poster, and a few moments either side of it to step through.
 *
 * One player per page: its Driftlings and planks go along to whichever island is on show.
 */
export class DemoPlayer {
  private driftlings: SimDriftlings | null = null;
  private planks: Planks | null = null;
  private ready: Promise<void>;
  isl: DemoIsland | null = null;
  private sim: PathSim | null = null;
  private view: PathView | null = null;
  /** Each island's ground (its probe) and its links' drawn lines, made the first time it plays. */
  private footings = new WeakMap<DemoIsland, { probe: GroundProbe; air: AirPaths }>();
  private foot: { probe: GroundProbe; air: AirPaths } | null = null;
  private queue: Input[] = [];
  private events: SimEvents | null = null;
  private acc = 0;
  /** Where in the loop: playing, holding the end, fading out, fading in. */
  private phase: "play" | "hold" | "out" | "in" = "in";
  private phaseT = 0;
  /** Reduced motion: the still frames (ticks) and the one shown. */
  frames: number[] = [];
  frame = 0;
  private still = false;
  /** Still frames: draw the next few frames (the terrain bake comes back a frame or two later). */
  private redraw = 0;
  /** Bumped whenever another demo is asked for (a slower load mustn't win). */
  private ask = 0;
  /** Drawn at least once since the demo was put on: the window may show it. */
  drawn = false;
  /** Every other frame on the low preset. */
  private odd = false;
  /** Hears of the still frame changing (the step buttons' label). */
  onFrame: (() => void) | null = null;

  constructor(readonly stage: DemoStage) {
    this.ready = (async () => {
      const [d, { plank }] = await Promise.all([SimDriftlings.create("/assets/driftling.glb"), loadBridge()]);
      this.driftlings = d;
      this.planks = new Planks(plank.clone(true));
      d.prepare(8);
      d.eye = this.stage.rig.camera.position;
    })();
  }

  /** The Driftlings' models and the plank are in. */
  get loaded() {
    return this.ready;
  }

  /** Put this demo on (the window shows it from its first drawn frame). */
  async play(key: DemoKey): Promise<void> {
    const ask = ++this.ask;
    const [isl] = await Promise.all([this.stage.island(key), this.ready]);
    if (ask !== this.ask) return;
    this.attach(isl);
  }

  private attach(isl: DemoIsland) {
    const d = this.driftlings!, planks = this.planks!;
    this.isl = isl;
    this.drawn = false;
    this.stage.show(isl);
    isl.group.add(d.group, planks.group);
    d.exitHub = isl.homes[0]?.tree.hub ?? null;
    d.prepare(isl.level.driftlings);
    const stage = { world: { grass: isl.dressing.grass }, level: isl.level, planks } as unknown as EventStage;
    this.events = new SimEvents(stage);
    // The Driftlings stand on the island as drawn, as in a level (actors/footing.ts).
    let foot = this.footings.get(isl);
    if (!foot) {
      const probe = new GroundProbe(isl.fieldBytes);
      this.footings.set(isl, (foot = { probe, air: new AirPaths(isl.level, probe) }));
    }
    this.foot = foot;
    d.footing.probe = foot.probe;
    this.still = settings().access.reduceMotion;
    d.still = this.still;
    const poster = Math.min(isl.ends, isl.demo.poster ?? Math.round(isl.ends / 2));
    const spread = [0.12, 0.3, 0.55, 0.78, 0.96].map((k) => Math.round(isl.ends * k)).filter((t) => Math.abs(t - poster) > 45);
    this.frames = [...new Set([...spread, poster])].sort((a, b) => a - b);
    this.frame = this.frames.indexOf(poster);
    if (this.still) this.seek(poster);
    else {
      this.restart();
      this.phase = "in";
      this.phaseT = 0;
    }
  }

  /** Reduced motion: show the still frame `k` steps on (or back). */
  step(k: number) {
    if (!this.isl || !this.frames.length) return;
    this.frame = (this.frame + k + this.frames.length) % this.frames.length;
    this.seek(this.frames[this.frame]!);
  }

  /** Back to the start of the run. */
  private restart() {
    const isl = this.isl!;
    this.sim = new PathSim(isl.level, 1);
    this.foot?.probe.reset();
    this.view = new PathView(this.sim, this.foot?.air ?? null, this.foot?.probe ?? null);
    const c = isl.entrance.core;
    this.view.arriveFrom = [c.x * Q, c.y * Q, c.z * Q].map(Math.round) as [number, number, number];
    this.queue = isl.inputs.slice();
    this.acc = 0;
    this.planks!.clear();
    isl.dressing.grass.clearHoles();
    this.driftlings!.reset();
    this.driftlings!.hovered = -1;
    void isl.dressing.terrain.reload(isl.fieldBytes.slice());
  }

  /** Reduced motion: the island as it stands at `tick`, still. */
  private seek(tick: number) {
    const isl = this.isl!;
    this.sim = new PathSim(isl.level, 1);
    this.foot?.probe.reset();
    this.view = new PathView(this.sim, this.foot?.air ?? null, this.foot?.probe ?? null);
    const c = isl.entrance.core;
    this.view.arriveFrom = [c.x * Q, c.y * Q, c.z * Q].map(Math.round) as [number, number, number];
    this.planks!.clear();
    isl.dressing.grass.clearHoles();
    this.driftlings!.reset();
    this.queue = isl.inputs.slice();
    const brushes: unknown[] = [];
    while (this.sim.tick < tick && !this.sim.finished) {
      while (this.queue.length && this.queue[0]!.tick <= this.sim.tick) this.sim.push(this.queue.shift()!);
      this.driftlings!.beforeStep(this.view);
      for (const e of this.sim.step()) this.events!.terrainFor(e, brushes, true);
      this.view.sync();
    }
    this.foot?.probe.add(brushes as Carve[], 0);
    void isl.dressing.terrain.reload(isl.fieldBytes.slice(), brushes).then(() => (this.redraw = 3));
    this.redraw = 3;
    this.onFrame?.();
  }

  /** The next driftling a skill goes to, shown with its ring a moment before. */
  private cue() {
    const sim = this.sim!;
    const next = this.queue.find((i) => i.kind === "assign" || i.kind === "point" || i.kind === "release");
    const who = next && "driftling" in next && next.tick - sim.tick < 50 ? next.driftling : -1;
    this.driftlings!.hovered = who >= 0 && sim.lem.state[who] !== LState.DEAD && sim.lem.state[who] !== LState.SAVED ? who : -1;
  }

  /** Visual echoes of what happened (no sounds, no banners: it's a picture in a card). */
  private echo(events: SimEvent[]) {
    const isl = this.isl!, d = this.driftlings!, dirt = this.stage.dirt, view = this.view!, sim = this.sim!;
    const brushes: unknown[] = [];
    const at = (i: number) => new Vector3(...view.pos(i));
    for (const e of events) {
      this.events!.terrainFor(e, brushes, false);
      switch (e.t) {
        case "spawn":
          isl.entrance.spawn();
          break;
        case "land":
          d.onLand(e.id, 800, performance.now() / 1000);
          break;
        case "assign":
          d.onPicked(e.id, performance.now() / 1000);
          break;
        case "saved":
          isl.homes[0]?.tree.cheer();
          if (isl.homes[0]) dirt.burst(isl.homes[0].tree.hub.clone(), 16, 0.6, [1.0, 0.85, 0.5]);
          break;
        case "death":
          dirt.burst(at(e.id), 24, 0.7, [0.37, 0.52, 0.86]);
          break;
        case "work":
          if (e.kind !== "bridge") dirt.burst(wv(e.pos).add(new Vector3(0, 0.6, 0)), 10, 0.5);
          break;
        case "explode":
          dirt.burst(wv(e.pos), 90, 1.6);
          for (const k of e.opened) dirt.burst(wv(blastPoint(isl.level.edges[k]!)).add(new Vector3(0, 1, 0)), 30, 1);
          break;
        case "open":
        case "lit":
        case "crumble": {
          const E = isl.level.edges[e.edge]!;
          dirt.burst(wv(edgePoint(E, Math.trunc(edgeLen(E) / 2))).add(new Vector3(0, 0.7, 0)), 40, 1, e.t === "crumble" ? [0.55, 0.42, 0.3] : [0.7, 0.92, 1.0]);
          break;
        }
        case "bounce":
          isl.links.bounced(sim.lem.edge[e.id]!);
          dirt.burst(at(e.id), 14, 0.5, [0.6, 1.0, 0.95]);
          break;
        case "post":
          dirt.burst(wv(isl.level.nodes[e.node]!.pos).add(new Vector3(0.5, 1.2, 0.3)), 14, 0.5, [1.0, 0.85, 0.5]);
          break;
        default:
          break;
      }
    }
    if (brushes.length) {
      isl.dressing.terrain.applyBrushes(brushes);
      this.foot?.probe.add(brushes as Carve[], isl.dressing.terrain.edits);
    }
  }

  /**
   * One frame: run the demo on and draw it into the inset window. `warm`: also draw everything
   * that can turn up in it (gear, planks, signposts), this once, so nothing compiles later.
   */
  update(now: number, dt: number, warm = false) {
    const isl = this.isl, sim = this.sim, view = this.view, d = this.driftlings;
    if (!isl || !sim || !view || !d) return;
    const t = now / 1000;
    if (this.still !== settings().access.reduceMotion) {
      this.attach(isl);
      return;
    }
    let move = dt;
    if (this.still) {
      inset.fade.value = 1;
      if (this.redraw <= 0 && this.drawn && !warm) return;
      this.redraw--;
      move = 0;
    } else {
      this.phaseT += dt;
      if (this.phase === "in") {
        inset.fade.value = Math.min(1, this.phaseT / FADE);
        if (this.phaseT >= FADE) this.phase = "play";
      } else if (this.phase === "hold" && this.phaseT >= HOLD) {
        this.phase = "out";
        this.phaseT = 0;
      } else if (this.phase === "out") {
        inset.fade.value = Math.max(0, 1 - this.phaseT / FADE);
        if (this.phaseT >= FADE) {
          if (!isl.demo.loop) return;
          this.restart();
          this.phase = "in";
          this.phaseT = 0;
        }
      }
      if (this.phase !== "out") {
        this.acc += dt * (sim.stats.spawned === 0 ? LEAD_IN : 1);
        let steps = 0;
        while (this.acc >= DT && steps < 12) {
          this.acc -= DT;
          while (this.queue.length && this.queue[0]!.tick <= sim.tick) sim.push(this.queue.shift()!);
          d.beforeStep(view);
          this.echo(sim.step());
          view.sync();
          steps++;
          if (sim.finished) break;
        }
        if ((sim.finished || sim.tick > isl.ends + 90) && this.phase === "play") {
          this.phase = "hold";
          this.phaseT = 0;
        }
        this.cue();
      }
    }
    // Half the frames on the low preset (the picture holds in between).
    const low = settings().graphics.preset === "low";
    this.odd = !this.odd;
    if (low && this.odd && this.drawn && !warm && !this.still) return;
    const alpha = this.still ? 1 : Math.min(1, this.acc / DT);
    const stage = this.stage;
    let unwarm: (() => void) | undefined;
    if (warm) {
      // (A stand-in plank and signpost, freed after; the Driftlings are the real ones, all gear on.)
      const standIns: (Object3D | null)[] = [this.planks!.specimen(), isl.arrows.specimen()];
      const undo = warmUp(stage.scene, [isl.group, ...d.specimens(), ...standIns]);
      unwarm = () => {
        undo();
        for (const o of standIns) o?.removeFromParent();
      };
    }
    stage.draw(() => {
      // Still frames: the walk cycles a step on, so nobody stands stiff mid-stride.
      if (this.foot) this.foot.probe.shown = this.isl!.dressing.terrain.editsShown;
      d.update(view, alpha, t, this.still ? 0.4 : dt, 1);
      isl.links.update(this.still ? 1 : dt, t, sim, (i) => d.positionOf(i) ?? null);
      isl.arrows.update(sim, this.still ? 1 : dt, -1, false, "");
      this.planks!.update(this.still ? 2 : dt);
      isl.entrance.update(t, move, stage.rig.camera.position);
      for (const h of isl.homes) h.tree.update(move, t);
      isl.dressing.setLanterns(d.lanternSpots(view));
      isl.dressing.update(t, move, d.positions(), FAR);
      stage.dirt.update(move);
      stage.place();
    }, unwarm);
    this.drawn = true;
  }

  /** Draw this island once with everything that can turn up in it (behind the loading screen). */
  warm(isl: DemoIsland, now: number) {
    if (!this.driftlings) return;
    this.ask++;
    this.attach(isl);
    // At a few moments through the run, so whatever turns up along the way (a signpost, planks,
    // a Driftling's gear, a link's state) has been drawn.
    for (const tick of this.frames) {
      this.seek(tick);
      this.update(now, DT, true);
    }
    this.drawn = false;
  }

  /** Stop: nothing more is drawn until the next `play()`. */
  stop() {
    this.ask++;
    this.isl = null;
    this.sim = null;
  }
}

/** A cursor nowhere near (the fireflies follow the pointer in the game). */
const FAR = { x: 9, y: 9 } as never;
