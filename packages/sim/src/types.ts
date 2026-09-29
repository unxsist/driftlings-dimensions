import type { Dir } from "./dirs";

export const SKILLS = [
  "climber",
  "floater",
  "bomber",
  "blocker",
  "builder",
  "basher",
  "digger",
  "turner",
  "shifter",
  "gravitator",
] as const;
export type Skill = (typeof SKILLS)[number];

export const enum LState {
  WALK = 0,
  FALL = 1,
  CLIMB = 2,
  BLOCK = 3,
  BUILD = 4,
  BASH = 5,
  DIG = 6,
  SHRUG = 7,
  EXITING = 8,
  SAVED = 9,
  DEAD = 10,
}

export const enum DeathCause {
  NONE = 0,
  SPLAT = 1,
  FELL_OUT = 2,
  EXPLODED = 3,
  WATER = 4,
  LAVA = 5,
  CRUSHED = 6,
  EATEN = 7,
}

export type Pos = [number, number, number];

export interface Entrance {
  pos: Pos;
  facing: Dir;
  gravity?: Dir;
  phase?: 0 | 1;
}

export interface Exit {
  pos: Pos;
  /** Undefined = exists in both phases. */
  phase?: 0 | 1;
  /** Secret exits unlock hidden constellation nodes. */
  secret?: boolean;
}

/** A Monument Valley joint: while the camera snap equals `snap`, walking `dir` off `from` lands on `to`. */
export interface PerspectiveLink {
  snap: number;
  from: Pos;
  dir: Dir;
  to: Pos;
}

export type HazardKind = "water" | "lava" | "gravityPad" | "phaseGate" | "teleporter" | "collectible" | "golden" | "conveyor" | "creature";

export interface Hazard {
  kind: HazardKind;
  pos: Pos;
  /** gravityPad: new gravity. teleporter: pair id. */
  dir?: Dir;
  pair?: number;
  /** Teleporter receivers only receive, so lemmings don't ping-pong. */
  receiver?: boolean;
  /** Axis-aligned box size for area hazards (water/lava), default 1x1x1. */
  size?: Pos;
  /** Water/lava rises one voxel every `rise` ticks, up to `riseMax` extra voxels. */
  rise?: number;
  riseMax?: number;
}

/** Scripted mid-level events: the level changes while you play. */
export type WorldEvent =
  | { tick: number; kind: "rotate"; gravity: Dir; label?: string }
  | { tick: number; kind: "collapse"; phase: 0 | 1; label?: string }
  | { tick: number; kind: "bridge"; from: Pos; to: Pos; mat: number; label?: string };

export type TimeOfDay = "dawn" | "noon" | "golden" | "dusk" | "night";

export interface Level {
  id: string;
  name: string;
  hint?: string;
  size: Pos;
  mat: Uint8Array;
  phase?: Uint8Array;
  entrances: Entrance[];
  exits: Exit[];
  lemmings: number;
  saveQuota: number;
  /** Ticks between spawns (60 ticks = 1 s). */
  releaseInterval: number;
  skills: Partial<Record<Skill, number>>;
  timeLimit: number;
  parTime: number;
  links?: PerspectiveLink[];
  hazards?: Hazard[];
  events?: WorldEvent[];
  /** Spawn indices of VIP golden lemmings: losing one fails the level, saving one is worth a bonus. */
  vips?: number[];
  seed?: number;
  /** Presentation only (never read by the sim). */
  world?: string;
  tod?: TimeOfDay;
}

export type Input =
  | { tick: number; kind: "assign"; lemming: number; skill: Skill; param?: number }
  | { tick: number; kind: "nuke" }
  | { tick: number; kind: "snap"; snap: number };

export type SimEvent =
  | { t: "spawn"; id: number }
  | { t: "saved"; id: number; tick: number; secret: boolean }
  | { t: "death"; id: number; cause: DeathCause }
  | { t: "assign"; id: number; skill: Skill }
  | { t: "explode"; id: number; pos: Pos }
  | { t: "brick"; id: number; pos: Pos }
  | { t: "carve"; id: number; pos: Pos }
  | { t: "land"; id: number; height: number }
  | { t: "turn"; id: number }
  | { t: "shift"; id: number; phase: number }
  | { t: "gravity"; id: number; gravity: Dir }
  | { t: "link"; id: number }
  | { t: "teleport"; id: number }
  | { t: "collect"; id: number; hazard: number; golden: boolean }
  | { t: "world"; index: number }
  | { t: "crumble"; pos: Pos }
  | { t: "creature"; hazard: number; awake: boolean }
  | { t: "eaten"; id: number; hazard: number };
