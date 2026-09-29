import type { BodyDef, BodyHit } from "./bodies";

/** All positions are Q10 fixed point: 1024 = one lemming height (one world unit). */
export type QVec = [number, number, number];

export const SKILLS = ["climber", "floater", "bomber", "blocker", "builder", "basher", "digger", "turner", "lantern"] as const;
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

export const enum Cause {
  NONE = 0,
  SPLAT = 1,
  FELL_OUT = 2,
  EXPLODED = 3,
  DROWNED = 4,
  CRUSHED = 5,
}

export interface Entrance {
  pos: QVec;
  /** 0..4095, 0 = +Z, 1024 = +X. */
  heading: number;
}

export interface Exit {
  pos: QVec;
  radius: number;
}

/** A stretch of water: capsule around segment a→b in XZ, deadly below `top`. */
export interface Water {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  r: number;
  top: number;
}

export interface Level2 {
  id: string;
  name: string;
  hint?: string;
  entrances: Entrance[];
  exits: Exit[];
  water: Water[];
  lemmings: number;
  saveQuota: number;
  /** Saves needed for three stars (default: every lemming; less when a sacrifice is required). */
  perfect?: number;
  releaseInterval: number;
  skills: Partial<Record<Skill, number>>;
  timeLimit: number;
  parTime: number;
  /** How far lemmings meander either side of their heading (0..4095 units; default 150 ≈ 13°). */
  /** How far (Q, horizontal) an exit draws lemmings straight in; default 6 units. */
  homeReach?: number;
  wander?: number;
  /** Things curious lemmings wander over to and stop to sniff (flower patches, mushrooms…). */
  curiosities?: { pos: QVec; r: number }[];
  /**
   * Gravity stones: a lemming that walks or falls into one's field (a box `half` either side
   * of `pos`) takes the stone's `down` (see Down in gravity.ts) and carries on round the
   * corner — down a cliff face, along the island's underside.
   */
  gravityStones?: { pos: QVec; half: QVec; down: number }[];
  /**
   * Where the way splits: each lemming picks one of `dirs` (headings) as it passes, never
   * doubling back — unless `back` (a spot where they notice danger and turn round).
   * `down`: the gravity frame it guides (walls, ceilings); its `dirs` are headings in that frame.
   */
  forks?: { pos: QVec; r: number; dirs: number[]; back?: boolean; down?: number }[];
  /** A hedgehog that now and then trundles from a to b, turning back anyone it meets. */
  critters?: { a: QVec; b: QVec; every: [number, number]; speed: number }[];
  /** Gusts that push falling and floating lemmings along heading `dir`. */
  gusts?: { every: [number, number]; dir: number; strength: number; length: number };
  /** The level has spirit structures (a second, baked field) that lanterns make solid. */
  spirit?: boolean;
  /** Physics bodies: boulders, logs, falling blocks, seesaws. */
  bodies?: BodyDef[];
}

export type Input =
  | { tick: number; kind: "assign"; lemming: number; skill: Skill; param?: number }
  | { tick: number; kind: "nuke" };

/** Terrain edits, replayed identically by the renderer's mesher worker. Units: cell16 (1 cell = 16). */
export type Brush =
  | { op: "sphere"; x: number; y: number; z: number; r: number; rough: number; smash?: 1 }
  | { op: "plank"; x: number; y: number; z: number; fx: number; fz: number; hl: number; hw: number; hh: number; mat?: number }
  /** An oriented box carved out (a boulder's breach). */
  | { op: "cut"; x: number; y: number; z: number; fx: number; fz: number; hl: number; hw: number; hh: number; smash?: 1 };

export type SimEvent =
  | { t: "spawn"; id: number }
  | { t: "saved"; id: number; tick: number }
  | { t: "death"; id: number; cause: Cause }
  | { t: "assign"; id: number; skill: Skill }
  | { t: "brush"; id: number; brush: Brush }
  | { t: "plank"; id: number; pos: QVec; heading: number; rise: number }
  | { t: "explode"; id: number; pos: QVec }
  | { t: "land"; id: number; height: number }
  | { t: "turn"; id: number }
  | { t: "pop"; id: number }
  | { t: "lantern"; id: number }
  | { t: "sniff"; id: number; at: number }
  | { t: "gust"; on: boolean; dir: number }
  | { t: "critter"; k: number; on: boolean }
  | { t: "body"; hit: BodyHit }
  | { t: "gravity"; id: number; down: number; stone: number };
