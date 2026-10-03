import type { Synth } from "./synth";
import type { SfxName } from "./types";
import { mtof, pentStep, snapPentatonic } from "./util";

export interface SfxCore {
  ctx: BaseAudioContext;
  synth: Synth;
  /** tonic of the current world (midi, octave 3) */
  keyRoot(): number;
}

/** Plays into `o` at time `t`. `p` = pitch multiplier. Returns approximate duration (s). */
type Recipe = (o: AudioNode, t: number, p: number, c: SfxCore, raw: number | undefined) => number;

const semisOf = (p: number): number => 12 * Math.log2(p > 0 ? p : 1);
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

export interface Throttle {
  max: number;
  gap: number;
}

export const THROTTLE: Partial<Record<SfxName, Throttle>> & { default: Throttle } = {
  default: { max: 6, gap: 0.02 },
  step: { max: 8, gap: 0.025 },
  uiHover: { max: 2, gap: 0.04 },
  tally: { max: 4, gap: 0.03 },
  explodeFuse: { max: 4, gap: 0.05 },
  dig: { max: 6, gap: 0.03 },
  bash: { max: 6, gap: 0.03 },
  brick: { max: 6, gap: 0.03 },
  land: { max: 6, gap: 0.03 },
  exitSaved: { max: 6, gap: 0.04 },
  collectGem: { max: 4, gap: 0.03 },
  water: { max: 4, gap: 0.05 },
  explode: { max: 4, gap: 0.04 },
  splatPoof: { max: 5, gap: 0.03 },
  nuke: { max: 1, gap: 0.5 },
  worldRotate: { max: 2, gap: 0.2 },
  // Coral Cove: several sandbars turning at once shouldn't pile up
  tideIn: { max: 2, gap: 0.3 },
  tideOut: { max: 2, gap: 0.3 },
  paddle: { max: 6, gap: 0.04 },
  splash: { max: 4, gap: 0.05 },
  raft: { max: 3, gap: 0.05 },
};

function sparkles(c: SfxCore, o: AudioNode, t: number, n: number, spread: number, base: number): void {
  for (let i = 0; i < n; i++) {
    c.synth.play("twinkle", o, t + Math.random() * spread, base + pentStep(Math.floor(Math.random() * 8)), 0.3, rand(0.5, 1), rand(-0.7, 0.7));
  }
}

export const RECIPES: Record<SfxName, Recipe> = {
  select(o, t, p, c) {
    const s = c.synth;
    s.tone(o, t, { type: "triangle", f: 720 * p, f2: 560 * p, glide: 0.04, decay: 0.02, peak: 0.22, dur: 0.1 });
    s.note("kalimba", o, t + 0.035, c.keyRoot() + 31 + semisOf(p), 0.55);
    return 0.5;
  },
  assign(o, t, p, c) {
    const r = c.keyRoot() + 24 + semisOf(p);
    c.synth.note("kalimba", o, t, r, 0.6);
    c.synth.note("kalimba", o, t + 0.07, r + 5, 0.55);
    c.synth.play("twinkle", o, t + 0.13, r + 19, 0.3, 0.8, 0.3);
    return 0.9;
  },
  uiHover(o, t, p, c) {
    c.synth.tone(o, t, { f: 2300 * p, f2: 2500 * p, glide: 0.02, decay: 0.012, peak: 0.05, dur: 0.06 });
    return 0.08;
  },
  uiClick(o, t, p, c) {
    c.synth.tone(o, t, { type: "triangle", f: 1000 * p, f2: 700 * p, glide: 0.03, decay: 0.018, peak: 0.22, dur: 0.1 });
    c.synth.noiseHit(o, t, { type: "highpass", f: 3000, decay: 0.005, peak: 0.05, dur: 0.03 });
    return 0.12;
  },
  uiBack(o, t, p, c) {
    const r = c.keyRoot() + 24 + semisOf(p);
    c.synth.note("kalimba", o, t, r + 7, 0.5);
    c.synth.note("kalimba", o, t + 0.065, r, 0.5);
    return 0.7;
  },
  spawnDoor(o, t, p, c) {
    const s = c.synth;
    s.tone(o, t, { f: 95 * p, f2: 58 * p, glide: 0.15, decay: 0.12, peak: 0.4, dur: 0.6 });
    s.noiseHit(o, t, { type: "lowpass", f: 600, f2: 250, glide: 0.3, attack: 0.03, decay: 0.15, peak: 0.08, dur: 0.8 });
    const r = c.keyRoot() + 24 + semisOf(p);
    [0, 4, 7, 12].forEach((iv, i) => s.note("musicBox", o, t + 0.1 + i * 0.075, r + iv, 0.6 - i * 0.05));
    return 1.6;
  },
  step(o, t, p, c) {
    c.synth.noiseHit(o, t, { type: "bandpass", f: rand(1300, 2600) * p, q: 1.3, attack: 0.002, decay: 0.012, peak: 0.07, dur: 0.07 });
    c.synth.tone(o, t, { f: 190 * p, f2: 120 * p, glide: 0.03, decay: 0.015, peak: 0.05, dur: 0.07 });
    return 0.08;
  },
  land(o, t, p, c) {
    c.synth.tone(o, t, { f: 175 * p, f2: 68 * p, glide: 0.08, decay: 0.06, peak: 0.45, dur: 0.35 });
    c.synth.noiseHit(o, t, { type: "lowpass", f: 900, q: 0.7, decay: 0.035, peak: 0.12, dur: 0.2 });
    return 0.3;
  },
  splatPoof(o, t, p, c) {
    const s = c.synth;
    s.noiseHit(o, t, { type: "bandpass", f: 2600 * p, f2: 450 * p, glide: 0.28, q: 1.4, attack: 0.008, decay: 0.09, peak: 0.35, dur: 0.5 });
    s.tone(o, t + 0.01, { f: 950 * p, f2: 260 * p, glide: 0.2, decay: 0.07, peak: 0.13, dur: 0.35 });
    sparkles(c, o, t + 0.12, 3, 0.2, c.keyRoot() + 36);
    return 1.0;
  },
  dig(o, t, p, c) {
    for (let i = 0; i < 3; i++) {
      const tt = t + i * 0.055 + rand(0, 0.01);
      c.synth.noiseHit(o, tt, { type: "lowpass", f: rand(800, 1500) * p, q: 1.2, decay: 0.02, peak: 0.2 - i * 0.03, dur: 0.1 });
      c.synth.tone(o, tt, { f: 130 * p, f2: 90 * p, glide: 0.03, decay: 0.02, peak: 0.12, dur: 0.08 });
    }
    return 0.3;
  },
  bash(o, t, p, c) {
    const s = c.synth;
    s.tone(o, t, { f: 145 * p, f2: 68 * p, glide: 0.1, decay: 0.07, peak: 0.5, dur: 0.4 });
    s.noiseHit(o, t, { type: "bandpass", f: 1400 * p, q: 0.9, decay: 0.05, peak: 0.28, dur: 0.3 });
    for (let i = 0; i < 3; i++) s.noiseHit(o, t + 0.06 + i * 0.045, { type: "highpass", f: 2500, decay: 0.01, peak: 0.06, dur: 0.05 });
    return 0.5;
  },
  brick(o, t, p, c) {
    const m = c.keyRoot() + 36 + snapPentatonic(semisOf(p));
    c.synth.tone(o, t, { type: "triangle", f: mtof(m), f2: mtof(m) * 0.94, glide: 0.04, decay: 0.03, peak: 0.28, dur: 0.18 });
    c.synth.noiseHit(o, t, { type: "bandpass", f: 2200, q: 2, decay: 0.008, peak: 0.08, dur: 0.05 });
    return 0.2;
  },
  explodeFuse(o, t, p, c) {
    c.synth.tone(o, t, { type: "triangle", f: 2600 * p, decay: 0.006, peak: 0.16, dur: 0.04 });
    return 0.05;
  },
  explode(o, t, p, c) {
    const s = c.synth;
    s.noiseHit(o, t, { type: "lowpass", f: 3500 * p, f2: 160, glide: 0.6, q: 0.7, attack: 0.005, decay: 0.25, peak: 0.55, dur: 1.6 });
    s.tone(o, t, { f: 115 * p, f2: 38, glide: 0.4, decay: 0.2, peak: 0.65, dur: 1.2 });
    s.tone(o, t, { f: 620 * p, f2: 200, glide: 0.06, decay: 0.025, peak: 0.2, dur: 0.15 });
    sparkles(c, o, t + 0.12, 6, 0.45, c.keyRoot() + 36);
    return 2.0;
  },
  exitSaved(o, t, p, c, raw) {
    // integer >= 3 = combo count; otherwise multiplier snapped to the scale
    const semis = raw !== undefined && raw >= 3 && Number.isInteger(raw) ? pentStep(Math.min(14, raw - 1)) : snapPentatonic(semisOf(p));
    const m = c.keyRoot() + 24 + semis;
    c.synth.note("bell", o, t, m, 0.6);
    c.synth.note("kalimba", o, t, m, 0.4);
    c.synth.note("bell", o, t + 0.085, m + 7, 0.45);
    c.synth.play("twinkle", o, t + 0.14, m + 12, 0.3, 0.9, 0.2);
    return 1.5;
  },
  collectGem(o, t, p, c) {
    const r = c.keyRoot() + 36 + snapPentatonic(semisOf(p));
    for (let i = 0; i < 4; i++) c.synth.play(i % 2 ? "twinkle" : "musicBox", o, t + i * 0.045, r + pentStep(i * 2), 0.3, 0.8, -0.3 + i * 0.2);
    c.synth.noiseHit(o, t, { type: "highpass", f: 7000, attack: 0.02, decay: 0.12, peak: 0.04, dur: 0.6 });
    return 1.2;
  },
  collectGolden(o, t, p, c) {
    const r = c.keyRoot() + 24 + semisOf(p);
    for (let i = 0; i < 6; i++) c.synth.play(i % 2 ? "bell" : "musicBox", o, t + i * 0.06, r + 12 + pentStep(i), 0.3, 0.7, -0.5 + i * 0.2);
    for (const iv of [0, 4, 7, 12]) c.synth.note("bell", o, t + 0.4, r + iv, 0.45);
    c.synth.note("kalimba", o, t + 0.4, r - 12, 0.6);
    c.synth.noiseHit(o, t + 0.35, { type: "highpass", f: 6500, attack: 0.05, decay: 0.4, peak: 0.05, dur: 1.8 });
    sparkles(c, o, t + 0.45, 6, 0.9, r + 24);
    return 3.0;
  },
  shift(o, t, p, c) {
    const s = c.synth;
    const r = c.keyRoot() + 36 + semisOf(p);
    for (let i = 0; i < 5; i++) {
      const f = mtof(r + pentStep(i * 2));
      s.tone(o, t + i * 0.05, { f, f2: f * 1.035, glide: 0.5, attack: 0.05, decay: 0.22, peak: 0.055, dur: 1.2 });
    }
    for (let i = 0; i < 6; i++) {
      const f = rand(500, 1200) * p;
      s.tone(o, t + rand(0, 0.55), { f, f2: f * 2.2, glide: 0.05, decay: 0.03, peak: 0.07, dur: 0.15 });
    }
    s.noiseHit(o, t, { type: "bandpass", f: 1200, f2: 3200, glide: 0.6, q: 4, attack: 0.12, decay: 0.2, peak: 0.1, dur: 1.2 });
    return 1.3;
  },
  gravityFlip(o, t, p, c) {
    const s = c.synth;
    const up = p >= 1;
    s.noiseHit(o, t, { type: "bandpass", f: up ? 300 : 3000, f2: up ? 3000 : 300, glide: 0.4, q: 2, attack: 0.15, decay: 0.12, peak: 0.85, dur: 0.8 });
    s.tone(o, t, { type: "triangle", f: up ? 200 : 800, f2: up ? 800 : 200, glide: 0.4, attack: 0.06, decay: 0.14, peak: 0.16, dur: 0.8 });
    return 0.9;
  },
  perspectiveAlign(o, t, p, c) {
    const s = c.synth;
    const r = c.keyRoot() + 24 + semisOf(p);
    s.play("swell", o, t, r + 12, 0.35, 0.7);
    const t0 = t + 0.35;
    [0, 4, 7, 11, 14].forEach((iv, i) => s.note("bell", o, t0 + i * 0.07, r + iv, 0.55));
    for (let i = 0; i < 7; i++) {
      s.play("glass", o, t0 + 0.1 + Math.random() * 0.7, r + 24 + [0, 4, 7, 11][i % 4]!, 0.3, rand(0.4, 0.8), rand(-0.8, 0.8));
    }
    s.noiseHit(o, t0, { type: "highpass", f: 8000, attack: 0.1, decay: 0.4, peak: 0.035, dur: 1.8 });
    return 2.6;
  },
  teleport(o, t, p, c) {
    const s = c.synth;
    s.tone(o, t, { f: 300 * p, f2: 2400 * p, glide: 0.25, attack: 0.01, decay: 0.1, peak: 0.24, dur: 0.4 });
    s.tone(o, t, { type: "triangle", f: 603 * p, f2: 4700 * p, glide: 0.25, attack: 0.01, decay: 0.08, peak: 0.04, dur: 0.35 });
    s.tone(o, t + 0.28, { f: 1800 * p, decay: 0.035, peak: 0.13, dur: 0.2 });
    s.noiseHit(o, t, { type: "highpass", f: 5000, attack: 0.05, decay: 0.08, peak: 0.05, dur: 0.4 });
    return 0.8;
  },
  blockerPlant(o, t, p, c) {
    c.synth.tone(o, t, { type: "triangle", f: 330 * p, f2: 240 * p, glide: 0.05, decay: 0.05, peak: 0.32, dur: 0.3 });
    c.synth.tone(o, t, { f: 90 * p, decay: 0.06, peak: 0.3, dur: 0.3 });
    c.synth.note("kalimba", o, t + 0.04, c.keyRoot() + 19, 0.35);
    return 0.5;
  },
  signpost(o, t, p, c) {
    c.synth.tone(o, t, { type: "triangle", f: 820 * p, f2: 700 * p, glide: 0.02, decay: 0.02, peak: 0.25, dur: 0.1 });
    c.synth.tone(o, t + 0.11, { type: "triangle", f: 780 * p, f2: 660 * p, glide: 0.02, decay: 0.02, peak: 0.2, dur: 0.1 });
    c.synth.note("musicBox", o, t + 0.22, c.keyRoot() + 31 + semisOf(p), 0.5);
    return 0.9;
  },
  rewind(o, t, p, c) {
    const ctx = c.ctx;
    const len = 0.75;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(280 * p, t);
    osc.frequency.exponentialRampToValueAtTime(1500 * p, t + len);
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(9, t);
    lfo.frequency.linearRampToValueAtTime(16, t + len);
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(120, t);
    lg.gain.linearRampToValueAtTime(420, t + len);
    lfo.connect(lg).connect(osc.frequency);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1400;
    bp.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.04);
    g.gain.setValueAtTime(0.14, t + len - 0.08);
    g.gain.linearRampToValueAtTime(0, t + len);
    osc.connect(bp).connect(g).connect(o);
    for (const n of [osc, lfo]) {
      n.start(t);
      n.stop(t + len + 0.05);
    }
    c.synth.noiseHit(o, t, { type: "highpass", f: 4500, attack: 0.05, decay: 0.3, peak: 0.03, dur: len });
    for (let i = 0; i < 4; i++) c.synth.tone(o, t + i * 0.17, { f: 420 * p, f2: 1700 * p, glide: 0.1, decay: 0.03, peak: 0.04, dur: 0.15 });
    return 1.0;
  },
  nuke(o, t, p, c) {
    const ctx = c.ctx;
    const len = 1.7;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    let f = 480 * p;
    for (let tt = 0, k = 0; tt < len; tt += 0.17, k++) {
      osc.frequency.setValueAtTime(k % 2 ? f * 1.33 : f, t + tt);
      f *= 1.06;
    }
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.13, t + 0.05);
    g.gain.setValueAtTime(0.13, t + len - 0.1);
    g.gain.linearRampToValueAtTime(0, t + len);
    osc.connect(lp).connect(g).connect(o);
    osc.start(t);
    osc.stop(t + len + 0.05);
    // slide whistle
    const w = ctx.createOscillator();
    w.frequency.setValueAtTime(420 * p, t);
    w.frequency.exponentialRampToValueAtTime(2100 * p, t + len);
    const vib = ctx.createOscillator();
    vib.frequency.value = 6;
    const vg = ctx.createGain();
    vg.gain.value = 18;
    vib.connect(vg).connect(w.frequency);
    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0, t);
    wg.gain.linearRampToValueAtTime(0.07, t + 0.2);
    wg.gain.setValueAtTime(0.07, t + len - 0.1);
    wg.gain.linearRampToValueAtTime(0, t + len);
    w.connect(wg).connect(o);
    for (const n of [w, vib]) {
      n.start(t);
      n.stop(t + len + 0.05);
    }
    return 1.8;
  },
  water(o, t, p, c) {
    c.synth.noiseHit(o, t, { type: "bandpass", f: 1600 * p, f2: 600 * p, glide: 0.3, q: 0.8, attack: 0.01, decay: 0.12, peak: 0.4, dur: 0.6 });
    for (let i = 0; i < 6; i++) {
      const f = rand(400, 950) * p;
      c.synth.tone(o, t + 0.05 + Math.random() * 0.4, { f, f2: f * 2, glide: 0.04, decay: 0.025, peak: 0.14, dur: 0.12 });
    }
    return 0.8;
  },
  pause(o, t, p, c) {
    const r = c.keyRoot() + 24 + semisOf(p);
    c.synth.note("kalimba", o, t, r + 7, 0.5);
    c.synth.note("kalimba", o, t + 0.09, r, 0.45);
    c.synth.noiseHit(o, t, { type: "lowpass", f: 2000, f2: 300, glide: 0.25, attack: 0.02, decay: 0.1, peak: 0.04, dur: 0.4 });
    return 0.8;
  },
  unpause(o, t, p, c) {
    const r = c.keyRoot() + 24 + semisOf(p);
    c.synth.note("kalimba", o, t, r, 0.45);
    c.synth.note("kalimba", o, t + 0.09, r + 7, 0.5);
    c.synth.noiseHit(o, t, { type: "lowpass", f: 300, f2: 2500, glide: 0.2, attack: 0.02, decay: 0.08, peak: 0.04, dur: 0.4 });
    return 0.8;
  },
  photo(o, t, p, c) {
    c.synth.noiseHit(o, t, { type: "highpass", f: 3000 * p, decay: 0.006, peak: 0.35, dur: 0.04 });
    c.synth.noiseHit(o, t + 0.07, { type: "bandpass", f: 1500 * p, q: 1.5, decay: 0.01, peak: 0.22, dur: 0.06 });
    c.synth.tone(o, t + 0.1, { type: "triangle", f: 180 * p, f2: 260 * p, glide: 0.2, attack: 0.02, decay: 0.06, peak: 0.035, dur: 0.3 });
    return 0.4;
  },
  stamp(o, t, p, c) {
    c.synth.tone(o, t, { f: 135 * p, f2: 55 * p, glide: 0.08, decay: 0.05, peak: 0.6, dur: 0.3 });
    c.synth.noiseHit(o, t, { type: "bandpass", f: 900 * p, q: 0.7, decay: 0.03, peak: 0.35, dur: 0.15 });
    c.synth.noiseHit(o, t + 0.015, { type: "highpass", f: 3500, decay: 0.01, peak: 0.08, dur: 0.05 });
    return 0.4;
  },
  tally(o, t, p, c) {
    const m = c.keyRoot() + 48 + snapPentatonic(semisOf(p));
    c.synth.tone(o, t, { f: mtof(m), decay: 0.02, peak: 0.1, dur: 0.08 });
    c.synth.tone(o, t, { type: "triangle", f: mtof(m) * 2, decay: 0.008, peak: 0.03, dur: 0.04 });
    return 0.06;
  },
  worldRotate(o, t, p, c) {
    const ctx = c.ctx;
    const s = c.synth;
    const len = 2.2;
    s.noiseHit(o, t, { type: "lowpass", f: 150 * p, q: 0.8, attack: 0.5, decay: 0.5, peak: 0.9, dur: len + 0.5 });
    s.tone(o, t, { f: 46 * p, f2: 36 * p, glide: len, attack: 0.4, decay: 0.6, peak: 0.3, dur: len + 0.5 });
    // wooden creaks: a slow buzzy sawtooth through a resonant bandpass
    for (const [start, cf] of [
      [0.15, 700],
      [0.9, 1050],
    ] as const) {
      const tt = t + start;
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(rand(18, 26), tt);
      osc.frequency.linearRampToValueAtTime(rand(28, 40), tt + 0.35);
      osc.frequency.linearRampToValueAtTime(rand(14, 22), tt + 0.8);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(cf * p, tt);
      bp.frequency.linearRampToValueAtTime(cf * p * 1.15, tt + 0.8);
      bp.Q.value = 7;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, tt);
      g.gain.linearRampToValueAtTime(0.22, tt + 0.15);
      g.gain.setValueAtTime(0.22, tt + 0.6);
      g.gain.linearRampToValueAtTime(0, tt + 0.85);
      osc.connect(bp).connect(g).connect(o);
      osc.start(tt);
      osc.stop(tt + 0.9);
    }
    return 2.6;
  },

  // ---- Coral Cove: the tide and the rafts
  /** The tide rising over a sandbar: a soft rushing swell, foam fizzing up as it spreads. */
  tideIn(o, t, p, c) {
    const s = c.synth;
    s.noiseHit(o, t, { type: "lowpass", f: 300 * p, f2: 1700 * p, glide: 0.9, q: 0.6, attack: 0.85, decay: 0.28, peak: 0.21, dur: 1.4 });
    s.noiseHit(o, t + 0.25, { type: "bandpass", f: 700 * p, f2: 2400 * p, glide: 0.75, q: 0.7, attack: 0.65, decay: 0.22, peak: 0.08, dur: 1.1 });
    s.tone(o, t, { f: 62 * p, f2: 88 * p, glide: 0.9, attack: 0.7, decay: 0.25, peak: 0.08, dur: 1.2 });
    s.noiseHit(o, t + 0.6, { type: "highpass", f: 5200, attack: 0.25, decay: 0.3, peak: 0.025, dur: 1.0 });
    for (let i = 0; i < 12; i++) {
      const f = rand(600, 1500) * p;
      s.tone(o, t + 0.5 + Math.pow(Math.random(), 0.7) * 0.95, { f, f2: f * rand(1.6, 2.2), glide: 0.03, decay: 0.018, peak: rand(0.02, 0.045), dur: 0.09 });
    }
    return 1.7;
  },
  /** The tide draining off: a hiss sinking and thinning out, and little trickles running away. */
  tideOut(o, t, p, c) {
    const s = c.synth;
    s.noiseHit(o, t, { type: "bandpass", f: 2300 * p, f2: 600 * p, glide: 1.2, q: 0.8, attack: 0.12, decay: 0.42, peak: 0.2, dur: 1.5 });
    s.noiseHit(o, t, { type: "lowpass", f: 1400 * p, f2: 260 * p, glide: 1.0, q: 0.6, attack: 0.08, decay: 0.3, peak: 0.15, dur: 1.2 });
    s.noiseHit(o, t + 0.05, { type: "highpass", f: 4800, attack: 0.05, decay: 0.35, peak: 0.025, dur: 1.2 });
    let tt = t + 0.25;
    for (let i = 0; i < 9 && tt < t + 1.5; i++) {
      const f = rand(1100, 2000) * p;
      s.tone(o, tt, { f, f2: f * 0.62, glide: 0.035, decay: 0.016, peak: rand(0.025, 0.05), dur: 0.08 });
      if (Math.random() < 0.35) s.tone(o, tt + 0.03, { f: f * 1.2, f2: f * 0.75, glide: 0.03, decay: 0.012, peak: 0.022, dur: 0.06 });
      tt += rand(0.07, 0.2) * (1 + i * 0.12);
    }
    return 1.7;
  },
  /** One paddle stroke: the blade's wooden tap and plop going in, a swish, a drip off the blade. */
  paddle(o, t, p, c) {
    const s = c.synth;
    const q = p * rand(0.94, 1.06);
    s.tone(o, t, { type: "triangle", f: 210 * q, f2: 160 * q, glide: 0.04, decay: 0.022, peak: 0.08, dur: 0.12 });
    s.tone(o, t + 0.008, { f: 330 * q, f2: 760 * q, glide: 0.05, decay: 0.03, peak: 0.12, dur: 0.16 });
    s.noiseHit(o, t + 0.03, { type: "bandpass", f: 1500 * q, f2: 600 * q, glide: 0.22, q: 0.9, attack: 0.05, decay: 0.07, peak: 0.1, dur: 0.3 });
    for (let i = 0; i < 2; i++) {
      if (Math.random() < 0.4) continue;
      const f = rand(900, 1600) * q;
      s.tone(o, t + rand(0.2, 0.32), { f, f2: f * 1.7, glide: 0.025, decay: 0.014, peak: 0.03, dur: 0.07 });
    }
    return 0.4;
  },
  /** A Driftling washed off a sandbar: a playful splash, a bloop as they bob up, droplets, two bubbles in key. */
  splash(o, t, p, c) {
    const s = c.synth;
    s.noiseHit(o, t, { type: "bandpass", f: 2400 * p, f2: 750 * p, glide: 0.25, q: 0.9, attack: 0.006, decay: 0.085, peak: 0.3, dur: 0.5 });
    s.noiseHit(o, t, { type: "highpass", f: 4200, attack: 0.004, decay: 0.05, peak: 0.06, dur: 0.3 });
    s.tone(o, t, { f: 160 * p, f2: 90 * p, glide: 0.08, decay: 0.04, peak: 0.14, dur: 0.2 });
    s.tone(o, t + 0.16, { f: 240 * p, f2: 640 * p, glide: 0.1, attack: 0.006, decay: 0.06, peak: 0.17, dur: 0.3 });
    for (let i = 0; i < 7; i++) {
      const f = rand(800, 1900) * p;
      s.tone(o, t + 0.08 + Math.random() * 0.5, { f, f2: f * 1.8, glide: 0.03, decay: 0.016, peak: rand(0.03, 0.06), dur: 0.08 });
    }
    const r = c.keyRoot() + 36 + snapPentatonic(semisOf(p));
    for (const [dt, step] of [
      [0.42, 0],
      [0.53, 2],
    ] as const) {
      const f = mtof(r + pentStep(step));
      s.tone(o, t + dt, { f: f * 0.8, f2: f, glide: 0.04, attack: 0.004, decay: 0.045, peak: 0.07, dur: 0.25 });
    }
    return 1.0;
  },
  /** Picking up a raft: a hollow wooden tok-tok and the rope lashing creaking as it lifts. */
  raft(o, t, p, c) {
    const ctx = c.ctx;
    const s = c.synth;
    for (const [dt, v] of [
      [0, 1],
      [0.075, 0.6],
    ] as const) {
      s.tone(o, t + dt, { type: "triangle", f: 520 * p, f2: 470 * p, glide: 0.02, decay: 0.02, peak: 0.2 * v, dur: 0.1 });
      s.tone(o, t + dt, { f: 240 * p, f2: 205 * p, glide: 0.05, decay: 0.045, peak: 0.24 * v, dur: 0.2 });
      s.noiseHit(o, t + dt, { type: "bandpass", f: 1700 * p, q: 2, decay: 0.006, peak: 0.07 * v, dur: 0.04 });
    }
    // the creak: a slow buzzy sawtooth through a resonant band, as in worldRotate
    const tt = t + 0.1;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(rand(30, 38), tt);
    osc.frequency.linearRampToValueAtTime(rand(44, 56), tt + 0.12);
    osc.frequency.linearRampToValueAtTime(rand(26, 34), tt + 0.22);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(900 * p, tt);
    bp.frequency.linearRampToValueAtTime(1150 * p, tt + 0.22);
    bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, tt);
    g.gain.linearRampToValueAtTime(0.13, tt + 0.05);
    g.gain.setValueAtTime(0.13, tt + 0.15);
    g.gain.linearRampToValueAtTime(0, tt + 0.23);
    osc.connect(bp).connect(g).connect(o);
    osc.start(tt);
    osc.stop(tt + 0.25);
    return 0.4;
  },
};
