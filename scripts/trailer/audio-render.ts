// The trailer's soundtrack, rendered offline from the game's own procedural audio
// (packages/audio): its world music, stems faded in and out to the edit, and the game's own sounds
// where the picture has them. Runs in a page served by the game's dev server (audio.mjs imports it
// through /@fs/), into an OfflineAudioContext, so the result is exact and glitch-free.
import { AudioEngine } from "../../packages/audio/src/engine";
import { WorldPlayer } from "../../packages/audio/src/music";
import { worldStyle } from "../../packages/audio/src/worlds";
import { RECIPES } from "../../packages/audio/src/sfx";
import { playStinger } from "../../packages/audio/src/stingers";
import { speak, voiceProfile } from "../../packages/audio/src/voice";
import { Synth } from "../../packages/audio/src/synth";
import type { SfxName, StingerKind, VoiceKind, WorldName } from "../../packages/audio/src/types";

type Stems = Partial<Record<"base" | "rhythm" | "melody" | "tension" | "triumph", number>>;

export interface MusicPart {
  world: WorldName;
  /** When it starts (s), how long it takes to fade in, when it ends and how long it fades out. */
  start: number;
  fadeIn: number;
  end: number;
  fadeOut: number;
  /** Stem levels over time: at `t` (s), ease to these over `tau` (s; time constant). */
  stems: { t: number; tau?: number; set: Stems }[];
  /** This part's level (1 = as the game mixes it). */
  gain?: number;
}

export interface Plan {
  duration: number;
  sampleRate?: number;
  volumes?: { master?: number; music?: number; sfx?: number; voice?: number; ambience?: number };
  music: MusicPart[];
  sfx: { t: number; name: SfxName; pitch?: number; volume?: number }[];
  voices: { t: number; kind: VoiceKind; seed: number; volume?: number }[];
  stingers: { t: number; kind: StingerKind; level?: number }[];
}

const STEM_MIX = { base: 0.85, rhythm: 0.8, melody: 0.9, tension: 0.75, triumph: 0.7 } as const;

/** Render the plan; returns 16-bit stereo PCM as a WAV file, base64. */
export async function render(plan: Plan): Promise<string> {
  const sr = plan.sampleRate ?? 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil(plan.duration * sr), sr);
  // The engine's own mixing desk (compressor, limiter, reverb, echo, buses), on this context.
  const e = new AudioEngine() as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  e.ctx = ctx;
  e.synth = new Synth(ctx as unknown as AudioContext);
  e.g = e.buildGraph(ctx);
  Object.assign(e.volumes, { master: 0.8, music: 0.75, sfx: 0.55, voice: 0.5, ambience: 0.35, ...(plan.volumes ?? {}) });
  e.applyVolumes(0);
  const synth = e.synth as Synth;
  const g = e.g;

  for (const part of plan.music) {
    const style = worldStyle(part.world);
    const all = { base: 1, rhythm: 1, melody: 1, tension: 1, triumph: 1 };
    const p = new WorldPlayer(ctx, synth, style, g.musicIn, g.ambVol, part.start, all, part.fadeIn) as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const mix = (style.mix ?? 1) * (part.gain ?? 1);
    // Fade in (to this part's level) and out, on the player's own output.
    const out = p.out.gain as AudioParam;
    out.cancelScheduledValues(0);
    out.setValueAtTime(0, 0);
    out.setValueAtTime(0, part.start);
    out.linearRampToValueAtTime(mix, part.start + part.fadeIn);
    out.setValueAtTime(mix, Math.max(part.start + part.fadeIn, part.end - part.fadeOut));
    out.linearRampToValueAtTime(0, part.end);
    const amb = p.ambOut.gain as AudioParam;
    amb.cancelScheduledValues(0);
    amb.setValueAtTime(0, 0);
    amb.setValueAtTime(0, part.start);
    amb.linearRampToValueAtTime(1, part.start + part.fadeIn);
    amb.setValueAtTime(1, Math.max(part.start + part.fadeIn, part.end - part.fadeOut));
    amb.linearRampToValueAtTime(0, part.end);
    // Stems: every note is scheduled (all stems up), then each stem's gain follows the plan.
    for (const [s, k] of Object.entries(STEM_MIX)) {
      const gp = p.stems[s].gain as AudioParam;
      gp.cancelScheduledValues(0);
      gp.setValueAtTime(((part.stems[0]?.set as Record<string, number>)?.[s] ?? 1) * k, 0);
    }
    for (const st of part.stems) {
      for (const [s, v] of Object.entries(st.set)) {
        const gp = p.stems[s].gain as AudioParam;
        gp.setTargetAtTime((v as number) * STEM_MIX[s as keyof typeof STEM_MIX], Math.max(0, st.t), st.tau ?? 0.6);
      }
    }
    p.tick(part.end + 0.5);
    p.stopAt = part.end + 0.2;
  }

  const core = { ctx, synth, keyRoot: () => worldStyle(plan.music[plan.music.length - 1]?.world ?? "meadow").root };
  for (const s of plan.sfx) {
    const recipe = RECIPES[s.name];
    if (!recipe) continue;
    const o = ctx.createGain();
    o.gain.value = s.volume ?? 1;
    o.connect(g.sfxBus);
    recipe(o, s.t, s.pitch ?? 1, core as never, s.pitch);
  }
  for (const v of plan.voices) {
    const o = ctx.createGain();
    o.gain.value = v.volume ?? 1;
    o.connect(g.voiceBus);
    speak(synth, o, v.t, v.kind, voiceProfile(v.seed));
  }
  for (const st of plan.stingers) {
    const t = st.t;
    const sc = {
      synth, out: g.stingerBus, keyRoot: core.keyRoot,
      duck: (amount: number, seconds: number) => {
        const d = g.duck.gain as AudioParam;
        d.setTargetAtTime(amount, t, 0.06);
        d.setTargetAtTime(1, t + seconds, 0.7);
      },
    };
    playStinger(sc, st.kind, t, st.level ?? 1);
  }

  const buf = await ctx.startRendering();
  return wavBase64(buf);
}

function wavBase64(buf: AudioBuffer): string {
  const n = buf.length, ch = buf.numberOfChannels;
  const data = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  data.setUint32(4, 36 + n * ch * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, ch, true);
  data.setUint32(24, buf.sampleRate, true);
  data.setUint32(28, buf.sampleRate * ch * 2, true);
  data.setUint16(32, ch * 2, true);
  data.setUint16(34, 16, true);
  str(36, "data");
  data.setUint32(40, n * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const v = Math.max(-1, Math.min(1, chans[c]![i]!));
    data.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    o += 2;
  }
  const bytes = new Uint8Array(data.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
