import { STEMS, composeSection, makeMotif, type Motif, type NoteEv, type StemName, type WorldStyle } from "./composer";
import { ShoreBed } from "./shore";
import type { Synth } from "./synth";

export type StemTargets = Record<StemName, number>;

/** Per-stem mix trims. */
const STEM_MIX: StemTargets = { base: 0.85, rhythm: 0.8, melody: 0.9, tension: 0.75, triumph: 0.7 };

/**
 * Plays one world's adaptive score. Notes are generated one 8-bar section at a
 * time and scheduled slightly ahead of the audio clock by `tick()`.
 */
export class WorldPlayer {
  readonly out: GainNode;
  private readonly ambOut: GainNode;
  private readonly stems: Record<StemName, GainNode>;
  private targets: StemTargets;
  private readonly motif: Motif;
  private section: NoteEv[][];
  private sectionIndex = 0;
  private step = 0;
  private nextTime: number;
  private readonly stepDur: number;
  private readonly ambience: AudioScheduledSourceNode[] = [];
  /** Coral Cove's surf, which schedules its own waves and gulls. */
  private shore: ShoreBed | null = null;
  private stopAt = Infinity;
  dead = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly synth: Synth,
    readonly style: WorldStyle,
    dest: AudioNode,
    ambDest: AudioNode,
    start: number,
    targets: StemTargets,
    fadeIn: number,
  ) {
    this.stepDur = 60 / style.bpm / 4;
    this.targets = { ...targets };
    this.out = ctx.createGain();
    this.out.gain.setValueAtTime(0, ctx.currentTime);
    this.out.gain.linearRampToValueAtTime(style.mix ?? 1, start + fadeIn);
    this.out.connect(dest);
    // The ambient bed fades with the music but plays on its own bus (its own volume).
    this.ambOut = ctx.createGain();
    this.ambOut.gain.setValueAtTime(0, ctx.currentTime);
    this.ambOut.gain.linearRampToValueAtTime(1, start + fadeIn);
    this.ambOut.connect(ambDest);
    const stems = {} as Record<StemName, GainNode>;
    for (const s of STEMS) {
      const g = ctx.createGain();
      g.gain.value = targets[s] * STEM_MIX[s];
      g.connect(this.out);
      stems[s] = g;
    }
    this.stems = stems;
    this.motif = makeMotif(style.motifSeed, style.motifDensity);
    this.section = composeSection(style, this.motif, 0);
    this.nextTime = start;
    this.startAmbience(start);
  }

  setTargets(t: StemTargets, tau: number): void {
    const now = this.ctx.currentTime;
    this.targets = { ...t };
    for (const s of STEMS) {
      const g = this.stems[s].gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.setTargetAtTime(t[s] * STEM_MIX[s], now, tau);
    }
  }

  fadeOut(seconds: number): void {
    const now = this.ctx.currentTime;
    const g = this.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + seconds);
    const a = this.ambOut.gain;
    a.cancelScheduledValues(now);
    a.setValueAtTime(a.value, now);
    a.linearRampToValueAtTime(0, now + seconds);
    this.stopAt = now + seconds + 0.05;
    for (const a of this.ambience) {
      try {
        a.stop(now + seconds + 0.1);
      } catch {
        /* already stopped */
      }
    }
    this.shore?.stop(now + seconds + 0.1);
  }

  tick(until: number): void {
    if (this.dead) return;
    const now = this.ctx.currentTime;
    if (now > this.stopAt) {
      this.kill();
      return;
    }
    // fell far behind (background tab / suspended): skip ahead silently
    if (this.nextTime < now - 0.3) {
      const skip = Math.ceil((now - this.nextTime) / this.stepDur);
      for (let i = 0; i < skip; i++) this.advance();
    }
    while (this.nextTime < until && this.nextTime < this.stopAt) {
      this.playStep();
      this.advance();
    }
    this.shore?.tick(until);
  }

  private kill(): void {
    this.dead = true;
    setTimeout(() => (this.out.disconnect(), this.ambOut.disconnect()), 4000);
  }

  private advance(): void {
    this.step++;
    this.nextTime += this.stepDur;
    if (this.step >= this.section.length) {
      this.sectionIndex++;
      this.section = composeSection(this.style, this.motif, this.sectionIndex);
      this.step = 0;
    }
  }

  private playStep(): void {
    const evs = this.section[this.step];
    if (!evs || evs.length === 0) return;
    const sd = this.stepDur;
    const swing = this.step % 2 === 1 ? this.style.swing * sd : 0;
    const now = this.ctx.currentTime;
    for (const ev of evs) {
      if (this.targets[ev.stem] < 0.02) continue; // inaudible stem: save CPU
      const t = Math.max(now, this.nextTime + swing + (ev.off ?? 0) * sd);
      this.synth.play(ev.inst, this.stems[ev.stem], t, ev.midi, ev.dur * sd, ev.vel, ev.pan, ev.chord);
    }
  }

  private startAmbience(t: number): void {
    const kind = this.style.ambience;
    if (!kind) return;
    if (kind === "waves") {
      this.shore = new ShoreBed(this.ctx, this.synth.noise, this.ambOut, t);
      return;
    }
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.synth.noise;
    src.loop = true;
    const g = c.createGain();
    if (kind === "rain") {
      const hp = c.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 500;
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 4200;
      g.gain.value = 0.06;
      src.connect(hp).connect(lp).connect(g).connect(this.ambOut);
      // occasional heavier gusts
      const lfo = c.createOscillator();
      lfo.frequency.value = 0.07;
      const lg = c.createGain();
      lg.gain.value = 0.025;
      lfo.connect(lg).connect(g.gain);
      lfo.start(t);
      this.ambience.push(lfo);
    } else if (kind === "cave") {
      // a low cave rumble, breathing slowly (the drips are in the music)
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 170;
      g.gain.value = 0.05;
      src.connect(lp).connect(g).connect(this.ambOut);
      const lfo = c.createOscillator();
      lfo.frequency.value = 0.04;
      const lg = c.createGain();
      lg.gain.value = 0.02;
      lfo.connect(lg).connect(g.gain);
      lfo.start(t);
      this.ambience.push(lfo);
    } else if (kind === "night") {
      // crickets: a high, narrow band of noise, trilled fast and gated slowly into chirps
      const bp = c.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 4700;
      bp.Q.value = 9;
      g.gain.value = 0;
      src.connect(bp).connect(g).connect(this.ambOut);
      const trill = c.createOscillator();
      trill.type = "square";
      trill.frequency.value = 22;
      const gate = c.createOscillator();
      gate.frequency.value = 0.6;
      // trill × gate (both ±1), scaled to a quiet chirp, drives the cricket band's gain
      const mul = c.createGain();
      mul.gain.value = 0;
      const amp = c.createGain();
      amp.gain.value = 0.03;
      trill.connect(mul);
      gate.connect(mul.gain);
      mul.connect(amp).connect(g.gain);
      trill.start(t);
      gate.start(t);
      this.ambience.push(trill, gate);
    } else {
      // soft breeze
      const bp = c.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 600;
      bp.Q.value = 0.8;
      g.gain.value = 0.018;
      src.connect(bp).connect(g).connect(this.ambOut);
      const lfo = c.createOscillator();
      lfo.frequency.value = 0.09;
      const lg = c.createGain();
      lg.gain.value = 300;
      lfo.connect(lg).connect(bp.frequency);
      const lfo2 = c.createOscillator();
      lfo2.frequency.value = 0.05;
      const lg2 = c.createGain();
      lg2.gain.value = 0.012;
      lfo2.connect(lg2).connect(g.gain);
      lfo.start(t);
      lfo2.start(t);
      this.ambience.push(lfo, lfo2);
    }
    src.start(t, Math.random() * 2);
    this.ambience.push(src);
  }
}
