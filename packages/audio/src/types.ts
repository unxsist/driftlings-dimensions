export const WORLDS = [
  "meadow",
  "clockwork",
  "mirror",
  "garden",
  "storm",
  "void",
  "title",
  "constellation",
  "crystal",
  "cloud",
  "mushroom",
  "cove",
] as const;
export type WorldName = (typeof WORLDS)[number];

export const SFX_NAMES = [
  "select",
  "assign",
  "uiHover",
  "uiClick",
  "uiBack",
  "spawnDoor",
  "step",
  "land",
  "splatPoof",
  "dig",
  "bash",
  "brick",
  "explodeFuse",
  "explode",
  "exitSaved",
  "collectGem",
  "collectGolden",
  "shift",
  "gravityFlip",
  "perspectiveAlign",
  "teleport",
  "blockerPlant",
  "signpost",
  "rewind",
  "nuke",
  "water",
  "pause",
  "unpause",
  "photo",
  "stamp",
  "tally",
  "worldRotate",
  "tideIn",
  "tideOut",
  "paddle",
  "splash",
  "raft",
] as const;
export type SfxName = (typeof SFX_NAMES)[number];

export const VOICE_KINDS = ["hup", "wheee", "ohno", "yay", "letsgo", "hmm", "yawn"] as const;
export type VoiceKind = (typeof VOICE_KINDS)[number];

export const STINGER_KINDS = ["win", "lose", "star", "combo", "unlock", "secret", "worldEvent"] as const;
export type StingerKind = (typeof STINGER_KINDS)[number];

export type Vec3 = [number, number, number];

export interface Intensity {
  /** 0..1, how close driftlings are to peril */
  danger: number;
  /** 0..1, saved / quota */
  progress: number;
  /** 0..1, fraction of level time remaining */
  timeLeft: number;
  /** 1, 2 or 4 (fast-forward) */
  speed: number;
  paused: boolean;
}

export interface SfxOptions {
  pos?: Vec3;
  /**
   * Frequency multiplier (1 = normal). For `exitSaved` / `tally` / `brick` the
   * result is snapped to the current world's pentatonic scale so rising combos
   * stay musical. An integer >= 3 passed to `exitSaved` is treated as a combo
   * count (each combo step climbs one scale step).
   */
  pitch?: number;
  /** 0..1+ gain multiplier */
  volume?: number;
}

export interface VoiceOptions {
  pos?: Vec3;
  /** Per-driftling seed: gives each driftling a consistent voice pitch/timbre. */
  seed?: number;
}

export interface Volumes {
  master: number;
  music: number;
  sfx: number;
  voice: number;
  /** The world's ambient bed (wind, rain, the cave, the night), apart from the music. */
  ambience: number;
}
