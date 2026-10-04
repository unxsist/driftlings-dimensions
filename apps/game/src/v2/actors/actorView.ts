/**
 * What the Driftling renderer (SimDriftlings) reads from a simulation: per-Driftling world
 * positions (Q10), a heading, an animation state and a few flags. PathView fills it from the
 * path sim each tick.
 */

/** Animation states the renderer knows how to draw. */
export const enum ActorState {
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
  /** Riding an updraft up, kite aloft. */
  SOAR = 11,
  /** Warping between teleport runes (`timer`: ticks left of the warp). */
  WARP = 12,
  // Coral Cove (numbered apart, so another world's new states can't take the same numbers).
  /** Paddling a raft across water. */
  PADDLE = 20,
  /** Washed back by the rising tide, bobbing on the water. */
  WASH = 21,
  /** Waiting on the shore for the tide to go out. */
  WAIT = 22,
}

/** Gear flags shown on a Driftling. */
export const ACTOR_CLIMBER = 1;
export const ACTOR_FLOATER = 2;
/** Drifting down from the portal in a bubble. */
export const ACTOR_BUBBLE = 4;
export const ACTOR_LANTERN = 8;
/** Carrying a kite. */
export const ACTOR_KITE = 16;
/** Carrying a prism to a prism spot. */
export const ACTOR_PRISM = 32;
/** Carrying a raft (Coral Cove). */
export const ACTOR_RAFT = 64;
/** `count` value of a BLOCK actor that is a guide holding a signpost. */
export const SIGNPOST = -1;

export interface ActorArrays {
  n: number;
  x: Int32Array; y: Int32Array; z: Int32Array;
  /** 0..4095, 0 = +Z, 1024 = +X. */
  heading: Int16Array; face: Int16Array;
  state: Uint8Array; flags: Uint8Array; fuse: Int16Array; count: Int16Array; timer: Int32Array;
  speed: Uint8Array; pause: Int16Array; fallStart: Int32Array;
  /** 1: walking up to the lip of a drop that would be the end of it (no umbrella): it wobbles. */
  fear: Uint8Array;
  /** How each one meets the world (`Footing` in actors/footing.ts): the air, the ground, a deck… */
  ground?: Uint8Array;
  /** The water's height round each one that's in it (world units; NaN: not in water). */
  water?: Float32Array;
}

export interface ActorView {
  lem: ActorArrays;
  stats: { spawned: number };
  tick: number;
}
