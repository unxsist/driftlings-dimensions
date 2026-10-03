import type { BarCtx, BarGen, Chord, WorldStyle } from "./composer";
import type { InstId } from "./synth";
import type { WorldName } from "./types";
import { DORIAN, KUMOI, LYDIAN, MAJOR, MINOR, PENT_MAJOR } from "./util";

// ---------------------------------------------------------------- helpers

const arpTones = (c: Chord, lift: number): number[] => {
  const v = c.voicing.map((m) => m + lift);
  return [...v, (v[0] ?? 60) + 12];
};

function twinkles(b: BarCtx, min: number, max: number, lo = 84): void {
  const n = b.rng.int(min, max);
  for (let i = 0; i < n; i++) {
    const pc = b.rng.pick(b.chord.pcs);
    const m = lo + ((pc - (lo % 12) + 12) % 12) + (b.rng.chance(0.35) ? 12 : 0);
    b.push({ step: b.rng.int(0, 15), dur: 2, inst: "twinkle", midi: m, vel: b.rng.range(0.45, 0.95), stem: "rhythm", pan: b.rng.range(-0.85, 0.85) });
  }
}

interface TensionOpts {
  pulse: InstId;
  trem: InstId;
  heart: InstId | null;
  tremOct: number;
}

/** Shared "uh-oh" layer: pulsing low ostinato, nervous tremolo, soft heartbeat. */
function tensionGen(o: TensionOpts): BarGen {
  return (b) => {
    const { chord, push, rng } = b;
    for (let s = 0; s < 16; s += 2) {
      const m = s % 8 === 6 ? chord.bass + 19 : chord.bass + 12;
      push({ step: s, dur: 1.5, inst: o.pulse, midi: m, vel: 0.3 + (s / 16) * 0.35, stem: "tension", pan: -0.25 });
    }
    const top = (chord.voicing[chord.voicing.length - 1] ?? 64) + 12 * o.tremOct;
    for (let s = 0; s < 16; s++) {
      if (s % 2 === 1 && !rng.chance(0.6)) continue;
      push({ step: s, dur: 1, inst: o.trem, midi: s % 4 < 2 ? top : top + 2, vel: 0.22 + (s % 4 === 0 ? 0.08 : 0), stem: "tension", pan: 0.35 });
    }
    if (o.heart) {
      push({ step: 0, dur: 2, inst: o.heart, midi: 40, vel: 0.7, stem: "tension" });
      push({ step: 3, dur: 2, inst: o.heart, midi: 40, vel: 0.42, stem: "tension" });
    }
  };
}

interface TriumphOpts {
  inst: InstId;
  sparkle: InstId;
  perc: boolean;
  oct: number;
}

/** Shared "you're doing great!" layer: bell countermelody, sparkle runs, lift percussion. */
function triumphGen(o: TriumphOpts): BarGen {
  return (b) => {
    const { chord, push, rng } = b;
    const top = chord.voicing.map((m) => m + 12 * o.oct);
    push({ step: 4, dur: 4, inst: o.inst, midi: top[1] ?? 72, vel: 0.5, stem: "triumph", pan: 0.3 });
    push({ step: 12, dur: 4, inst: o.inst, midi: top[2] ?? 76, vel: 0.42, stem: "triumph", pan: -0.3 });
    if (rng.chance(0.5)) push({ step: 10, dur: 2, inst: o.inst, midi: (top[0] ?? 69) + 12, vel: 0.3, stem: "triumph", pan: 0 });
    if (b.phraseEnd) {
      const arp = [...top, ...top.map((m) => m + 12), (top[0] ?? 69) + 24];
      for (let i = 0; i < 8; i++) {
        push({ step: 8 + i, dur: 1, inst: o.sparkle, midi: arp[i] ?? 84, vel: 0.35 + i * 0.05, stem: "triumph", pan: -0.6 + i * 0.17 });
      }
    }
    if (o.perc) {
      for (let s = 1; s < 16; s += 2) push({ step: s, dur: 1, inst: "shaker", midi: 0, vel: 0.35, stem: "triumph", pan: 0.4 });
      push({ step: 4, dur: 1, inst: "brush", midi: 0, vel: 0.6, stem: "triumph" });
      push({ step: 12, dur: 1, inst: "brush", midi: 0, vel: 0.6, stem: "triumph" });
    }
    push({ step: 14, dur: 2, inst: "bass", midi: chord.bass + 12, vel: 0.45, stem: "triumph" });
  };
}

// ---------------------------------------------------------------- rhythm stems

const meadowRhythm: BarGen = (b) => {
  const { chord, push, rng } = b;
  const tones = arpTones(chord, 0);
  const pat = [0, 1, 2, 3, 2, 1, 2, 1];
  for (let i = 0; i < 8; i++) {
    if (i !== 0 && !rng.chance(0.85)) continue;
    push({ step: i * 2, dur: 2, inst: "marimba", midi: tones[pat[i] ?? 0] ?? 60, vel: i % 4 === 0 ? 0.5 : 0.34, stem: "rhythm", pan: i % 2 ? -0.35 : 0.35 });
  }
  for (let s = 0; s < 16; s++) {
    if (s % 2 === 0) push({ step: s, dur: 1, inst: "shaker", midi: 0, vel: s % 4 === 2 ? 0.55 : 0.3, stem: "rhythm", pan: 0.25 });
    else if (rng.chance(0.25)) push({ step: s, dur: 1, inst: "shaker", midi: 0, vel: 0.16, stem: "rhythm", pan: 0.25 });
  }
  push({ step: 0, dur: 2, inst: "kick", midi: 0, vel: 0.45, stem: "rhythm" });
  if (b.bar % 2 === 1) push({ step: 10, dur: 2, inst: "kick", midi: 0, vel: 0.28, stem: "rhythm" });
  push({ step: 8, dur: 2, inst: "brush", midi: 0, vel: 0.5, stem: "rhythm" });
};

const clockworkRhythm: BarGen = (b) => {
  const { chord, push, rng } = b;
  for (let s = 0; s < 16; s += 4) {
    push({ step: s, dur: 1, inst: s % 8 === 0 ? "tick" : "tock", midi: 0, vel: s === 0 ? 0.75 : 0.55, stem: "rhythm", pan: s % 8 === 0 ? -0.4 : 0.4 });
  }
  for (let s = 2; s < 16; s += 4) if (rng.chance(0.5)) push({ step: s, dur: 1, inst: "tick", midi: 0, vel: 0.2, stem: "rhythm", pan: 0.1 });
  for (let s = 1; s < 16; s += 2) push({ step: s, dur: 1, inst: "shaker", midi: 0, vel: 0.14, stem: "rhythm" });
  // wind-up gear arpeggio
  const tones = arpTones(chord, 12);
  const pat = b.bar % 2 === 0 ? [0, 1, 2, 3, 2, 1, 0, 1] : [3, 2, 1, 0, 1, 2, 3, 2];
  for (let i = 0; i < 8; i++) {
    push({ step: i * 2, dur: 2, inst: "marimba", midi: tones[pat[i] ?? 0] ?? 72, vel: 0.28, stem: "rhythm", pan: -0.5 + i * 0.14 });
  }
  if (b.bar % 4 === 2) push({ step: 0, dur: 1, inst: "kick", midi: 0, vel: 0.35, stem: "rhythm" });
};

const mirrorRhythm: BarGen = (b) => {
  const { chord, next, push } = b;
  const tones = arpTones(chord, 24);
  let k = 0;
  for (let s = 0; s < 16; s += 3) {
    push({ step: s, dur: 2, inst: "glass", midi: tones[k % tones.length] ?? 84, vel: 0.35 + (k === 0 ? 0.15 : 0), stem: "rhythm", pan: k % 2 ? 0.6 : -0.6 });
    k += b.bar % 2 === 0 ? 1 : 2;
  }
  if (b.bar % 2 === 1) {
    push({ step: 8, dur: 8, inst: "swell", midi: (next.voicing[1] ?? 60) + 12, vel: 0.9, stem: "rhythm" });
  }
  push({ step: 8, dur: 1, inst: "brush", midi: 0, vel: 0.35, stem: "rhythm" });
};

const gardenRhythm: BarGen = (b) => {
  const { chord, push } = b;
  const t = arpTones(chord, 12);
  const tones = [...t.slice(0, -1).map((m) => m - 12), ...t];
  const pat = [0, 1, 2, 3, 4, 5, 4, 2];
  for (let i = 0; i < 8; i++) {
    push({ step: i * 2, dur: 3, inst: "harp", midi: tones[pat[i] ?? 0] ?? 64, vel: i === 0 ? 0.55 : 0.36, stem: "rhythm", pan: -0.5 + i * 0.13 });
  }
  if (b.phraseEnd) {
    for (let i = 0; i < 6; i++) push({ step: 10 + i, dur: 2, inst: "harp", midi: (t[i % t.length] ?? 72) + (i >= t.length ? 12 : 0) + 12, vel: 0.3, stem: "rhythm", pan: 0.5 });
  }
  push({ step: 4, dur: 1, inst: "shaker", midi: 0, vel: 0.3, stem: "rhythm" });
  push({ step: 12, dur: 1, inst: "shaker", midi: 0, vel: 0.3, stem: "rhythm" });
  push({ step: 0, dur: 1, inst: "kick", midi: 0, vel: 0.25, stem: "rhythm" });
};

const stormRhythm: BarGen = (b) => {
  const { push, rng } = b;
  const hits: [number, InstId, number][] = [
    [0, "taiko", 0.6],
    [3, "tom", 0.24],
    [6, "tom", 0.34],
    [8, "taiko", 0.44],
    [11, "tom", 0.26],
    [14, "tom", 0.36],
  ];
  for (const [s, inst, v] of hits) push({ step: s, dur: 2, inst, midi: 0, vel: v, stem: "rhythm", pan: inst === "tom" ? rng.range(-0.4, 0.4) : 0 });
  if (b.phraseEnd) push({ step: 15, dur: 1, inst: "tom", midi: 0, vel: 0.35, stem: "rhythm" });
  for (let s = 0; s < 16; s++) push({ step: s, dur: 1, inst: "shaker", midi: 0, vel: s % 4 === 0 ? 0.3 : 0.14, stem: "rhythm", pan: -0.3 });
};

const voidRhythm: BarGen = (b) => {
  const { push, rng } = b;
  const n = rng.int(0, 2);
  for (let i = 0; i < n; i++) {
    const pc = rng.pick(b.chord.pcs);
    push({ step: rng.int(0, 15), dur: 2, inst: "inkDrop", midi: 84 + ((pc + 12 - 0) % 12), vel: rng.range(0.4, 0.8), stem: "rhythm", pan: rng.range(-0.9, 0.9) });
  }
  if (b.bar % 4 === 0) push({ step: 0, dur: 2, inst: "kick", midi: 0, vel: 0.22, stem: "rhythm" });
};

const titleRhythm: BarGen = (b) => {
  const tones = arpTones(b.chord, 12);
  for (let i = 0; i < 4; i++) {
    b.push({ step: i * 4, dur: 6, inst: "harp", midi: tones[i] ?? 72, vel: 0.3, stem: "rhythm", pan: -0.3 + i * 0.2 });
  }
  twinkles(b, 1, 3);
};

const constellationRhythm: BarGen = (b) => {
  const tones = arpTones(b.chord, 0);
  for (let i = 0; i < 4; i++) {
    b.push({ step: i * 4, dur: 6, inst: "harp", midi: tones[(i * 2) % 4] ?? 60, vel: 0.28, stem: "rhythm", pan: 0.3 - i * 0.2 });
  }
  twinkles(b, 2, 5, 88);
};

/** Crystal Caverns: glass arpeggios ringing in threes round the cave, and a drip now and then. */
const crystalRhythm: BarGen = (b) => {
  const { chord, push, rng } = b;
  const tones = arpTones(chord, 24);
  let k = b.bar % 3;
  for (let s = 0; s < 16; s += 3) {
    push({ step: s, dur: 3, inst: "glass", midi: tones[k % tones.length] ?? 84, vel: s === 0 ? 0.42 : 0.3, stem: "rhythm", pan: k % 2 ? 0.55 : -0.55 });
    k++;
  }
  if (rng.chance(0.55)) push({ step: rng.int(0, 15), dur: 2, inst: "inkDrop", midi: 88 + rng.pick([0, 3, 7]), vel: rng.range(0.35, 0.7), stem: "rhythm", pan: rng.range(-0.9, 0.9) });
  if (b.bar % 2 === 0) push({ step: 0, dur: 2, inst: "kick", midi: 0, vel: 0.22, stem: "rhythm" });
  push({ step: 8, dur: 1, inst: "brush", midi: 0, vel: 0.25, stem: "rhythm" });
};

/** Cloud Sea Ruins: harp rolling up like a breeze, a swell into the next chord. */
const cloudRhythm: BarGen = (b) => {
  const { chord, next, push } = b;
  const t = arpTones(chord, 12);
  const up = [...t, ...t.map((m) => m + 12)];
  for (let i = 0; i < 6; i++) push({ step: i * 2, dur: 4, inst: "harp", midi: up[i] ?? 72, vel: 0.24 + i * 0.03, stem: "rhythm", pan: -0.6 + i * 0.24 });
  if (b.bar % 2 === 1) push({ step: 8, dur: 8, inst: "swell", midi: (next.voicing[1] ?? 60) + 12, vel: 0.7, stem: "rhythm" });
  push({ step: 0, dur: 1, inst: "kick", midi: 0, vel: 0.2, stem: "rhythm" });
  push({ step: 12, dur: 1, inst: "shaker", midi: 0, vel: 0.22, stem: "rhythm", pan: 0.3 });
  twinkles(b, 0, 2, 91);
};

/** Mushroom Forest at night: a slow, rocking lullaby; fireflies of sound above it. */
const mushroomRhythm: BarGen = (b) => {
  const { chord, push } = b;
  const tones = arpTones(chord, 0);
  push({ step: 0, dur: 6, inst: "marimba", midi: tones[0] ?? 60, vel: 0.38, stem: "rhythm", pan: -0.3 });
  push({ step: 6, dur: 2, inst: "marimba", midi: tones[2] ?? 64, vel: 0.24, stem: "rhythm", pan: 0.3 });
  push({ step: 8, dur: 6, inst: "marimba", midi: tones[1] ?? 64, vel: 0.32, stem: "rhythm", pan: 0.2 });
  push({ step: 14, dur: 2, inst: "marimba", midi: tones[2] ?? 67, vel: 0.22, stem: "rhythm", pan: -0.2 });
  if (b.bar % 2 === 0) push({ step: 0, dur: 2, inst: "tom", midi: 0, vel: 0.2, stem: "rhythm" });
  twinkles(b, 1, 3, 86);
};

// ---------------------------------------------------------------- styles

const meadow: WorldStyle = {
  root: 53,
  bpm: 92,
  swing: 0.12,
  harmony: MAJOR,
  melody: MAJOR,
  progA: [
    [0, 4, 5, 3],
    [0, 3, 0, 4],
    [0, 5, 3, 4],
  ],
  progB: [
    [3, 4, 2, 5],
    [5, 3, 0, 4],
    [3, 0, 3, 4],
  ],
  barsPerChord: 1,
  sevenths: false,
  seed: 11,
  motifSeed: 11,
  motifDensity: 0.6,
  melodyDensity: 0.65,
  melodyInst: "kalimba",
  melodyCenter: 79,
  melodyVel: 0.8,
  grace: true,
  birds: true,
  pad: "pad",
  padVel: 0.8,
  bassInst: "bass",
  bassPattern: "root",
  rhythm: meadowRhythm,
  tension: tensionGen({ pulse: "marimba", trem: "kalimba", heart: "tom", tremOct: 1 }),
  triumph: triumphGen({ inst: "bell", sparkle: "twinkle", perc: true, oct: 2 }),
  reverb: 0.35,
  echo: 0.08,
  ambience: "wind",
};

/** The styles from the first game (meadow, the title and the galaxy still use theirs). */
const V1_STYLES: Record<Exclude<WorldName, "crystal" | "cloud" | "mushroom" | "cove">, WorldStyle> = {
  meadow,
  clockwork: {
    root: 50,
    bpm: 104,
    swing: 0,
    harmony: DORIAN,
    melody: DORIAN,
    progA: [
      [0, 3, 0, 3],
      [0, 3, 6, 0],
      [0, 6, 3, 0],
    ],
    progB: [
      [2, 3, 4, 6],
      [5, 6, 0, 3],
    ],
    barsPerChord: 1,
    sevenths: true,
    seed: 23,
    motifSeed: 23,
    motifDensity: 0.7,
    melodyDensity: 0.75,
    melodyInst: "musicBox",
    melodyCenter: 81,
    melodyVel: 0.85,
    grace: false,
    birds: false,
    pad: "pad",
    padVel: 0.6,
    bassInst: "bass",
    bassPattern: "walk",
    rhythm: clockworkRhythm,
    tension: tensionGen({ pulse: "bass", trem: "musicBox", heart: "tom", tremOct: 1 }),
    triumph: triumphGen({ inst: "bell", sparkle: "musicBox", perc: true, oct: 1 }),
    reverb: 0.25,
    echo: 0.1,
  },
  mirror: {
    root: 52,
    bpm: 80,
    swing: 0.05,
    harmony: MINOR,
    melody: MINOR,
    harmonyB: LYDIAN,
    melodyB: LYDIAN,
    progA: [
      [0, 5, 2, 6],
      [0, 3, 5, 6],
      [0, 5, 3, 4],
    ],
    progB: [
      [0, 1, 0, 1],
      [0, 1, 4, 1],
    ],
    barsPerChord: 1,
    sevenths: true,
    seed: 37,
    motifSeed: 37,
    motifDensity: 0.45,
    melodyDensity: 0.45,
    melodyInst: "bell",
    melodyCenter: 76,
    melodyVel: 0.75,
    grace: false,
    birds: false,
    pad: "pad",
    padVel: 0.9,
    bassInst: "bass",
    bassPattern: "sparse",
    rhythm: mirrorRhythm,
    tension: tensionGen({ pulse: "bass", trem: "glass", heart: "tom", tremOct: 1 }),
    triumph: triumphGen({ inst: "musicBox", sparkle: "twinkle", perc: false, oct: 1 }),
    reverb: 0.6,
    echo: 0.25,
  },
  garden: {
    root: 57,
    bpm: 84,
    swing: 0.08,
    harmony: MAJOR,
    melody: PENT_MAJOR,
    progA: [
      [0, 3, 0, 4],
      [0, 5, 3, 4],
      [0, 3, 5, 4],
    ],
    progB: [
      [3, 4, 0, 5],
      [1, 4, 0, 0],
    ],
    barsPerChord: 1,
    sevenths: true,
    seed: 41,
    motifSeed: 41,
    motifDensity: 0.5,
    melodyDensity: 0.55,
    melodyInst: "flute",
    melodyCenter: 76,
    melodyVel: 0.8,
    grace: true,
    birds: false,
    pad: "pad",
    padVel: 0.7,
    bassInst: "bass",
    bassPattern: "root",
    rhythm: gardenRhythm,
    tension: tensionGen({ pulse: "harp", trem: "glass", heart: "tom", tremOct: 1 }),
    triumph: triumphGen({ inst: "bell", sparkle: "harp", perc: true, oct: 1 }),
    reverb: 0.45,
    echo: 0.12,
    ambience: "wind",
  },
  storm: {
    root: 48,
    bpm: 110,
    swing: 0,
    harmony: MINOR,
    melody: MINOR,
    progA: [
      [0, 5, 6, 0],
      [0, 5, 3, 6],
    ],
    progB: [
      [5, 6, 0, 0],
      [3, 4, 5, 6],
    ],
    barsPerChord: 1,
    sevenths: false,
    seed: 53,
    motifSeed: 53,
    motifDensity: 0.6,
    melodyDensity: 0.6,
    melodyInst: "piano",
    melodyCenter: 72,
    melodyVel: 0.75,
    grace: false,
    birds: false,
    pad: "drone",
    padVel: 0.6,
    bassInst: "bass",
    bassPattern: "pulse",
    rhythm: stormRhythm,
    tension: tensionGen({ pulse: "marimba", trem: "glass", heart: "taiko", tremOct: 1 }),
    triumph: triumphGen({ inst: "bell", sparkle: "harp", perc: false, oct: 1 }),
    reverb: 0.4,
    echo: 0.1,
    ambience: "rain",
    mix: 0.72,
  },
  void: {
    root: 51,
    bpm: 60,
    swing: 0,
    harmony: MINOR,
    melody: KUMOI,
    progA: [
      [0, 5, 3, 0],
      [0, 3, 5, 6],
    ],
    progB: [[5, 2, 3, 0]],
    barsPerChord: 2,
    sevenths: true,
    seed: 67,
    motifSeed: 67,
    motifDensity: 0.15,
    melodyDensity: 0.15,
    melodyInst: "piano",
    melodyCenter: 72,
    melodyVel: 0.7,
    grace: false,
    birds: false,
    pad: "pad",
    padVel: 0.5,
    bassInst: "bass",
    bassPattern: "sparse",
    rhythm: voidRhythm,
    tension: tensionGen({ pulse: "bass", trem: "glass", heart: "tom", tremOct: 1 }),
    triumph: triumphGen({ inst: "bell", sparkle: "twinkle", perc: false, oct: 1 }),
    reverb: 0.85,
    echo: 0.35,
  },
  title: {
    ...meadow,
    bpm: 66,
    swing: 0.06,
    melodyInst: "piano",
    melodyCenter: 77,
    melodyVel: 0.65,
    grace: false,
    birds: false,
    padVel: 0.9,
    bassPattern: "sparse",
    rhythm: titleRhythm,
    tension: tensionGen({ pulse: "harp", trem: "twinkle", heart: null, tremOct: 2 }),
    triumph: triumphGen({ inst: "bell", sparkle: "twinkle", perc: false, oct: 1 }),
    reverb: 0.6,
    echo: 0.25,
    ambience: undefined,
  },
  constellation: {
    ...meadow,
    bpm: 60,
    swing: 0,
    melodyInst: "musicBox",
    melodyCenter: 84,
    melodyVel: 0.7,
    grace: false,
    birds: false,
    padVel: 1,
    bassPattern: "sparse",
    sevenths: true,
    rhythm: constellationRhythm,
    tension: tensionGen({ pulse: "harp", trem: "twinkle", heart: null, tremOct: 2 }),
    triumph: triumphGen({ inst: "bell", sparkle: "twinkle", perc: false, oct: 1 }),
    reverb: 0.7,
    echo: 0.3,
    ambience: undefined,
  },
};

/** Crystal Caverns: wonder underground, glass ringing round the cave. */
const crystal: WorldStyle = {
  ...V1_STYLES.mirror,
  root: 52,
  bpm: 76,
  swing: 0,
  harmony: LYDIAN,
  melody: PENT_MAJOR,
  harmonyB: MINOR,
  melodyB: MINOR,
  progA: [
    [0, 1, 0, 4],
    [0, 4, 5, 1],
    [0, 1, 3, 4],
  ],
  progB: [
    [5, 3, 0, 4],
    [5, 6, 3, 4],
  ],
  seed: 71,
  motifSeed: 71,
  motifDensity: 0.4,
  melodyDensity: 0.45,
  melodyInst: "musicBox",
  melodyCenter: 81,
  melodyVel: 0.7,
  padVel: 0.8,
  bassPattern: "sparse",
  rhythm: crystalRhythm,
  tension: tensionGen({ pulse: "bass", trem: "glass", heart: "tom", tremOct: 1 }),
  triumph: triumphGen({ inst: "bell", sparkle: "glass", perc: false, oct: 1 }),
  reverb: 0.7,
  echo: 0.3,
  ambience: "cave",
};
/** Cloud Sea Ruins: airy and high, a flute on the wind. */
const cloud: WorldStyle = {
  ...V1_STYLES.garden,
  root: 55,
  bpm: 88,
  swing: 0.04,
  harmony: MAJOR,
  melody: PENT_MAJOR,
  harmonyB: LYDIAN,
  melodyB: LYDIAN,
  progA: [
    [0, 4, 3, 0],
    [0, 3, 4, 5],
    [0, 5, 3, 4],
  ],
  progB: [
    [3, 0, 3, 4],
    [5, 3, 1, 4],
  ],
  seed: 83,
  motifSeed: 83,
  melodyInst: "flute",
  melodyCenter: 79,
  melodyVel: 0.75,
  padVel: 0.85,
  rhythm: cloudRhythm,
  tension: tensionGen({ pulse: "harp", trem: "flute", heart: "tom", tremOct: 1 }),
  triumph: triumphGen({ inst: "bell", sparkle: "harp", perc: false, oct: 1 }),
  reverb: 0.55,
  echo: 0.2,
  ambience: "wind",
};
/** Mushroom Forest at night: a slow lullaby under the glowing caps, crickets all round. */
const mushroom: WorldStyle = {
  ...meadow,
  root: 50,
  bpm: 70,
  swing: 0.1,
  harmony: DORIAN,
  melody: DORIAN,
  progA: [
    [0, 3, 0, 6],
    [0, 6, 3, 4],
    [0, 3, 6, 0],
  ],
  progB: [
    [2, 3, 6, 0],
    [6, 3, 4, 0],
  ],
  sevenths: true,
  seed: 97,
  motifSeed: 97,
  motifDensity: 0.4,
  melodyDensity: 0.4,
  melodyInst: "kalimba",
  melodyCenter: 74,
  melodyVel: 0.62,
  grace: true,
  birds: false,
  padVel: 0.9,
  bassPattern: "sparse",
  rhythm: mushroomRhythm,
  tension: tensionGen({ pulse: "marimba", trem: "glass", heart: "tom", tremOct: 1 }),
  triumph: triumphGen({ inst: "musicBox", sparkle: "twinkle", perc: false, oct: 1 }),
  reverb: 0.5,
  echo: 0.2,
  ambience: "night",
};

// ---------------------------------------------------------------- Coral Cove

/** Mixolydian, for the cove's sunset bridge (the flat seventh's lazy pull home). */
const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];
/** The major pentatonic with a flat seventh in place of the sixth. */
const PENT_MIXO = [0, 2, 4, 7, 10];
/** How far the cove's off-beat eighths lean back, in steps: a lazy lilt. */
const COVE_LILT = 0.22;

/**
 * Coral Cove: a ukulele strumming down, down-up, up-down-up, a shaker and soft bongos
 * leaning back on the off-beats, and a steel pan glinting now and then.
 */
const coveRhythm: BarGen = (b) => {
  const { chord, push, rng } = b;
  const strings = arpTones(chord, 12);
  const lean = (s: number): number => (s % 4 === 2 ? COVE_LILT : 0);
  // [step, down-strum, velocity]; a phrase's last bar stops short for a steel-pan pickup
  const pattern: [number, boolean, number][] = [
    [0, true, 0.5],
    [4, true, 0.36],
    [6, false, 0.26],
    [10, false, 0.28],
    [12, true, 0.38],
    [14, false, 0.26],
  ];
  const strums = b.phraseEnd ? pattern.slice(0, 3) : pattern;
  strums.forEach(([s, down, v], i) => {
    if (i > 0 && !rng.chance(0.9)) return;
    const until = strums[i + 1]?.[0] ?? (b.phraseEnd ? 9 : 16);
    const notes = down ? strings : strings.slice(1).reverse();
    notes.forEach((m, k) => {
      push({ step: s, off: lean(s) + k * 0.08, dur: until - s, inst: "uke", midi: m, vel: v * (1 - k * 0.07), stem: "rhythm", pan: (down ? -0.3 : 0.3) + k * (down ? 0.15 : -0.15) });
    });
  });
  const pan = arpTones(chord, 24);
  if (b.phraseEnd) {
    for (let i = 0; i < 3; i++) push({ step: 10 + i * 2, off: lean(10 + i * 2), dur: 2, inst: "steelPan", midi: pan[i] ?? 80, vel: 0.36 + i * 0.06, stem: "rhythm", pan: 0.2 + i * 0.15 });
  } else if (rng.chance(0.3)) {
    const at = rng.pick([7, 11]);
    push({ step: at, dur: 2, inst: "steelPan", midi: rng.pick(pan), vel: 0.32, stem: "rhythm", pan: rng.range(-0.6, 0.6) });
    push({ step: at + 2, off: lean(at + 2), dur: 3, inst: "steelPan", midi: rng.pick(pan), vel: 0.26, stem: "rhythm", pan: rng.range(-0.6, 0.6) });
  }
  // shaker on the eighths, accenting the off-beats; bongos tumbling into beats three and one
  for (let s = 0; s < 16; s += 2) push({ step: s, off: lean(s), dur: 1, inst: "shaker", midi: 0, vel: s % 4 === 2 ? 0.4 : 0.22, stem: "rhythm", pan: 0.3 });
  for (let s = 1; s < 16; s += 4) if (rng.chance(0.2)) push({ step: s, dur: 1, inst: "shaker", midi: 0, vel: 0.12, stem: "rhythm", pan: 0.3 });
  push({ step: 6, off: COVE_LILT, dur: 1, inst: "bongo", midi: 67, vel: 0.3, stem: "rhythm", pan: -0.35 });
  push({ step: 7, off: COVE_LILT / 2, dur: 1, inst: "bongo", midi: 62, vel: 0.24, stem: "rhythm", pan: -0.35 });
  push({ step: 14, off: COVE_LILT, dur: 1, inst: "bongo", midi: 67, vel: 0.32, stem: "rhythm", pan: -0.35 });
  if (rng.chance(0.5)) push({ step: 15, off: COVE_LILT / 2, dur: 1, inst: "bongo", midi: 62, vel: 0.22, stem: "rhythm", pan: -0.35 });
  push({ step: 4, dur: 1, inst: "brush", midi: 0, vel: 0.3, stem: "rhythm" });
  push({ step: 12, dur: 1, inst: "brush", midi: 0, vel: 0.3, stem: "rhythm" });
  push({ step: 0, dur: 2, inst: "kick", midi: 0, vel: 0.32, stem: "rhythm" });
  if (b.bar % 2 === 1) push({ step: 10, off: COVE_LILT, dur: 2, inst: "kick", midi: 0, vel: 0.18, stem: "rhythm" });
};

/** Coral Cove: sunset lagoons, a marimba singing over the strum, surf on the sand. */
const cove: WorldStyle = {
  ...meadow,
  root: 56,
  bpm: 90,
  swing: 0.1,
  harmony: MAJOR,
  melody: PENT_MAJOR,
  harmonyB: MIXOLYDIAN,
  melodyB: PENT_MIXO,
  progA: [
    [0, 3, 0, 4],
    [0, 5, 3, 4],
    [0, 3, 4, 0],
  ],
  progB: [
    [6, 3, 0, 0],
    [5, 6, 0, 4],
    [3, 6, 0, 0],
  ],
  sevenths: false,
  seed: 111,
  motifSeed: 111,
  motifDensity: 0.55,
  melodyDensity: 0.6,
  melodyInst: "marimba",
  melodyCenter: 77,
  melodyVel: 0.72,
  grace: true,
  birds: false,
  pad: "pad",
  padVel: 0.5,
  bassPattern: "root",
  rhythm: coveRhythm,
  tension: tensionGen({ pulse: "marimba", trem: "uke", heart: "tom", tremOct: 1 }),
  triumph: triumphGen({ inst: "steelPan", sparkle: "steelPan", perc: true, oct: 1 }),
  reverb: 0.4,
  echo: 0.14,
  ambience: "waves",
};

const WORLD_STYLES: Record<WorldName, WorldStyle> = { ...V1_STYLES, crystal, cloud, mushroom, cove };

export function worldStyle(w: WorldName): WorldStyle {
  return WORLD_STYLES[w] ?? meadow;
}
