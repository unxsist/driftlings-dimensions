import type { InstId } from "./synth";
import { Rng, idxToMidi } from "./util";

export type StemName = "base" | "rhythm" | "melody" | "tension" | "triumph";
export const STEMS: readonly StemName[] = ["base", "rhythm", "melody", "tension", "triumph"];

export const STEPS_PER_BAR = 16;
export const BARS_PER_SECTION = 8;

export interface NoteEv {
  /** 16th-note step (bar-local when pushed, section-absolute once stored) */
  step: number;
  /** offset in fractions of a step (grace notes etc.) */
  off?: number;
  /** duration in steps */
  dur: number;
  inst: InstId;
  midi: number;
  vel: number;
  stem: StemName;
  pan?: number;
  chord?: number[];
}

export interface Chord {
  degree: number;
  /** pitch classes (0..11) */
  pcs: number[];
  /** close voicing around F3..E4 */
  voicing: number[];
  /** bass root in octave 2 */
  bass: number;
}

export type SectionKind = "A" | "A2" | "B" | "A3";
const FORM: readonly SectionKind[] = ["A", "A2", "B", "A3"];

export interface BarCtx {
  style: WorldStyle;
  /** bar within section, 0..7 */
  bar: number;
  sectionIndex: number;
  section: SectionKind;
  chord: Chord;
  next: Chord;
  rng: Rng;
  /** last bar of a 4-bar phrase */
  phraseEnd: boolean;
  push(ev: NoteEv): void;
}

export type BarGen = (b: BarCtx) => void;

export interface WorldStyle {
  /** tonic midi note (octave ~3) */
  root: number;
  bpm: number;
  /** 0..0.5: delay of odd 16ths as a fraction of a step */
  swing: number;
  harmony: readonly number[];
  melody: readonly number[];
  harmonyB?: readonly number[];
  melodyB?: readonly number[];
  progA: readonly (readonly number[])[];
  progB: readonly (readonly number[])[];
  barsPerChord: number;
  sevenths: boolean;
  seed: number;
  motifSeed: number;
  motifDensity: number;
  /** probability-ish of melody activity 0..1 */
  melodyDensity: number;
  melodyInst: InstId;
  melodyCenter: number;
  melodyVel: number;
  grace: boolean;
  birds: boolean;
  pad: "pad" | "drone" | "none";
  padVel: number;
  bassInst: InstId | "none";
  bassPattern: "root" | "walk" | "pulse" | "sparse";
  rhythm: BarGen;
  tension: BarGen;
  triumph: BarGen;
  /** reverb send 0..1 */
  reverb: number;
  /** echo send 0..1 */
  echo: number;
  ambience?: "rain" | "wind" | "cave" | "night" | "waves";
  /** overall loudness trim for this world (default 1) */
  mix?: number;
}

export interface Motif {
  rhythm: number[];
  contour: number[];
}

const SPARSE: number[][] = [[0], [0, 8], [0, 6], [0, 10], [0, 12], [4, 8]];
const MEDIUM: number[][] = [
  [0, 4, 8, 12],
  [0, 6, 8, 12],
  [0, 4, 6, 8],
  [0, 6, 10],
  [0, 3, 6, 8],
  [0, 8, 10, 12],
];
const BUSY: number[][] = [
  [0, 3, 6, 8, 12],
  [0, 4, 6, 8, 12, 14],
  [0, 2, 4, 8, 12],
  [0, 4, 8, 10, 12],
  [2, 4, 6, 8, 12],
  [0, 3, 6, 10, 12],
  [0, 2, 6, 8, 10],
];

export function makeMotif(seed: number, density: number): Motif {
  const rng = new Rng(seed * 2654435761);
  const lib = density < 0.3 ? SPARSE : density < 0.62 ? MEDIUM : BUSY;
  const rhythm = rng.pick(lib).slice();
  const contour = [0];
  let c = 0;
  for (let i = 1; i < rhythm.length; i++) {
    let s = rng.pick([-2, -1, -1, 1, 1, 2, 2, 3, -3]);
    if (Math.abs(c + s) > 4) s = -s;
    c += s;
    contour.push(c);
  }
  return { rhythm, contour };
}

export function makeChord(style: WorldStyle, degree: number, harmony: readonly number[]): Chord {
  const ks = style.sevenths ? [0, 2, 4, 6] : [0, 2, 4];
  const pcs = ks.map((k) => (style.root + idxToMidi(degree + k, harmony, 0)) % 12);
  const lo = 53;
  const voicing = pcs.map((pc) => lo + ((pc - (lo % 12) + 24) % 12)).sort((a, b) => a - b);
  const rootPc = pcs[0] ?? style.root % 12;
  return { degree, pcs, voicing, bass: 36 + rootPc };
}

/** Compose an 8-bar section. Returns events indexed by section step. */
export function composeSection(style: WorldStyle, motif: Motif, sectionIndex: number): NoteEv[][] {
  const kind = FORM[sectionIndex % FORM.length] ?? "A";
  const isB = kind === "B";
  const rng = new Rng(style.seed * 7919 + sectionIndex * 104729 + 17);
  const harmony = isB && style.harmonyB ? style.harmonyB : style.harmony;
  const mscale = isB && style.melodyB ? style.melodyB : style.melody;
  const prog = isB
    ? (style.progB[(style.seed + (sectionIndex >> 2)) % style.progB.length] ?? [0])
    : (style.progA[style.seed % style.progA.length] ?? [0]);

  const total = BARS_PER_SECTION * STEPS_PER_BAR;
  const events: NoteEv[][] = Array.from({ length: total }, () => []);
  const chords: Chord[] = [];
  for (let b = 0; b < BARS_PER_SECTION; b++) {
    const deg = prog[Math.floor(b / style.barsPerChord) % prog.length] ?? 0;
    chords.push(makeChord(style, deg, harmony));
  }

  const pushAt = (bar: number) => (ev: NoteEv) => {
    const s = bar * STEPS_PER_BAR + ev.step;
    if (s < 0 || s >= total) return;
    const arr = events[s];
    if (arr) arr.push({ ...ev, step: s });
  };

  // --- base: pad + bass ---
  for (let b = 0; b < BARS_PER_SECTION; b++) {
    const ch = chords[b] as Chord;
    const push = pushAt(b);
    if (style.pad !== "none" && b % style.barsPerChord === 0) {
      push({
        step: 0,
        dur: STEPS_PER_BAR * style.barsPerChord,
        inst: style.pad,
        midi: ch.voicing[0] ?? 60,
        chord: style.pad === "drone" ? [ch.bass] : ch.voicing,
        vel: style.padVel,
        stem: "base",
      });
    }
    if (style.bassInst !== "none") {
      const bi = style.bassInst;
      const fifth = ch.bass + 7;
      switch (style.bassPattern) {
        case "root":
          push({ step: 0, dur: 7, inst: bi, midi: ch.bass, vel: 0.8, stem: "base" });
          push({ step: 8, dur: 6, inst: bi, midi: rng.chance(0.5) ? fifth : ch.bass, vel: 0.6, stem: "base" });
          break;
        case "walk":
          push({ step: 0, dur: 5, inst: bi, midi: ch.bass, vel: 0.85, stem: "base" });
          push({ step: 6, dur: 2, inst: bi, midi: fifth, vel: 0.55, stem: "base" });
          push({ step: 8, dur: 4, inst: bi, midi: ch.bass + 12, vel: 0.6, stem: "base" });
          push({ step: 12, dur: 3, inst: bi, midi: fifth, vel: 0.55, stem: "base" });
          break;
        case "pulse":
          push({ step: 0, dur: 5, inst: bi, midi: ch.bass, vel: 0.8, stem: "base" });
          push({ step: 10, dur: 4, inst: bi, midi: ch.bass, vel: 0.55, stem: "base" });
          break;
        case "sparse":
          if (b % style.barsPerChord === 0)
            push({ step: 0, dur: STEPS_PER_BAR * style.barsPerChord, inst: bi, midi: ch.bass, vel: 0.7, stem: "base" });
          break;
      }
    }
  }

  // --- melody ---
  // independent streams so ornaments / accompaniment never alter the tune
  const melRng = new Rng(style.motifSeed * 7919 + sectionIndex * 104729 + 99);
  const ornRng = new Rng(style.seed * 31 + sectionIndex * 613 + 5);
  melodyLine(style, motif, kind, chords, melRng, ornRng, mscale, pushAt);

  // --- rhythm / tension / triumph (world specific) ---
  for (let b = 0; b < BARS_PER_SECTION; b++) {
    const ctx: BarCtx = {
      style,
      bar: b,
      sectionIndex,
      section: kind,
      chord: chords[b] as Chord,
      next: chords[(b + 1) % BARS_PER_SECTION] as Chord,
      rng,
      phraseEnd: b % 4 === 3,
      push: pushAt(b),
    };
    style.rhythm(ctx);
    style.tension(ctx);
    style.triumph(ctx);
  }
  return events;
}

type Variant = "orig" | "seq" | "invert" | "answer" | "rhythmVar" | "cadence";

function melodyLine(
  style: WorldStyle,
  motif: Motif,
  kind: SectionKind,
  chords: Chord[],
  rng: Rng,
  orn: Rng,
  mscale: readonly number[],
  pushAt: (bar: number) => (ev: NoteEv) => void,
): void {
  const plan: Variant[] =
    kind === "B"
      ? ["invert", "answer", "seq", "cadence"]
      : kind === "A2"
        ? ["orig", "seq", "invert", "cadence"]
        : kind === "A3"
          ? ["orig", "rhythmVar", "answer", "cadence"]
          : ["orig", "seq", "rhythmVar", "cadence"];
  const n = mscale.length;
  let base = style.root;
  while (base + 12 <= style.melodyCenter) base += 12;
  while (base > style.melodyCenter) base -= 12;
  const toMidi = (i: number) => idxToMidi(i, mscale, base);
  const lo = -2;
  const hi = n + Math.ceil(n * 0.75);
  const shift = kind === "B" ? 2 : 0;

  const nearestChordIdx = (idx: number, ch: Chord, onlyRoot = false): number => {
    const want = onlyRoot ? [ch.pcs[0] ?? 0] : ch.pcs;
    for (const d of [0, -1, 1, -2, 2, -3, 3]) {
      const m = toMidi(idx + d);
      if (want.includes(((m % 12) + 12) % 12)) return idx + d;
    }
    return idx;
  };
  const nearestTonicIdx = (idx: number): number => {
    for (const d of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
      const m = toMidi(idx + d);
      if ((m - style.root) % 12 === 0) return idx + d;
    }
    return idx;
  };

  let prev = rng.int(1, Math.max(1, n - 2)) + shift;
  for (let b = 0; b < BARS_PER_SECTION; b++) {
    const ch = chords[b] as Chord;
    const variant = plan[b % 4] ?? "orig";
    const push = pushAt(b);
    // sparse worlds breathe: skip some bars entirely
    if (style.melodyDensity < 0.3 && b % 4 !== 0 && variant !== "cadence" && rng.chance(0.45)) continue;
    if (style.melodyDensity < 0.5 && b % 2 === 1 && variant !== "cadence" && rng.chance(0.25)) continue;

    let rhythm = motif.rhythm.slice();
    let contour = motif.contour.slice();
    let cadence = false;
    switch (variant) {
      case "invert":
        contour = contour.map((c) => -c);
        break;
      case "answer": {
        const r = contour.slice().reverse();
        const r0 = r[0] ?? 0;
        contour = r.map((c) => c - r0);
        break;
      }
      case "rhythmVar":
        if (rhythm.length > 2 && rng.chance(0.5)) {
          const k = rng.int(1, rhythm.length - 1);
          rhythm.splice(k, 1);
          contour.splice(k, 1);
        } else {
          for (let i = 0; i < rhythm.length; i++) {
            const a = rhythm[i] ?? 0;
            const nx = rhythm[i + 1] ?? 16;
            if (nx - a >= 4) {
              rhythm.splice(i + 1, 0, a + 2);
              const ca = contour[i] ?? 0;
              contour.splice(i + 1, 0, ca + rng.pick([-1, 1]));
              break;
            }
          }
        }
        break;
      case "cadence": {
        const keep = rhythm.filter((s) => s < 8).slice(0, Math.max(1, Math.ceil(rhythm.length / 2)));
        const last = keep[keep.length - 1] ?? 0;
        const endStep = last < 8 ? 8 : 12;
        rhythm = [...keep, endStep];
        contour = [...contour.slice(0, keep.length), (contour[keep.length - 1] ?? 0) + rng.pick([-1, 1])];
        cadence = true;
        break;
      }
      default:
        break;
    }

    const anchor = nearestChordIdx(prev, ch);
    let last = anchor;
    for (let i = 0; i < rhythm.length; i++) {
      const step = rhythm[i] ?? 0;
      let idx = anchor + (contour[i] ?? 0);
      if (step % 8 === 0) idx = nearestChordIdx(idx, ch);
      const isLast = i === rhythm.length - 1;
      if (cadence && isLast) {
        idx = b === BARS_PER_SECTION - 1 && kind !== "B" ? nearestTonicIdx(idx) : nearestChordIdx(idx, ch, true);
      }
      while (idx > hi) idx -= n;
      while (idx < lo) idx += n;
      const nextStep = rhythm[i + 1] ?? 16;
      const dur = cadence && isLast ? 16 - step : Math.min(8, nextStep - step);
      const accent = step === 0 ? 1 : step === 8 ? 0.9 : 0.75;
      const vel = style.melodyVel * accent * (0.88 + rng.next() * 0.2);
      push({ step, dur, inst: style.melodyInst, midi: toMidi(idx), vel, stem: "melody" });
      if (style.grace && i > 0 && orn.chance(0.2)) {
        push({ step, off: -0.45, dur: 0.5, inst: style.melodyInst, midi: toMidi(idx + 1), vel: vel * 0.45, stem: "melody" });
      }
      last = idx;
    }
    prev = last;

    if (style.birds && (b % 4 === 3 || orn.chance(0.12))) {
      push({ step: orn.int(9, 14), dur: 1, inst: "bird", midi: orn.int(98, 104), vel: 0.8, stem: "melody", pan: orn.range(-0.8, 0.8) });
    }
  }
}
