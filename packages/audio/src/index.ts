export { AudioEngine } from "./engine";
export {
  WORLDS,
  SFX_NAMES,
  VOICE_KINDS,
  STINGER_KINDS,
  type WorldName,
  type SfxName,
  type VoiceKind,
  type StingerKind,
  type Intensity,
  type SfxOptions,
  type VoiceOptions,
  type Volumes,
  type Vec3,
} from "./types";

/** Pitch multiplier for the n-th consecutive save (1 = first), for `sfx("exitSaved", { pitch })`. */
export function comboPitch(combo: number): number {
  const steps = [0, 2, 4, 7, 9];
  const n = Math.max(0, Math.floor(combo) - 1);
  const semis = 12 * Math.floor(n / 5) + (steps[n % 5] ?? 0);
  return Math.pow(2, Math.min(semis, 24) / 12);
}
