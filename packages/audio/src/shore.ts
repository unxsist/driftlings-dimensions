import { clamp } from "./util";

/** The wash's gain at the bottom of the swell and at a wave's crest. */
const WASH_FLOOR = 0.03;
const WASH_CREST = 0.078;
/** The wash's lowpass at the bottom of the swell, and how far it opens at a crest. */
const WASH_LOW = 380;
const WASH_OPEN = 1250;
/** The foam's hiss at its loudest, just after the crest. */
const FOAM_PEAK = 0.009;
/** Points in each wave's automation curves. */
const CURVE_POINTS = 64;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** One wave's swell over its length (0..1 → 0..1): an easy rise, the crest, a long draw back. */
function surfShape(x: number): number {
  const crest = 0.36;
  if (x < crest) {
    const r = x / crest;
    return r * r * (3 - 2 * r);
  }
  return Math.pow(1 - (x - crest) / (1 - crest), 2.2);
}

/** The foam over a wave: nothing on the way in, then a hiss that lingers as the water recedes. */
function foamShape(x: number): number {
  if (x < 0.28) return 0;
  if (x < 0.46) {
    const r = (x - 0.28) / 0.18;
    return r * r * (3 - 2 * r);
  }
  return Math.pow(1 - (x - 0.46) / 0.54, 1.4);
}

/**
 * Coral Cove's ambient bed: soft surf washing in and out on a slow, uneven swell (each wave
 * 6–9 s, some bigger than others), its foam hissing as it draws back over the sand, and very
 * now and then a gull far off over the water. `tick()` schedules waves and gulls a little ahead.
 */
export class ShoreBed {
  private readonly wash: GainNode;
  private readonly washLP: BiquadFilterNode;
  private readonly washPan: StereoPannerNode;
  private readonly foam: GainNode;
  private readonly foamBP: BiquadFilterNode;
  private readonly foamPan: StereoPannerNode;
  private readonly sources: AudioBufferSourceNode[] = [];
  private nextWave: number;
  private nextGull: number;
  /** Where the last wave ended up, left to right. */
  private side = 0;
  private stopped = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    noise: AudioBuffer,
    private readonly out: AudioNode,
    t: number,
  ) {
    const c = ctx;
    const loop = (offset: number): AudioBufferSourceNode => {
      const src = c.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      src.start(t, offset);
      this.sources.push(src);
      return src;
    };
    // the wash: low, rounded surf whose filter opens as each wave breaks
    this.washLP = c.createBiquadFilter();
    this.washLP.type = "lowpass";
    this.washLP.Q.value = 0.5;
    this.washLP.frequency.value = WASH_LOW;
    this.wash = c.createGain();
    this.wash.gain.value = WASH_FLOOR;
    this.washPan = c.createStereoPanner();
    loop(Math.random() * 1.2).connect(this.washLP).connect(this.wash).connect(this.washPan).connect(out);
    // the foam: a second stretch of the noise, high and fizzy, on the other side
    this.foamBP = c.createBiquadFilter();
    this.foamBP.type = "bandpass";
    this.foamBP.Q.value = 0.5;
    this.foamBP.frequency.value = 4400;
    this.foam = c.createGain();
    this.foam.gain.value = 0;
    this.foamPan = c.createStereoPanner();
    loop(1.25 + Math.random()).connect(this.foamBP).connect(this.foam).connect(this.foamPan).connect(out);
    this.nextWave = t;
    this.nextGull = t + rand(8, 20);
  }

  tick(until: number): void {
    if (this.stopped) return;
    const now = this.ctx.currentTime;
    // fell behind (a hidden tab): pick the swell up from here
    if (this.nextWave < now) this.nextWave = now + 0.05;
    while (this.nextWave < until + 0.5) this.wave(this.nextWave);
    if (this.nextGull < now) this.nextGull = now + rand(10, 30);
    if (this.nextGull < until) {
      this.gull(this.nextGull);
      this.nextGull += rand(25, 60);
    }
  }

  /** Let the bed run out at `at` (the world is fading away). */
  stop(at: number): void {
    this.stopped = true;
    for (const s of this.sources) {
      try {
        s.stop(at);
      } catch {
        /* already stopped */
      }
    }
  }

  private wave(t0: number): void {
    const len = rand(6, 9);
    const big = rand(0.65, 1);
    const gain = new Float32Array(CURVE_POINTS);
    const cut = new Float32Array(CURVE_POINTS);
    const foam = new Float32Array(CURVE_POINTS);
    const fizz = new Float32Array(CURVE_POINTS);
    for (let i = 0; i < CURVE_POINTS; i++) {
      const x = i / (CURVE_POINTS - 1);
      const s = surfShape(x) * big;
      gain[i] = WASH_FLOOR + (WASH_CREST - WASH_FLOOR) * s;
      cut[i] = WASH_LOW + WASH_OPEN * s;
      foam[i] = FOAM_PEAK * foamShape(x) * big;
      // the hiss sinks as the water draws back
      fizz[i] = 4400 - 2000 * x;
    }
    // curves may not overlap: leave a hair between one wave and the next
    const d = len - 0.02;
    this.wash.gain.setValueCurveAtTime(gain, t0, d);
    this.washLP.frequency.setValueCurveAtTime(cut, t0, d);
    this.foam.gain.setValueCurveAtTime(foam, t0, d);
    this.foamBP.frequency.setValueCurveAtTime(fizz, t0, d);
    // each wave comes in a little to one side or the other
    const side = clamp(this.side + rand(-0.25, 0.25), -0.4, 0.4);
    this.washPan.pan.setValueAtTime(this.side, t0);
    this.washPan.pan.linearRampToValueAtTime(side, t0 + d);
    this.foamPan.pan.setValueAtTime(-this.side * 0.7, t0);
    this.foamPan.pan.linearRampToValueAtTime(-side * 0.7, t0 + d);
    this.side = side;
    this.nextWave = t0 + len;
  }

  /** A gull far off over the water: two to four falling cries, soft and high. */
  private gull(t: number): void {
    const c = this.ctx;
    const pan = c.createStereoPanner();
    pan.pan.value = (Math.random() < 0.5 ? -1 : 1) * rand(0.4, 0.85);
    const far = c.createBiquadFilter();
    far.type = "lowpass";
    far.frequency.value = 2600;
    far.connect(pan).connect(this.out);
    const cries = 2 + Math.floor(Math.random() * 3);
    let f = rand(820, 1020);
    let tt = t;
    for (let i = 0; i < cries; i++) {
      const last = i === cries - 1;
      const len = last ? 0.42 : rand(0.2, 0.28);
      const o = c.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(f * 0.82, tt);
      o.frequency.linearRampToValueAtTime(f * 1.08, tt + len * 0.3);
      o.frequency.linearRampToValueAtTime(f * (last ? 0.62 : 0.78), tt + len);
      const nasal = c.createBiquadFilter();
      nasal.type = "bandpass";
      nasal.frequency.value = f * 2.2;
      nasal.Q.value = 2.5;
      const g = c.createGain();
      const peak = last ? 0.0095 : 0.012;
      g.gain.setValueAtTime(0, tt);
      g.gain.linearRampToValueAtTime(peak, tt + 0.03);
      g.gain.setValueAtTime(peak, tt + len * 0.6);
      g.gain.linearRampToValueAtTime(0, tt + len);
      o.connect(nasal).connect(g).connect(far);
      o.start(tt);
      o.stop(tt + len + 0.02);
      tt += len + rand(0.1, 0.18);
      f *= 0.95;
    }
  }
}
