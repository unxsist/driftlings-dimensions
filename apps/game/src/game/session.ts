import {
  SIM_VERSION, Simulation, computeScore, perkEffects, skillsAllowed, type Input, type Level, type Replay, type ScoreBreakdown,
  type SimEvent, type SimMod, type Skill, type Snapshot,
} from "@lr/sim";
import { RuleDriver, type Solution } from "@lr/levels";

export const DT = 1 / 60;
const SNAP_EVERY = 30;
const SNAP_KEEP = 40;
export const REWIND_TICKS = 300;

export interface RunResult {
  level: Level;
  score: ScoreBreakdown;
  ticks: number;
  replay: Replay;
  stats: Simulation["stats"];
}

/**
 * One attempt at a level: owns the deterministic sim, the fixed-timestep clock,
 * the input log (which *is* the replay), and rewind snapshots.
 */
export class Session {
  readonly level: Level;
  sim: Simulation;
  readonly perks: string[];
  readonly mods: SimMod[];
  readonly effects: ReturnType<typeof perkEffects>;
  inputs: Input[] = [];
  speed = 1;
  paused = false;
  rewindsUsed = 0;
  rewindCharges: number;
  /** Fraction of the next tick already elapsed (for render interpolation). */
  alpha = 0;
  private acc = 0;
  private snaps: Snapshot[] = [];
  private driver: RuleDriver | null;
  onEvents: (e: SimEvent[]) => void = () => {};
  onReset: () => void = () => {};
  onFinish: (r: RunResult) => void = () => {};
  private done = false;

  /** Optional racing ghost: your personal best, simulated in lockstep. */
  ghost2: Simulation | null = null;
  private ghostQueue: Input[] = [];
  private raceInputs: Input[] | null = null;
  private raceMods: SimMod[] = [];

  constructor(level: Level, opts: { perks?: string[]; upgrades?: SimMod[]; autoplay?: Solution; ghostInputs?: Input[]; race?: { inputs: Input[]; mods: SimMod[] } } = {}) {
    this.level = level;
    this.perks = opts.perks ?? [];
    this.effects = perkEffects(this.perks);
    this.mods = [...new Set([...(opts.upgrades ?? []), ...this.effects.mods])];
    this.sim = new Simulation(level, this.mods);
    this.rewindCharges = this.effects.noRewind ? 0 : 3 + this.effects.extraRewinds;
    this.driver = opts.autoplay ? new RuleDriver(opts.autoplay) : null;
    if (opts.ghostInputs) this.driver = null;
    this.ghost = opts.ghostInputs ? [...opts.ghostInputs].sort((a, b) => a.tick - b.tick) : null;
    if (opts.race) {
      this.raceInputs = [...opts.race.inputs].sort((a, b) => a.tick - b.tick);
      this.raceMods = opts.race.mods;
      this.ghost2 = new Simulation(level, opts.race.mods);
      this.ghostQueue = [...opts.race.inputs].sort((a, b) => a.tick - b.tick);
    }
  }

  private ghost: Input[] | null;

  /** Dev/testing: let a solution script drive this session (recorded like normal inputs). */
  setAutoplay(sol: Solution) {
    this.driver = new RuleDriver(sol);
  }

  get renderTick(): number {
    return this.sim.tick + this.alpha;
  }

  get finished(): boolean {
    return this.sim.finished;
  }

  update(dt: number) {
    if (this.paused || this.done) {
      return;
    }
    this.acc += dt * this.speed;
    let steps = 0;
    while (this.acc >= DT && steps < 12) {
      this.acc -= DT;
      this.step();
      steps++;
      if (this.sim.finished) break;
    }
    if (steps >= 12) this.acc = 0;
    this.alpha = Math.min(1, this.acc / DT);
  }

  private step() {
    const sim = this.sim;
    if (sim.tick % SNAP_EVERY === 0) {
      this.snaps.push(sim.snapshot());
      if (this.snaps.length > SNAP_KEEP) this.snaps.shift();
    }
    if (this.driver) for (const inp of this.driver.inputsFor(sim)) this.push(inp);
    if (this.ghost) while (this.ghost.length && this.ghost[0]!.tick <= sim.tick) this.push(this.ghost.shift()!);
    const ev = sim.step();
    if (ev.length) this.onEvents(ev);
    const g = this.ghost2;
    if (g && !g.finished) {
      while (this.ghostQueue.length && this.ghostQueue[0]!.tick <= g.tick) g.push(this.ghostQueue.shift()!);
      g.step();
    }
    if (sim.finished && !this.done) {
      this.done = true;
      this.onFinish(this.result());
    }
  }

  private push(inp: Input) {
    this.sim.push(inp);
    this.inputs.push(inp);
  }

  assign(i: number, skill: Skill, param?: number): boolean {
    if (!this.sim.canAssign(i, skill)) return false;
    this.push({ tick: this.sim.tick, kind: "assign", lemming: i, skill, ...(param !== undefined ? { param } : {}) });
    return true;
  }

  nuke() {
    if (this.sim.nuked) return;
    this.push({ tick: this.sim.tick, kind: "nuke" });
  }

  snap(s: number) {
    if (this.sim.snap === s) return;
    this.push({ tick: this.sim.tick, kind: "snap", snap: s });
  }

  canPause(): boolean {
    return !this.effects.noPause;
  }

  /** Jump back ~5 s. Inputs after the rewind point are discarded, so the log stays a valid replay. */
  rewind(): boolean {
    if (this.rewindCharges <= 0 || this.done) return false;
    const target = Math.max(0, this.sim.tick - REWIND_TICKS);
    let snap: Snapshot | undefined;
    for (const s of this.snaps) if (s.tick <= target) snap = s;
    if (!snap) return false;
    this.rewindCharges--;
    this.rewindsUsed++;
    const keep = this.inputs.filter((i) => i.tick < target);
    const replayFrom = keep.filter((i) => i.tick >= snap!.tick);
    this.sim.restore(snap);
    this.snaps = this.snaps.filter((s) => s.tick <= snap!.tick);
    let k = 0;
    while (this.sim.tick < target) {
      while (k < replayFrom.length && replayFrom[k]!.tick <= this.sim.tick) this.sim.push(replayFrom[k++]!);
      this.sim.step();
    }
    this.inputs = keep;
    this.acc = 0;
    if (this.ghost2 && this.raceInputs) {
      this.ghost2 = new Simulation(this.level, this.raceMods);
      this.ghostQueue = [...this.raceInputs];
      while (this.ghost2.tick < this.sim.tick && !this.ghost2.finished) {
        while (this.ghostQueue.length && this.ghostQueue[0]!.tick <= this.ghost2.tick) this.ghost2.push(this.ghostQueue.shift()!);
        this.ghost2.step();
      }
    }
    this.onReset();
    return true;
  }

  replay(): Replay {
    return { simVersion: SIM_VERSION, levelId: this.level.id, inputs: this.inputs, ticks: this.sim.tick, rewinds: this.rewindsUsed, perks: this.perks, mods: this.mods.filter((m) => !this.effects.mods.includes(m)) };
  }

  result(): RunResult {
    const sim = this.sim;
    const score = computeScore({
      stats: sim.stats, lemmings: this.level.lemmings, saveQuota: this.level.saveQuota, ticks: sim.tick, parTime: this.level.parTime,
      skillsAllowed: skillsAllowed(this.level), perkMult: this.effects.mult, rewinds: this.effects.noRewind ? 0 : this.rewindsUsed, gemValue: this.effects.gemValue,
    });
    return { level: this.level, score, ticks: sim.tick, replay: this.replay(), stats: sim.stats };
  }
}
