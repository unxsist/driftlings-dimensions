import type { Synth } from "./synth";
import type { StingerKind } from "./types";
import { pentStep } from "./util";

export interface StingerCore {
  synth: Synth;
  out: AudioNode;
  keyRoot(): number;
  /** duck the music to `amount` for `seconds` */
  duck(amount: number, seconds: number): void;
}

const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

function sparkle(c: StingerCore, t: number, n: number, spread: number, base: number): void {
  for (let i = 0; i < n; i++) {
    c.synth.play("twinkle", c.out, t + Math.random() * spread, base + pentStep(Math.floor(Math.random() * 10)), 0.3, rnd(0.5, 1), rnd(-0.8, 0.8));
  }
}

export function playStinger(c: StingerCore, kind: StingerKind, t: number, level = 1): void {
  const s = c.synth;
  const o = c.out;
  const r = c.keyRoot() + 24;
  switch (kind) {
    case "win": {
      c.duck(0.2, 3.2);
      [0, 4, 7, 12, 16, 19, 24].forEach((iv, i) => {
        s.note("kalimba", o, t + i * 0.085, r + iv - 12, 0.45);
        s.note("musicBox", o, t + i * 0.085, r + iv, 0.3);
      });
      const t2 = t + 0.66;
      for (const iv of [-12, -5, 0, 4, 7]) s.note("piano", o, t2, r + iv, 0.32, 2.2);
      s.note("bell", o, t2, r + 12, 0.45);
      s.note("bell", o, t2 + 0.04, r + 16, 0.35);
      s.pad(o, t2, [r - 12, r - 8, r - 5, r + 2], 2.2, 1.2, 1800);
      s.play("kick", o, t2, 0, 0.2, 0.5);
      s.play("brush", o, t2, 0, 0.2, 0.7);
      sparkle(c, t2 + 0.1, 10, 1.4, r + 12);
      return;
    }
    case "lose": {
      c.duck(0.3, 3.2);
      [7, 5, 3].forEach((iv, i) => s.note("piano", o, t + i * 0.3, r + iv - 12, 0.5, 0.28));
      s.flute(o, t + 0.9, 440 * Math.pow(2, (r - 12 + 2 - 69) / 12), 1.1, 0.8);
      s.note("piano", o, t + 0.9, r - 12 + 2, 0.4, 1.2);
      s.pad(o, t + 0.9, [r - 24, r - 21, r - 17], 1.8, 0.9, 700);
      s.tone(o, t + 0.9, { f: 440 * Math.pow(2, (r - 24 - 69) / 12), f2: 440 * Math.pow(2, (r - 25 - 69) / 12), glide: 1.4, attack: 0.1, decay: 0.5, peak: 0.12, dur: 2 });
      return;
    }
    case "star": {
      const lvl = Math.max(1, Math.min(3, Math.round(level)));
      c.duck(0.6, 1.2);
      const m = r + ([7, 12, 16, 19][lvl] ?? 12);
      s.note("bell", o, t, m, 0.7);
      s.note("musicBox", o, t, m + 12, 0.5);
      s.note("kalimba", o, t, m - 12, 0.4);
      s.noiseHit(o, t, { type: "highpass", f: 7000, attack: 0.02, decay: 0.25, peak: 0.04, dur: 1 });
      sparkle(c, t + 0.05, 3 + lvl * 2, 0.6, r + 12);
      return;
    }
    case "combo": {
      const lv = Math.max(1, Math.round(level));
      const n = Math.min(3 + lv, 8);
      const start = Math.min(lv - 1, 8);
      for (let i = 0; i < n; i++) {
        s.play(i % 2 ? "twinkle" : "musicBox", o, t + i * 0.05, r + pentStep(start + i), 0.3, 0.7, -0.5 + (i / n) * 1);
      }
      return;
    }
    case "unlock": {
      c.duck(0.5, 2);
      [0, 4, 7, 12, 16].forEach((iv, i) => s.note("musicBox", o, t + i * 0.07, r + iv, 0.6));
      s.note("bell", o, t + 0.45, r + 19, 0.6);
      s.note("bell", o, t + 0.62, r + 24, 0.65);
      sparkle(c, t + 0.6, 6, 0.8, r + 12);
      return;
    }
    case "secret": {
      c.duck(0.4, 2.6);
      s.swell(o, t, 440 * Math.pow(2, (r - 69) / 12), 1.0, 0.8);
      [0, 4, 8, 12, 14, 18, 22].forEach((iv, i) => s.note(i < 4 ? "glass" : "bell", o, t + i * 0.12, r + iv, 0.5));
      const t2 = t + 1.0;
      for (const iv of [12, 16, 19, 24]) s.note("bell", o, t2, r + iv, 0.5);
      s.pad(o, t2, [r - 12, r - 8, r - 5], 1.8, 1, 1600);
      sparkle(c, t2, 8, 1.2, r + 12);
      return;
    }
    case "worldEvent": {
      c.duck(0.35, 3.5);
      s.play("taiko", o, t, 0, 0.5, 1);
      s.play("tom", o, t + 0.2, 0, 0.5, 0.5);
      s.drone(o, t, [r - 24], 2.5, 1);
      s.swell(o, t, 440 * Math.pow(2, (r - 12 - 69) / 12), 1.2, 1);
      const t2 = t + 1.2;
      for (const iv of [0, 7, 12, 16]) s.note("bell", o, t2, r + iv, 0.5);
      for (let i = 0; i < 6; i++) s.play("glass", o, t2 + Math.random() * 1.2, r + 12 + pentStep(i + 2), 0.3, 0.5, rnd(-0.8, 0.8));
      return;
    }
  }
}
