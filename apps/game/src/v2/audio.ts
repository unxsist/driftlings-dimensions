/**
 * Audio facade. The procedural engine lives in @driftlings/audio; this wrapper keeps the
 * game resilient (no audio before a user gesture, or if Web Audio is unavailable).
 */
export type Vec3 = [number, number, number];

export interface AudioLike {
  init(): Promise<void>;
  setWorld(w: string): void;
  setIntensity(s: { danger: number; progress: number; timeLeft: number; speed: number; paused: boolean }): void;
  sfx(name: string, opts?: { pos?: Vec3; pitch?: number; volume?: number }): void;
  voice(kind: string, opts?: { pos?: Vec3; seed?: number }): void;
  setListener(pos: Vec3, forward: Vec3, up: Vec3): void;
  setVolumes(v: Partial<{ master: number; music: number; sfx: number; voice: number; ambience: number }>): void;
  setOptions?(o: { spatial?: boolean; uiSounds?: boolean }): void;
  stinger(kind: string, level?: number): void;
  suspend(): void;
  resume(): void;
}

const noop: AudioLike = {
  init: async () => {}, setWorld() {}, setIntensity() {}, sfx() {}, voice() {}, setListener() {}, setVolumes() {}, stinger() {}, suspend() {}, resume() {},
};

export let audio: AudioLike = noop;

export async function initAudio(): Promise<void> {
  if (audio !== noop) return;
  try {
    const mod = (await import("@driftlings/audio")) as unknown as { AudioEngine: new () => AudioLike };
    const eng = new mod.AudioEngine();
    await eng.init();
    audio = eng;
  } catch (e) {
    console.warn("Audio unavailable", e);
  }
}
