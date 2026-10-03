import { mtof } from "./util";

/** Instruments the composer can schedule. */
export type InstId =
  | "kalimba"
  | "marimba"
  | "piano"
  | "musicBox"
  | "bell"
  | "glass"
  | "harp"
  | "bass"
  | "twinkle"
  | "flute"
  | "pad"
  | "drone"
  | "swell"
  | "shaker"
  | "brush"
  | "kick"
  | "tick"
  | "tock"
  | "tom"
  | "taiko"
  | "inkDrop"
  | "bird"
  // Coral Cove
  | "uke"
  | "steelPan"
  | "bongo";

interface Partial {
  ratio: number;
  gain: number;
  /** time constant (s) */
  decay: number;
}

interface FmPreset {
  type: OscillatorType;
  attack: number;
  /** approx. time (s) to fade to silence */
  decay: number;
  ratio: number;
  /** modulation index (as a multiple of the carrier freq) */
  index: number;
  indexDecay: number;
  partials: Partial[];
  lp: number;
  gain: number;
  /** stop ringing when the note duration ends (felt dampers) */
  damp: boolean;
}

export type FmInst = "kalimba" | "marimba" | "piano" | "musicBox" | "bell" | "glass" | "harp" | "bass" | "twinkle" | CoveFm;
/** Coral Cove's tuned percussion. */
type CoveFm = "steelPan";

const PRESETS: Record<FmInst, FmPreset> = {
  kalimba: {
    type: "sine",
    attack: 0.003,
    decay: 1.6,
    ratio: 2,
    index: 0.9,
    indexDecay: 0.05,
    partials: [{ ratio: 5.95, gain: 0.35, decay: 0.05 }],
    lp: 0,
    gain: 0.5,
    damp: false,
  },
  marimba: {
    type: "sine",
    attack: 0.002,
    decay: 0.9,
    ratio: 4,
    index: 0.5,
    indexDecay: 0.025,
    partials: [
      { ratio: 4, gain: 0.3, decay: 0.07 },
      { ratio: 9.9, gain: 0.08, decay: 0.02 },
    ],
    lp: 0,
    gain: 0.55,
    damp: false,
  },
  piano: {
    type: "sine",
    attack: 0.005,
    decay: 2.6,
    ratio: 1,
    index: 1.4,
    indexDecay: 0.22,
    partials: [
      { ratio: 2, gain: 0.25, decay: 0.6 },
      { ratio: 3.01, gain: 0.08, decay: 0.25 },
    ],
    lp: 2400,
    gain: 0.42,
    damp: true,
  },
  musicBox: {
    type: "sine",
    attack: 0.002,
    decay: 1.8,
    ratio: 3.5,
    index: 0.35,
    indexDecay: 0.08,
    partials: [
      { ratio: 4.02, gain: 0.3, decay: 0.12 },
      { ratio: 2, gain: 0.12, decay: 0.4 },
    ],
    lp: 0,
    gain: 0.33,
    damp: false,
  },
  bell: {
    type: "sine",
    attack: 0.004,
    decay: 3.4,
    ratio: 3.5,
    index: 1.6,
    indexDecay: 0.6,
    partials: [
      { ratio: 2.76, gain: 0.16, decay: 0.9 },
      { ratio: 5.4, gain: 0.08, decay: 0.3 },
    ],
    lp: 0,
    gain: 0.28,
    damp: false,
  },
  glass: {
    type: "sine",
    attack: 0.002,
    decay: 1.4,
    ratio: 7.01,
    index: 0.7,
    indexDecay: 0.15,
    partials: [{ ratio: 2.32, gain: 0.25, decay: 0.45 }],
    lp: 0,
    gain: 0.22,
    damp: false,
  },
  harp: {
    type: "triangle",
    attack: 0.003,
    decay: 2.0,
    ratio: 1,
    index: 0.7,
    indexDecay: 0.09,
    partials: [{ ratio: 2, gain: 0.15, decay: 0.3 }],
    lp: 3400,
    gain: 0.4,
    damp: false,
  },
  bass: {
    type: "triangle",
    attack: 0.006,
    decay: 1.1,
    ratio: 1,
    index: 0.8,
    indexDecay: 0.07,
    partials: [],
    lp: 800,
    gain: 0.55,
    damp: true,
  },
  twinkle: {
    type: "sine",
    attack: 0.002,
    decay: 1.3,
    ratio: 4.01,
    index: 0.35,
    indexDecay: 0.1,
    partials: [],
    lp: 0,
    gain: 0.12,
    damp: false,
  },
  // Coral Cove: a soft-mallet steel pan, its octave singing on over the fundamental.
  steelPan: {
    type: "sine",
    attack: 0.006,
    decay: 1.7,
    ratio: 1,
    index: 0.45,
    indexDecay: 0.06,
    partials: [
      { ratio: 2, gain: 0.42, decay: 0.55 },
      { ratio: 3.01, gain: 0.12, decay: 0.12 },
      { ratio: 4.02, gain: 0.05, decay: 0.06 },
    ],
    lp: 0,
    gain: 0.24,
    damp: false,
  },
};

export interface ToneOpts {
  type?: OscillatorType;
  f: number;
  f2?: number;
  glide?: number;
  attack?: number;
  /** envelope time constant (s) */
  decay: number;
  peak: number;
  dur?: number;
  detune?: number;
}

export interface NoiseOpts {
  type: BiquadFilterType;
  f: number;
  f2?: number;
  glide?: number;
  q?: number;
  attack?: number;
  decay: number;
  peak: number;
  dur?: number;
}

function makeNoise(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/**
 * Stateless-ish synth voice factory. Every note creates a handful of short
 * lived nodes that are stopped/garbage collected when they end.
 */
export class Synth {
  readonly noise: AudioBuffer;
  constructor(readonly ctx: BaseAudioContext) {
    this.noise = makeNoise(ctx, 2.5);
  }

  play(
    inst: InstId,
    out: AudioNode,
    t: number,
    midi: number,
    dur: number,
    vel: number,
    pan?: number,
    chord?: readonly number[],
  ): void {
    const dest = pan ? this.panned(out, pan) : out;
    const f = mtof(midi);
    switch (inst) {
      case "kalimba":
      case "marimba":
      case "piano":
      case "musicBox":
      case "bell":
      case "glass":
      case "harp":
      case "bass":
      case "twinkle":
        this.fm(PRESETS[inst], dest, t, f, dur, vel);
        return;
      case "flute":
        this.flute(dest, t, f, dur, vel);
        return;
      case "pad":
        this.pad(dest, t, chord ?? [midi], dur, vel);
        return;
      case "drone":
        this.drone(dest, t, chord ?? [midi], dur, vel);
        return;
      case "swell":
        this.swell(dest, t, f, dur, vel);
        return;
      case "shaker":
        this.noiseHit(dest, t, { type: "highpass", f: 6500, q: 0.7, attack: 0.004, decay: 0.025, peak: 0.16 * vel, dur: 0.15 });
        return;
      case "brush":
        this.noiseHit(dest, t, { type: "bandpass", f: 3200, f2: 2200, glide: 0.15, q: 0.8, attack: 0.02, decay: 0.07, peak: 0.13 * vel, dur: 0.35 });
        return;
      case "kick":
        this.tone(dest, t, { f: 110, f2: 46, glide: 0.14, attack: 0.003, decay: 0.11, peak: 0.6 * vel, dur: 0.5 });
        return;
      case "tick":
        this.tone(dest, t, { type: "triangle", f: 2100, f2: 1900, glide: 0.02, attack: 0.001, decay: 0.012, peak: 0.22 * vel, dur: 0.08 });
        this.noiseHit(dest, t, { type: "bandpass", f: 4000, q: 3, attack: 0.001, decay: 0.006, peak: 0.12 * vel, dur: 0.04 });
        return;
      case "tock":
        this.tone(dest, t, { type: "triangle", f: 1350, f2: 1200, glide: 0.03, attack: 0.001, decay: 0.018, peak: 0.24 * vel, dur: 0.1 });
        this.noiseHit(dest, t, { type: "bandpass", f: 2500, q: 3, attack: 0.001, decay: 0.008, peak: 0.1 * vel, dur: 0.05 });
        return;
      case "tom":
        this.tone(dest, t, { f: 170, f2: 95, glide: 0.25, attack: 0.003, decay: 0.16, peak: 0.45 * vel, dur: 0.8 });
        this.noiseHit(dest, t, { type: "lowpass", f: 700, attack: 0.001, decay: 0.03, peak: 0.15 * vel, dur: 0.12 });
        return;
      case "taiko":
        this.tone(dest, t, { f: 98, f2: 52, glide: 0.35, attack: 0.004, decay: 0.26, peak: 0.75 * vel, dur: 1.3 });
        this.tone(dest, t, { type: "triangle", f: 190, f2: 120, glide: 0.1, attack: 0.002, decay: 0.05, peak: 0.18 * vel, dur: 0.3 });
        this.noiseHit(dest, t, { type: "lowpass", f: 900, f2: 300, glide: 0.1, attack: 0.001, decay: 0.05, peak: 0.25 * vel, dur: 0.25 });
        return;
      case "inkDrop":
        this.tone(dest, t, { f: f * 0.5, f2: f, glide: 0.04, attack: 0.002, decay: 0.08, peak: 0.28 * vel, dur: 0.5 });
        this.tone(dest, t + 0.1, { f: f * 0.75, f2: f * 1.5, glide: 0.03, attack: 0.002, decay: 0.05, peak: 0.08 * vel, dur: 0.3 });
        return;
      case "bird":
        this.bird(dest, t, f, vel);
        return;
      case "uke":
        this.uke(dest, t, f, dur, vel);
        return;
      case "steelPan":
        this.fm(PRESETS.steelPan, dest, t, f, dur, vel);
        return;
      case "bongo":
        this.bongo(dest, t, midi > 0 ? f : 330, vel);
        return;
    }
  }

  panned(out: AudioNode, pan: number): AudioNode {
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(out);
    return p;
  }

  /** FM/additive voice used by most pitched instruments. */
  private fm(p: FmPreset, dest: AudioNode, t: number, f: number, dur: number, vel: number): void {
    const c = this.ctx;
    // lower notes ring longer, high notes shorter
    const dScale = Math.max(0.55, Math.min(1.6, Math.pow(440 / f, 0.3)));
    const decay = p.decay * dScale;
    const len = p.damp ? Math.min(decay, Math.max(dur, 0.08) + 0.5) : decay;
    const end = t + len + 0.1;

    const amp = c.createGain();
    const peak = p.gain * vel;
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + p.attack);
    amp.gain.setTargetAtTime(0, t + p.attack, decay / 4.6);
    if (p.damp) amp.gain.setTargetAtTime(0, t + Math.max(dur, p.attack + 0.05), 0.09);

    let head: AudioNode = amp;
    if (p.lp > 0) {
      const lp = c.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = Math.min(16000, p.lp * (0.55 + 0.45 * vel) + f);
      lp.Q.value = 0.4;
      amp.connect(lp);
      head = lp;
    }
    head.connect(dest);

    const car = c.createOscillator();
    car.type = p.type;
    car.frequency.value = f;
    car.connect(amp);
    car.start(t);
    car.stop(end);

    if (p.index > 0) {
      const mod = c.createOscillator();
      mod.frequency.value = Math.min(20000, f * p.ratio);
      const mg = c.createGain();
      mg.gain.setValueAtTime(p.index * f * (0.5 + 0.5 * vel), t);
      mg.gain.setTargetAtTime(p.index * f * 0.04, t, p.indexDecay);
      mod.connect(mg).connect(car.frequency);
      mod.start(t);
      mod.stop(Math.min(end, t + p.indexDecay * 8 + 0.05));
    }

    for (const pt of p.partials) {
      const pf = f * pt.ratio;
      if (pt.gain <= 0 || pf > 15000) continue;
      const o = c.createOscillator();
      o.frequency.value = pf;
      const g = c.createGain();
      g.gain.setValueAtTime(pt.gain, t);
      g.gain.setTargetAtTime(0, t, pt.decay);
      o.connect(g).connect(amp);
      o.start(t);
      o.stop(Math.min(end, t + pt.decay * 7 + 0.02));
    }
  }

  /** Airy sine flute with delayed vibrato and breath noise. */
  flute(dest: AudioNode, t: number, f: number, dur: number, vel: number): void {
    const c = this.ctx;
    const len = Math.max(dur, 0.18);
    const end = t + len + 0.8;
    const amp = c.createGain();
    const peak = 0.2 * vel;
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + 0.07);
    amp.gain.setTargetAtTime(peak * 0.8, t + 0.07, 0.3);
    amp.gain.setTargetAtTime(0, t + len, 0.12);
    amp.connect(dest);

    const o1 = c.createOscillator();
    o1.frequency.value = f;
    const o2 = c.createOscillator();
    o2.type = "triangle";
    o2.frequency.value = Math.min(20000, f * 2);
    const g2 = c.createGain();
    g2.gain.value = 0.06;

    const lfo = c.createOscillator();
    lfo.frequency.value = 5.1;
    const depth = c.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(0, t + 0.18);
    depth.gain.linearRampToValueAtTime(f * 0.007, t + 0.55);
    const depth2 = c.createGain();
    depth2.gain.value = 2;
    lfo.connect(depth);
    depth.connect(o1.frequency);
    depth.connect(depth2).connect(o2.frequency);

    o1.connect(amp);
    o2.connect(g2).connect(amp);

    const n = c.createBufferSource();
    n.buffer = this.noise;
    n.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = Math.min(9000, f * 2);
    bp.Q.value = 1.2;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.35, t);
    ng.gain.setTargetAtTime(0.1, t + 0.05, 0.1);
    n.connect(bp).connect(ng).connect(amp);

    for (const s of [o1, o2, lfo]) {
      s.start(t);
      s.stop(end);
    }
    n.start(t, Math.random() * 2);
    n.stop(end);
  }

  /** Soft warm pad: detuned saws spread left/right through a slow-opening lowpass. */
  pad(dest: AudioNode, t: number, midis: readonly number[], dur: number, vel: number, bright = 1100): void {
    const c = this.ctx;
    const attack = Math.min(1.4, dur * 0.4);
    const end = t + dur + 3;
    const amp = c.createGain();
    const peak = (0.075 * vel) / Math.sqrt(Math.max(1, midis.length));
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + attack);
    amp.gain.setValueAtTime(peak, t + dur);
    amp.gain.setTargetAtTime(0, t + dur, 0.55);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 0.5;
    lp.frequency.setValueAtTime(bright * 0.45, t);
    lp.frequency.linearRampToValueAtTime(bright, t + attack * 1.3);
    lp.frequency.linearRampToValueAtTime(bright * 0.7, t + dur);
    lp.connect(amp).connect(dest);
    const pl = c.createStereoPanner();
    pl.pan.value = -0.45;
    const pr = c.createStereoPanner();
    pr.pan.value = 0.45;
    pl.connect(lp);
    pr.connect(lp);
    for (const m of midis) {
      const f = mtof(m);
      for (const [det, p] of [
        [-9, pl],
        [8, pr],
      ] as const) {
        const o = c.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f;
        o.detune.value = det;
        o.connect(p);
        o.start(t);
        o.stop(end);
      }
    }
  }

  /** Low evolving drone with a breathing filter. */
  drone(dest: AudioNode, t: number, midis: readonly number[], dur: number, vel: number): void {
    const c = this.ctx;
    const end = t + dur + 3;
    const amp = c.createGain();
    const peak = 0.12 * vel;
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + Math.min(2, dur * 0.5));
    amp.gain.setValueAtTime(peak, t + dur);
    amp.gain.setTargetAtTime(0, t + dur, 0.8);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 340;
    lp.Q.value = 2;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.13 + Math.random() * 0.05;
    const lg = c.createGain();
    lg.gain.value = 160;
    lfo.connect(lg).connect(lp.frequency);
    lp.connect(amp).connect(dest);
    lfo.start(t);
    lfo.stop(end);
    const root = midis[0] ?? 36;
    const notes = [root - 12, root - 5, root];
    notes.forEach((m, i) => {
      const o = c.createOscillator();
      o.type = i === 1 ? "triangle" : "sawtooth";
      o.frequency.value = mtof(m);
      o.detune.value = (i - 1) * 6;
      o.connect(lp);
      o.start(t);
      o.stop(end);
    });
  }

  /** "Reversed" sounding swell: exponential crescendo with an abrupt stop. */
  swell(dest: AudioNode, t: number, f: number, dur: number, vel: number): void {
    const c = this.ctx;
    const len = Math.max(0.4, dur);
    const amp = c.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.16 * vel, t + len);
    amp.gain.linearRampToValueAtTime(0, t + len + 0.05);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.exponentialRampToValueAtTime(Math.min(12000, f * 6), t + len);
    lp.connect(amp).connect(dest);
    const ratios = [1, 2.01, 3];
    ratios.forEach((r, i) => {
      const o = c.createOscillator();
      o.type = i === 0 ? "triangle" : "sine";
      o.frequency.value = Math.min(20000, f * r);
      const g = c.createGain();
      g.gain.value = [1, 0.4, 0.15][i] ?? 0.1;
      o.connect(g).connect(lp);
      o.start(t);
      o.stop(t + len + 0.1);
    });
  }

  bird(dest: AudioNode, t: number, f: number, vel: number): void {
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const tt = t + i * (0.07 + Math.random() * 0.04);
      const ff = f * (0.9 + Math.random() * 0.25);
      const c = this.ctx;
      const o = c.createOscillator();
      o.frequency.setValueAtTime(ff * 0.75, tt);
      o.frequency.exponentialRampToValueAtTime(ff * 1.25, tt + 0.035);
      o.frequency.exponentialRampToValueAtTime(ff, tt + 0.06);
      const g = c.createGain();
      g.gain.setValueAtTime(0, tt);
      g.gain.linearRampToValueAtTime(0.05 * vel, tt + 0.008);
      g.gain.setTargetAtTime(0, tt + 0.03, 0.015);
      o.connect(g).connect(dest);
      o.start(tt);
      o.stop(tt + 0.15);
    }
  }

  /**
   * Nylon-string pluck (a ukulele): a sawtooth and a triangle through a lowpass that closes
   * fast after the pick, damped a little after the note ends so strums stay crisp.
   */
  uke(dest: AudioNode, t: number, f: number, dur: number, vel: number): void {
    const c = this.ctx;
    const decay = 1.15 * Math.max(0.6, Math.min(1.5, Math.pow(440 / f, 0.35)));
    const ring = Math.min(decay, Math.max(dur, 0.06) + 0.12);
    const end = t + ring + 0.35;
    const amp = c.createGain();
    const peak = 0.15 * vel;
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + 0.003);
    amp.gain.setTargetAtTime(0, t + 0.003, decay / 4.6);
    amp.gain.setTargetAtTime(0, t + ring, 0.06);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 1.1;
    lp.frequency.setValueAtTime(Math.min(9000, f * (4 + 5 * vel)), t);
    lp.frequency.setTargetAtTime(f * 1.7, t + 0.004, 0.07);
    lp.connect(amp).connect(dest);
    const saw = c.createOscillator();
    saw.type = "sawtooth";
    saw.frequency.value = f;
    saw.detune.value = 4;
    const tri = c.createOscillator();
    tri.type = "triangle";
    tri.frequency.value = f;
    const tg = c.createGain();
    tg.gain.value = 1.4;
    saw.connect(lp);
    tri.connect(tg).connect(lp);
    for (const o of [saw, tri]) {
      o.start(t);
      o.stop(end);
    }
  }

  /** A soft hand drum: a short pitched thump with a little slap. */
  bongo(dest: AudioNode, t: number, f: number, vel: number): void {
    this.tone(dest, t, { f, f2: f * 0.82, glide: 0.07, attack: 0.002, decay: 0.045, peak: 0.26 * vel, dur: 0.3 });
    this.noiseHit(dest, t, { type: "bandpass", f: 1900, q: 1.4, attack: 0.001, decay: 0.007, peak: 0.05 * vel, dur: 0.05 });
  }

  // ---------- generic building blocks (used by sfx / stingers) ----------

  tone(dest: AudioNode, t: number, o: ToneOpts): OscillatorNode {
    const c = this.ctx;
    const osc = c.createOscillator();
    osc.type = o.type ?? "sine";
    osc.frequency.setValueAtTime(Math.max(1, o.f), t);
    if (o.detune) osc.detune.value = o.detune;
    if (o.f2 !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f2), t + (o.glide ?? o.dur ?? o.decay * 3));
    const g = c.createGain();
    const a = o.attack ?? 0.003;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.peak, t + a);
    g.gain.setTargetAtTime(0, t + a, o.decay);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + a + (o.dur ?? o.decay * 7));
    return osc;
  }

  noiseHit(dest: AudioNode, t: number, o: NoiseOpts): AudioBufferSourceNode {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const fl = c.createBiquadFilter();
    fl.type = o.type;
    fl.frequency.setValueAtTime(o.f, t);
    if (o.f2 !== undefined) fl.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + (o.glide ?? o.decay * 3));
    fl.Q.value = o.q ?? 1;
    const g = c.createGain();
    const a = o.attack ?? 0.002;
    // silent until the hit: a gain is 1 before its first event, and a source may start a frame early
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.peak, t + a);
    g.gain.setTargetAtTime(0, t + a, o.decay);
    src.connect(fl).connect(g).connect(dest);
    src.start(t, Math.random() * 2);
    src.stop(t + a + (o.dur ?? o.decay * 7));
    return src;
  }

  /** Convenience: play an FM instrument by name at a raw frequency. */
  note(inst: FmInst, dest: AudioNode, t: number, midi: number, vel: number, dur = 0.5): void {
    this.fm(PRESETS[inst], dest, t, mtof(midi), dur, vel);
  }
}
