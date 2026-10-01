import type { Synth } from "./synth";
import type { VoiceKind } from "./types";
import { Rng, hashInt } from "./util";

type Vowel = "a" | "e" | "i" | "o" | "u" | "m";
type Cons = "h" | "t" | "k" | "n" | "l" | "g" | "w" | "y" | "s";

/** [F1, F2, F3] in Hz (adult-ish; scaled up per driftling for cuteness) */
const FORMANTS: Record<Vowel, [number, number, number]> = {
  a: [780, 1200, 2700],
  e: [480, 1900, 2600],
  i: [310, 2350, 3100],
  o: [470, 820, 2600],
  u: [340, 700, 2400],
  m: [260, 1500, 2500],
};
const FORMANT_GAIN: Record<Vowel, [number, number, number]> = {
  a: [1, 0.55, 0.2],
  e: [1, 0.45, 0.2],
  i: [1, 0.35, 0.18],
  o: [1, 0.45, 0.12],
  u: [1, 0.3, 0.08],
  m: [0.7, 0.08, 0.04],
};

interface Syllable {
  cons?: Cons;
  v: Vowel;
  /** glide-to vowel */
  v2?: Vowel;
  dur: number;
  /** pitch multipliers: start, (mid), end */
  p0: number;
  pm?: number;
  p1: number;
  gap?: number;
  vib?: boolean;
  vel?: number;
}

const PHRASES: Record<VoiceKind, Syllable[]> = {
  hup: [{ cons: "h", v: "u", v2: "a", dur: 0.1, p0: 1.05, p1: 1.25 }],
  wheee: [{ cons: "w", v: "u", v2: "i", dur: 0.62, p0: 1.0, pm: 1.35, p1: 1.8, vib: true }],
  ohno: [
    { v: "o", dur: 0.13, p0: 1.2, p1: 1.12, gap: 0.03 },
    { cons: "n", v: "o", v2: "u", dur: 0.34, p0: 1.0, p1: 0.68, vib: true },
  ],
  yay: [
    { cons: "y", v: "i", v2: "a", dur: 0.11, p0: 1.0, p1: 1.15, gap: 0.02 },
    { v: "a", v2: "i", dur: 0.3, p0: 1.3, pm: 1.55, p1: 1.5, vib: true },
  ],
  letsgo: [
    { cons: "l", v: "e", dur: 0.09, p0: 1.0, p1: 1.05 },
    { cons: "s", v: "e", dur: 0.0, p0: 1.05, p1: 1.05, gap: 0.03, vel: 0 },
    { cons: "g", v: "o", v2: "u", dur: 0.24, p0: 1.3, pm: 1.45, p1: 1.4 },
  ],
  hmm: [{ v: "m", dur: 0.38, p0: 1.0, pm: 1.12, p1: 0.93 }],
  yawn: [
    { cons: "h", v: "a", v2: "o", dur: 0.55, p0: 1.15, pm: 1.25, p1: 0.72, vel: 0.8 },
    { v: "m", dur: 0.14, p0: 0.75, p1: 0.7, vel: 0.5 },
  ],
};

export interface VoiceProfile {
  f0: number;
  formantScale: number;
  speed: number;
  bright: number;
}

export function voiceProfile(seed: number): VoiceProfile {
  const r = new Rng(hashInt(seed));
  return {
    f0: 330 * Math.pow(2, r.range(-0.35, 0.45)),
    formantScale: r.range(1.12, 1.38),
    speed: r.range(0.85, 1.15),
    bright: r.range(0.8, 1.2),
  };
}

/**
 * Tiny formant synth: a buzzy source through three parallel band-pass
 * "mouth" filters, with per-syllable pitch contours and vowel glides.
 * Returns the phrase duration (s).
 */
export function speak(synth: Synth, out: AudioNode, t0: number, kind: VoiceKind, prof: VoiceProfile): number {
  const c = synth.ctx;
  const sylls = PHRASES[kind];
  const jitter = (): number => 1 + (Math.random() - 0.5) * 0.06;
  const f0 = prof.f0 * jitter();

  const src = c.createOscillator();
  src.type = "sawtooth";
  const body = c.createOscillator();
  body.type = "sine";
  const bodyG = c.createGain();
  bodyG.gain.value = 0.35;

  const pre = c.createBiquadFilter();
  pre.type = "lowpass";
  pre.frequency.value = 3800 * prof.bright;
  src.connect(pre);

  const env = c.createGain();
  env.gain.value = 0;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 5000;
  env.connect(lp).connect(out);
  body.connect(bodyG).connect(env);

  const fs: BiquadFilterNode[] = [];
  const fg: GainNode[] = [];
  for (let k = 0; k < 3; k++) {
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = [5, 9, 11][k] ?? 8;
    const g = c.createGain();
    pre.connect(bp).connect(g).connect(env);
    fs.push(bp);
    fg.push(g);
  }

  const vib = c.createOscillator();
  vib.frequency.value = 7;
  const vibG = c.createGain();
  vibG.gain.value = 0;
  vib.connect(vibG);
  vibG.connect(src.frequency);
  vibG.connect(body.frequency);

  const setVowel = (v: Vowel, t: number, ramp: boolean): void => {
    const F = FORMANTS[v];
    const G = FORMANT_GAIN[v];
    for (let k = 0; k < 3; k++) {
      const f = (F[k] ?? 1000) * prof.formantScale;
      const bp = fs[k] as BiquadFilterNode;
      const g = fg[k] as GainNode;
      if (ramp) {
        bp.frequency.linearRampToValueAtTime(f, t);
        g.gain.linearRampToValueAtTime((G[k] ?? 0.2) * 2.2, t);
      } else {
        bp.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime((G[k] ?? 0.2) * 2.2, t);
      }
    }
  };
  const setPitch = (m: number, t: number, ramp: boolean): void => {
    const f = f0 * m;
    for (const o of [src, body]) {
      if (ramp) o.frequency.exponentialRampToValueAtTime(f, t);
      else o.frequency.setValueAtTime(f, t);
    }
  };

  let t = t0;
  for (const s of sylls) {
    const dur = s.dur * prof.speed;
    const vel = (s.vel ?? 1) * 0.3;
    // consonant onsets
    if (s.cons === "h") {
      synth.noiseHit(out, t, { type: "bandpass", f: 1600 * prof.formantScale, q: 1, attack: 0.01, decay: 0.02, peak: 0.07, dur: 0.07 });
      t += 0.035;
    } else if (s.cons === "t" || s.cons === "k" || s.cons === "g") {
      synth.noiseHit(out, t, { type: "highpass", f: s.cons === "g" ? 1800 : 3000, decay: 0.006, peak: s.cons === "g" ? 0.05 : 0.09, dur: 0.03 });
      t += 0.018;
    } else if (s.cons === "s") {
      synth.noiseHit(out, t, { type: "highpass", f: 5500, attack: 0.01, decay: 0.02, peak: 0.06, dur: 0.07 });
      t += 0.06;
    }
    if (dur <= 0 || vel <= 0) {
      t += s.gap ?? 0;
      continue;
    }
    const startV: Vowel = s.cons === "w" ? "u" : s.cons === "y" ? "i" : s.cons === "n" || s.cons === "l" ? "m" : s.v;
    setVowel(startV, t, false);
    if (startV !== s.v) setVowel(s.v, t + Math.min(0.05, dur * 0.4), true);
    if (s.v2) setVowel(s.v2, t + dur, true);

    setPitch(s.p0 * jitter(), t, false);
    if (s.pm) setPitch(s.pm, t + dur * 0.5, true);
    setPitch(s.p1, t + dur, true);

    const g = env.gain;
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(vel, t + 0.012);
    g.setValueAtTime(vel * 0.9, t + Math.max(0.015, dur - 0.03));
    g.linearRampToValueAtTime(0, t + dur);

    if (s.vib) {
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(f0 * 0.035, t + dur * 0.8);
      vibG.gain.setValueAtTime(0, t + dur);
    }
    t += dur + (s.gap ?? 0.015);
  }
  const end = t + 0.05;
  for (const o of [src, body, vib]) {
    o.start(t0);
    o.stop(end);
  }
  return end - t0;
}
