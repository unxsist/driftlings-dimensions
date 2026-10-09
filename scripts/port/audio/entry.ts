// The audio bank's renderer, run in headless Chromium by scripts/port/audio-bank.mjs: the web
// build's own procedural engine (packages/audio), rendered offline into sound files the Godot port
// plays. Each job renders one thing: a world's music loop or ambient bed, a sound effect, a voice or
// a stinger, and hands back 16-bit stereo WAV bytes (base64).
import { Synth } from "../../../packages/audio/src/synth";
import { WorldPlayer } from "../../../packages/audio/src/music";
import { makeImpulse } from "../../../packages/audio/src/reverb";
import { worldStyle } from "../../../packages/audio/src/worlds";
import { RECIPES } from "../../../packages/audio/src/sfx";
import { speak, voiceProfile } from "../../../packages/audio/src/voice";
import { playStinger } from "../../../packages/audio/src/stingers";
import { BARS_PER_SECTION } from "../../../packages/audio/src/composer";
import type { SfxName, StingerKind, VoiceKind, WorldName } from "../../../packages/audio/src/types";

const RATE = 44100;

type Job =
  | { kind: "music"; world: WorldName; sections: number }
  | { kind: "ambience"; world: WorldName; seconds: number }
  | { kind: "sfx"; name: SfxName; world: WorldName; pitch: number; raw?: number }
  | { kind: "voice"; voice: VoiceKind; seed: number }
  | { kind: "stinger"; stinger: StingerKind; world: WorldName; level: number };

/** The shared reverb and echo of the web engine's graph (engine.ts buildGraph), wet sends into `out`. */
function sends(ctx: BaseAudioContext, out: AudioNode) {
  const reverb = ctx.createConvolver();
  reverb.buffer = makeImpulse(ctx);
  const revIn = ctx.createGain();
  const revHP = ctx.createBiquadFilter();
  revHP.type = "highpass";
  revHP.frequency.value = 180;
  const revOut = ctx.createGain();
  revOut.gain.value = 0.9;
  revIn.connect(revHP).connect(reverb).connect(revOut).connect(out);
  const echoIn = ctx.createGain();
  const dl = ctx.createDelay(2), dr = ctx.createDelay(2);
  dl.delayTime.value = 0.39;
  dr.delayTime.value = 0.585;
  const fb = ctx.createGain();
  fb.gain.value = 0.32;
  const echoLP = ctx.createBiquadFilter();
  echoLP.type = "lowpass";
  echoLP.frequency.value = 2400;
  const merger = ctx.createChannelMerger(2);
  echoIn.connect(echoLP);
  echoLP.connect(dl);
  dl.connect(dr);
  dr.connect(fb).connect(echoLP);
  dl.connect(merger, 0, 0);
  dr.connect(merger, 0, 1);
  merger.connect(out);
  const toRev = ctx.createGain();
  toRev.gain.value = 0.3;
  merger.connect(toRev).connect(revIn);
  return { revIn, echoIn };
}

function wav(buf: AudioBuffer): string {
  const n = buf.length, ch = 2;
  const bytes = new Uint8Array(44 + n * ch * 2);
  const v = new DataView(bytes.buffer);
  const s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF");
  v.setUint32(4, 36 + n * ch * 2, true);
  s(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, buf.sampleRate, true);
  v.setUint32(28, buf.sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  s(36, "data");
  v.setUint32(40, n * ch * 2, true);
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i]!)) * 32767, true);
    v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i]!)) * 32767, true);
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** Fold a rendered tail back onto the start, so the loop of the first `loop` samples is seamless (reverb and all). */
function fold(buf: AudioBuffer, loop: number, ctx: BaseAudioContext): AudioBuffer {
  const out = ctx.createBuffer(2, loop, buf.sampleRate);
  for (let c = 0; c < 2; c++) {
    const src = buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)), dst = out.getChannelData(c);
    dst.set(src.subarray(0, loop));
    for (let i = loop; i < buf.length; i++) dst[i - loop]! += src[i]!;
  }
  return out;
}

async function render(job: Job): Promise<{ wav: string; seconds: number; loop?: number }> {
  if (job.kind === "music" || job.kind === "ambience") {
    const style = worldStyle(job.world);
    const bar = (60 / style.bpm) * 4;
    const loop = job.kind === "music" ? job.sections * BARS_PER_SECTION * bar : job.seconds;
    const tail = job.kind === "music" ? 8 : 0;
    const ctx = new OfflineAudioContext(2, Math.ceil((loop + tail) * RATE), RATE);
    const synth = new Synth(ctx);
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const musicIn = ctx.createGain();
    const ambIn = ctx.createGain();
    if (job.kind === "music") {
      musicIn.connect(out);
      const { revIn, echoIn } = sends(ctx, out);
      const rev = ctx.createGain(), echo = ctx.createGain();
      rev.gain.value = style.reverb;
      echo.gain.value = style.echo;
      musicIn.connect(rev).connect(revIn);
      musicIn.connect(echo).connect(echoIn);
    } else ambIn.connect(out);
    // In play the web game never moves the music's intensity: base, rhythm and melody, as it plays them.
    const player = new WorldPlayer(ctx, synth, style, musicIn, ambIn, 0, { base: 1, rhythm: 1, melody: 1, tension: 0, triumph: 0 }, 0.001);
    if (job.kind === "music") player.tick(loop);
    else player.tick(0.5);
    // (The surf schedules its waves as it goes: give it the whole length.)
    (player as unknown as { shore?: { tick(u: number): void } }).shore?.tick(loop + tail);
    const buf = await ctx.startRendering();
    const looped = fold(buf, Math.floor(loop * RATE), ctx);
    return { wav: wav(looped), seconds: loop, loop: Math.floor(loop * RATE) };
  }
  const seconds = 4.5;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
  const synth = new Synth(ctx);
  const out = ctx.createGain();
  out.connect(ctx.destination);
  // The effects' and voices' share of the shared reverb, as on the web.
  const { revIn } = sends(ctx, out);
  const wet = ctx.createGain();
  wet.connect(revIn);
  let dur = 1;
  if (job.kind === "sfx") {
    wet.gain.value = 0.22;
    const o = ctx.createGain();
    o.connect(out);
    o.connect(wet);
    const core = { ctx, synth, keyRoot: () => worldStyle(job.world).root };
    dur = RECIPES[job.name](o, 0.005, job.pitch, core, job.raw);
  } else if (job.kind === "voice") {
    wet.gain.value = 0.16;
    const o = ctx.createGain();
    o.connect(out);
    o.connect(wet);
    dur = speak(synth, o, 0.005, job.voice, voiceProfile(job.seed));
  } else {
    const o = ctx.createGain();
    o.gain.value = 0.9;
    o.connect(out);
    playStinger({ synth, out: o, keyRoot: () => worldStyle(job.world).root, duck: () => {} }, job.stinger, 0.01, job.level);
    dur = 3;
  }
  const buf = await ctx.startRendering();
  // Trimmed after the sound (and its reverb) has died away.
  const L = buf.getChannelData(0);
  let end = L.length - 1;
  while (end > (dur + 0.05) * RATE && Math.abs(L[end]!) < 1e-4) end--;
  const trimmed = ctx.createBuffer(2, end + 1, RATE);
  for (let c = 0; c < 2; c++) trimmed.getChannelData(c).set(buf.getChannelData(c).subarray(0, end + 1));
  return { wav: wav(trimmed), seconds: (end + 1) / RATE };
}

(globalThis as unknown as { renderJob: typeof render }).renderJob = render;
