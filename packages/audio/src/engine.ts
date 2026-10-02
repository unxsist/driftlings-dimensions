import { STEMS } from "./composer";
import { WorldPlayer, type StemTargets } from "./music";
import { makeImpulse } from "./reverb";
import { RECIPES, THROTTLE, type SfxCore } from "./sfx";
import { playStinger, type StingerCore } from "./stingers";
import { Synth } from "./synth";
import type { Intensity, SfxName, SfxOptions, StingerKind, Vec3, VoiceKind, VoiceOptions, Volumes, WorldName } from "./types";
import { clamp, clamp01, smoothstep } from "./util";
import { speak, voiceProfile, type VoiceProfile } from "./voice";
import { worldStyle } from "./worlds";

const CROSSFADE = 2.6;
const LOOKAHEAD = 0.15;
const LOOKAHEAD_HIDDEN = 1.6;
const TICK_MS = 25;
const MAX_VOICES = 5;

interface Graph {
  master: GainNode;
  musicIn: GainNode;
  duck: GainNode;
  pauseLP: BiquadFilterNode;
  wobbleDepth: GainNode;
  shelf: BiquadFilterNode;
  chorusWet: GainNode;
  musicVol: GainNode;
  musicRev: GainNode;
  musicEcho: GainNode;
  stingerBus: GainNode;
  sfxBus: GainNode;
  sfxVol: GainNode;
  voiceBus: GainNode;
  voiceVol: GainNode;
  ambVol: GainNode;
}

type WebkitWindow = { webkitAudioContext?: typeof AudioContext };

/**
 * Procedural, adaptive audio for Driftlings Reignited. Everything is synthesized
 * with the Web Audio API: no assets. Safe to call any method before `init()`
 * (calls are no-ops, but world / intensity / volume state is remembered).
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private g: Graph | null = null;
  private synth: Synth | null = null;
  private initPromise: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  private world: WorldName | null = null;
  private current: WorldPlayer | null = null;
  private players: WorldPlayer[] = [];
  private intensity: Intensity = { danger: 0, progress: 0, timeLeft: 1, speed: 1, paused: false };
  private volumes: Volumes = { master: 0.8, music: 0.7, sfx: 0.9, voice: 0.8, ambience: 0.7 };
  /** Effects placed in the world (positional, HRTF); off: plain stereo, no distance falloff. */
  private spatial = true;
  /** The menus' hover and click sounds. */
  private uiSounds = true;
  private listener: { pos: Vec3; fwd: Vec3; up: Vec3 } | null = null;

  private active = new Map<string, number[]>();
  private lastPlay = new Map<string, number>();
  private voiceEnds: number[] = [];
  private profiles = new Map<number, VoiceProfile>();
  private sfxCore: SfxCore | null = null;
  private stingerCore: StingerCore | null = null;

  /** Create the AudioContext. Call from a user gesture. Idempotent. */
  init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.doInit();
    return this.initPromise;
  }

  /** True once init() has created a context. */
  get ready(): boolean {
    return this.ctx !== null;
  }

  /** The underlying AudioContext (null before init). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  private async doInit(): Promise<void> {
    const Ctor = globalThis.AudioContext ?? (globalThis as unknown as WebkitWindow).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor({ latencyHint: "interactive" });
    this.ctx = ctx;
    this.synth = new Synth(ctx);
    this.g = this.buildGraph(ctx);
    this.applyVolumes(0);
    const synth = this.synth;
    const g = this.g;
    this.sfxCore = { ctx, synth, keyRoot: () => this.keyRoot() };
    this.stingerCore = {
      synth,
      out: g.stingerBus,
      keyRoot: () => this.keyRoot(),
      duck: (amount, seconds) => {
        const now = ctx.currentTime;
        const d = g.duck.gain;
        d.cancelScheduledValues(now);
        d.setValueAtTime(d.value, now);
        d.setTargetAtTime(amount, now, 0.06);
        d.setTargetAtTime(1, now + seconds, 0.7);
      },
    };
    if (this.listener) this.setListener(this.listener.pos, this.listener.fwd, this.listener.up);
    this.applyIntensity(0.01);
    if (this.world) {
      const w = this.world;
      this.world = null;
      this.setWorld(w);
    }
    this.timer = setInterval(() => this.tick(), TICK_MS);
    if (ctx.state === "suspended") {
      // resume() can stay pending forever without a gesture: don't block on it
      await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 300))]);
    }
  }

  private buildGraph(ctx: AudioContext): Graph {
    const gain = (v = 1): GainNode => {
      const n = ctx.createGain();
      n.gain.value = v;
      return n;
    };
    // master chain: glue compressor -> brickwall-ish limiter
    const master = gain(0.8);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.008;
    comp.release.value = 0.25;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.1;
    master.connect(comp).connect(limiter).connect(ctx.destination);

    // shared reverb + echo
    const reverb = ctx.createConvolver();
    reverb.buffer = makeImpulse(ctx);
    const revIn = gain(1);
    const revHP = ctx.createBiquadFilter();
    revHP.type = "highpass";
    revHP.frequency.value = 180;
    revIn.connect(revHP).connect(reverb).connect(gain(0.9)).connect(master);

    const echoIn = gain(1);
    const dl = ctx.createDelay(2);
    const dr = ctx.createDelay(2);
    dl.delayTime.value = 0.39;
    dr.delayTime.value = 0.585;
    const fb = gain(0.32);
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
    merger.connect(master);
    merger.connect(gain(0.3)).connect(revIn);

    // music bus
    const musicIn = gain(1);
    const duck = gain(1);
    const pauseLP = ctx.createBiquadFilter();
    pauseLP.type = "lowpass";
    pauseLP.frequency.value = 20000;
    pauseLP.Q.value = 0.9;
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 0.35;
    const wobbleDepth = gain(0);
    wobble.connect(wobbleDepth).connect(pauseLP.frequency);
    wobble.start();
    const shelf = ctx.createBiquadFilter();
    shelf.type = "highshelf";
    shelf.frequency.value = 3500;
    shelf.gain.value = 0;
    const musicVol = gain(0.7);
    musicIn.connect(duck).connect(pauseLP).connect(shelf).connect(musicVol);

    // fast-forward shimmer: a gentle chorus blended in
    const chorus = ctx.createDelay(0.1);
    chorus.delayTime.value = 0.014;
    const cl = ctx.createOscillator();
    cl.frequency.value = 0.9;
    const cd = gain(0.0035);
    cl.connect(cd).connect(chorus.delayTime);
    cl.start();
    const chorusWet = gain(0);
    shelf.connect(chorus).connect(chorusWet).connect(musicVol);

    const stingerBus = gain(0.9);
    stingerBus.connect(musicVol);

    musicVol.connect(master);
    const musicRev = gain(0.35);
    musicVol.connect(musicRev).connect(revIn);
    const musicEcho = gain(0.1);
    musicVol.connect(musicEcho).connect(echoIn);

    // sfx + voices
    const sfxBus = gain(1);
    const sfxVol = gain(0.9);
    sfxBus.connect(sfxVol).connect(master);
    sfxVol.connect(gain(0.22)).connect(revIn);
    const voiceBus = gain(1);
    const voiceVol = gain(0.8);
    voiceBus.connect(voiceVol).connect(master);
    // ambience: the worlds' beds, beside the music (not ducked or filtered with it)
    const ambVol = gain(0.6);
    ambVol.connect(master);
    ambVol.connect(gain(0.2)).connect(revIn);
    voiceVol.connect(gain(0.16)).connect(revIn);

    return { master, musicIn, duck, pauseLP, wobbleDepth, shelf, chorusWet, musicVol, musicRev, musicEcho, stingerBus, sfxBus, sfxVol, voiceBus, voiceVol, ambVol };
  }

  private keyRoot(): number {
    const w = this.current?.style ?? worldStyle(this.world ?? "meadow");
    return w.root;
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const hidden = typeof document !== "undefined" && document.hidden;
    const until = ctx.currentTime + (hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD);
    for (const p of this.players) p.tick(until);
    if (this.players.some((p) => p.dead)) this.players = this.players.filter((p) => !p.dead);
  }

  // ------------------------------------------------------------------ music

  /** Crossfade to the given world's music. */
  setWorld(world: WorldName): void {
    if (world === this.world) return;
    this.world = world;
    const ctx = this.ctx;
    const g = this.g;
    const synth = this.synth;
    if (!ctx || !g || !synth) return;
    const style = worldStyle(world);
    const now = ctx.currentTime;
    const hadMusic = this.current !== null;
    if (this.current) this.current.fadeOut(CROSSFADE);
    const player = new WorldPlayer(ctx, synth, style, g.musicIn, g.ambVol, now + 0.08, this.stemTargets(), hadMusic ? CROSSFADE : 1.2);
    this.current = player;
    this.players.push(player);
    g.musicRev.gain.setTargetAtTime(style.reverb, now, CROSSFADE / 3);
    g.musicEcho.gain.setTargetAtTime(style.echo, now, CROSSFADE / 3);
    this.tick();
  }

  /** Adaptive music controls; call whenever game state changes (cheap). */
  setIntensity(s: Intensity): void {
    const prevPaused = this.intensity.paused;
    const prevSpeed = this.intensity.speed;
    this.intensity = {
      danger: clamp01(s.danger),
      progress: clamp01(s.progress),
      timeLeft: clamp01(s.timeLeft),
      speed: Number.isFinite(s.speed) ? s.speed : 1,
      paused: !!s.paused,
    };
    const snappy = prevPaused !== this.intensity.paused || prevSpeed !== this.intensity.speed;
    this.applyIntensity(snappy ? 0.12 : 0.8);
  }

  private stemTargets(): StemTargets {
    const i = this.intensity;
    const lowTime = i.timeLeft < 0.25 ? (0.25 - i.timeLeft) / 0.25 : 0;
    const tension = clamp(smoothstep(0.08, 0.8, i.danger) * 0.9 + lowTime * 0.75, 0, 1);
    const triumph = smoothstep(0.45, 1, i.progress);
    const t: StemTargets = {
      base: 1,
      rhythm: i.paused ? 0.12 : 1 - tension * 0.15,
      melody: i.paused ? 0.6 : 1 - tension * 0.35,
      tension,
      triumph: i.paused ? triumph * 0.5 : triumph,
    };
    for (const s of STEMS) t[s] = clamp01(t[s]);
    return t;
  }

  private applyIntensity(tau: number): void {
    const ctx = this.ctx;
    const g = this.g;
    if (!ctx || !g) return;
    const now = ctx.currentTime;
    const targets = this.stemTargets();
    for (const p of this.players) if (p === this.current) p.setTargets(targets, tau);
    const i = this.intensity;
    // "underwater" pause filter
    g.pauseLP.frequency.setTargetAtTime(i.paused ? 620 : 20000, now, i.paused ? 0.15 : 0.35);
    g.wobbleDepth.gain.setTargetAtTime(i.paused ? 140 : 0, now, 0.3);
    g.pauseLP.Q.setTargetAtTime(i.paused ? 3 : 0.7, now, 0.2);
    // fast-forward shimmer (tempo stays the same)
    const ff = i.paused ? 0 : clamp((i.speed - 1) / 3, 0, 1);
    g.chorusWet.gain.setTargetAtTime(ff > 0 ? 0.28 + ff * 0.22 : 0, now, 0.25);
    g.shelf.gain.setTargetAtTime(ff > 0 ? 2 + ff * 2.5 : 0, now, 0.25);
  }

  // ------------------------------------------------------------------ sfx

  private throttleOk(key: string, max: number, gap: number, now: number): boolean {
    const last = this.lastPlay.get(key) ?? -Infinity;
    if (now - last < gap) return false;
    const ends = (this.active.get(key) ?? []).filter((e) => e > now);
    this.active.set(key, ends);
    return ends.length < max;
  }

  private register(key: string, now: number, dur: number): void {
    this.lastPlay.set(key, now);
    const ends = this.active.get(key) ?? [];
    ends.push(now + dur);
    this.active.set(key, ends);
  }

  private spatialOut(bus: AudioNode, pos: Vec3 | undefined, cheap: boolean): AudioNode {
    const ctx = this.ctx as AudioContext;
    if (!pos || !this.spatial) return bus;
    const p = ctx.createPanner();
    p.panningModel = cheap ? "equalpower" : "HRTF";
    p.distanceModel = "inverse";
    p.refDistance = 6;
    p.maxDistance = 250;
    p.rolloffFactor = 0.9;
    p.positionX.value = pos[0];
    p.positionY.value = pos[1];
    p.positionZ.value = pos[2];
    p.connect(bus);
    return p;
  }

  /** Play a one-shot sound effect. */
  sfx(name: SfxName, opts: SfxOptions = {}): void {
    const ctx = this.ctx;
    const g = this.g;
    const core = this.sfxCore;
    if (!ctx || !g || !core || ctx.state !== "running") return;
    const recipe = RECIPES[name];
    if (!recipe) return;
    if (!this.uiSounds && (name === "uiHover" || name === "uiClick")) return;
    const now = ctx.currentTime;
    const th = THROTTLE[name] ?? THROTTLE.default;
    if (!this.throttleOk(name, th.max, th.gap, now)) return;
    const vol = Math.max(0, opts.volume ?? 1);
    if (vol <= 0) return;
    const pitch = opts.pitch !== undefined && Number.isFinite(opts.pitch) && opts.pitch > 0 ? opts.pitch : 1;
    // exitSaved accepts a combo count too: keep the multiplier sane for the rest
    const p = name === "exitSaved" && pitch >= 3 ? 1 : clamp(pitch, 0.25, 4);
    const out = ctx.createGain();
    out.gain.value = vol;
    out.connect(this.spatialOut(g.sfxBus, opts.pos, name === "step" || name === "tally"));
    const dur = recipe(out, now + 0.005, p, core, opts.pitch);
    this.register(name, now, dur);
  }

  /** Cute driftling voice blip. */
  voice(kind: VoiceKind, opts: VoiceOptions = {}): void {
    const ctx = this.ctx;
    const g = this.g;
    const synth = this.synth;
    if (!ctx || !g || !synth || ctx.state !== "running") return;
    const now = ctx.currentTime;
    this.voiceEnds = this.voiceEnds.filter((e) => e > now);
    if (this.voiceEnds.length >= MAX_VOICES) return;
    if (!this.throttleOk("voice:" + kind, 3, 0.06, now)) return;
    const seed = opts.seed ?? Math.floor(Math.random() * 1e9);
    let prof = this.profiles.get(seed);
    if (!prof) {
      prof = voiceProfile(seed);
      if (this.profiles.size > 512) this.profiles.clear();
      this.profiles.set(seed, prof);
    }
    const out = this.spatialOut(g.voiceBus, opts.pos, false);
    const dur = speak(synth, out, now + 0.005, kind, prof);
    this.register("voice:" + kind, now, dur);
    this.voiceEnds.push(now + dur);
  }

  /** Musical stinger (in the current world's key). */
  stinger(kind: StingerKind, level?: number): void {
    const ctx = this.ctx;
    const core = this.stingerCore;
    if (!ctx || !core || ctx.state !== "running") return;
    const key = "stinger:" + kind;
    if (!this.throttleOk(key, 2, kind === "combo" ? 0.05 : 0.15, ctx.currentTime)) return;
    this.register(key, ctx.currentTime, kind === "combo" ? 0.4 : 1.5);
    playStinger(core, kind, ctx.currentTime + 0.01, level ?? 1);
  }

  // ------------------------------------------------------------------ listener / mix

  setListener(pos: Vec3, forward: Vec3, up: Vec3): void {
    this.listener = { pos: [...pos], fwd: [...forward], up: [...up] };
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const now = ctx.currentTime;
    if (l.positionX) {
      const set = (p: AudioParam, v: number): void => {
        if (Number.isFinite(v)) p.setTargetAtTime(v, now, 0.02);
      };
      set(l.positionX, pos[0]);
      set(l.positionY, pos[1]);
      set(l.positionZ, pos[2]);
      set(l.forwardX, forward[0]);
      set(l.forwardY, forward[1]);
      set(l.forwardZ, forward[2]);
      set(l.upX, up[0]);
      set(l.upY, up[1]);
      set(l.upZ, up[2]);
    } else {
      // older Firefox / Safari
      l.setPosition(pos[0], pos[1], pos[2]);
      l.setOrientation(forward[0], forward[1], forward[2], up[0], up[1], up[2]);
    }
  }

  setVolumes(v: Partial<Volumes>): void {
    for (const k of ["master", "music", "sfx", "voice", "ambience"] as const) {
      const x = v[k];
      if (x !== undefined && Number.isFinite(x)) this.volumes[k] = clamp(x, 0, 1.5);
    }
    this.applyVolumes(0.05);
  }

  /** Sound options: positional effects (`spatial`), the menus' hover and click (`uiSounds`). */
  setOptions(o: { spatial?: boolean; uiSounds?: boolean }): void {
    if (o.spatial !== undefined) this.spatial = o.spatial;
    if (o.uiSounds !== undefined) this.uiSounds = o.uiSounds;
  }

  getVolumes(): Volumes {
    return { ...this.volumes };
  }

  private applyVolumes(tau: number): void {
    const ctx = this.ctx;
    const g = this.g;
    if (!ctx || !g) return;
    const now = ctx.currentTime;
    // perceptual-ish curve
    const c = (x: number): number => x * x;
    const set = (p: AudioParam, v: number): void => {
      if (tau <= 0) p.value = v;
      else p.setTargetAtTime(v, now, tau);
    };
    set(g.master.gain, c(this.volumes.master) * 1.1);
    set(g.musicVol.gain, c(this.volumes.music) * 1.1);
    set(g.sfxVol.gain, c(this.volumes.sfx) * 1.05);
    set(g.voiceVol.gain, c(this.volumes.voice) * 1.1);
    set(g.ambVol.gain, c(this.volumes.ambience) * 1.2);
  }

  suspend(): void {
    void this.ctx?.suspend().catch(() => undefined);
  }

  resume(): void {
    void this.ctx?.resume().catch(() => undefined);
  }

  /** Tear everything down (e.g. on hot reload). */
  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.g = null;
    this.synth = null;
    this.players = [];
    this.current = null;
    this.initPromise = null;
    // this.world is kept so a later init() resumes the same music
  }
}
