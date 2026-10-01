import type { EdgeKind, Route, Skill } from "@driftlings/pathsim";
import type { PlanStep } from "./plan";

/**
 * A level, as we write it (`levels/*.level.json5`). Everything in world units (1 = one
 * driftling height); x runs east, z runs south, `h` is height above the world's base.
 *
 *   nodes:   named points on the paths (junctions, ends, cliff lips, landings, exits)
 *   edges:   paths between nodes, bending through `via` points; links are edges with a kind
 *   defaults: which way each junction sends people when nobody guides them
 *
 * The generator grows islands around the paths (a cliff wherever tiers meet), carves chasms
 * under bridges, piles rock over tunnels, hollows caves under dig floors, and dresses it all.
 */
export interface LevelSpec {
  id: string;
  name: string;
  world: "meadow" | "crystal" | "cloud" | "mushroom";
  hint?: string;
  driftlings: number;
  quota: number;
  /** Saves for the perfect bonus (default: all). */
  perfect?: number;
  /** Seconds between releases at the default rate. */
  release: number;
  /** Seconds: a safety net only (the game is cozy: time never fails you). The level runs at
   * least ten minutes and four times par whatever this says. */
  time: number;
  par: number;
  /** Score for two and three stars. */
  stars: [number, number];
  skills: Partial<Record<Skill, number>>;
  nodes: Record<string, NodeSpec>;
  edges: EdgeSpec[];
  /** At junction `node`: arriving from `from` (a node or edge name), go on to `to`. */
  defaults?: { node: string; from: string; to: string }[];
  collectibles?: { edge: string; at: number }[];
  /** Extra land (meadows, glades) where there's no path: `at`, radius, height. */
  lands?: { at: [number, number]; r: number; h: number }[];
  /** Brooks: a line of points; they carve a channel, and spill off the island as waterfalls. */
  brooks?: [number, number][][];
  decor?: DecorSpec;
  /** A reference way to play it (tests, demos): see PlanStep. */
  solution?: PlanStep[];
}

export interface NodeSpec {
  at: [number, number];
  h: number;
  /** The portal hangs above this node; driftlings drift down onto it. */
  entrance?: boolean;
  exit?: boolean;
  /** A lantern post (junctions get one automatically). */
  lantern?: boolean;
  /** Out in the open sky (the end of a fall off the island): no land here. */
  void?: boolean;
  /** A switch stone: a guide standing here holds the gates that name it open. */
  switch?: boolean;
}

export interface EdgeSpec {
  /** Optional name (for defaults and collectibles when two nodes share several edges). */
  name?: string;
  from: string;
  to: string;
  kind?: EdgeKind;
  /** Bends: [x, z] or [x, z, h] (height defaults to a smooth blend of the ends). */
  via?: ([number, number] | [number, number, number])[];
  /** Path width (walkable look), default 1.6. */
  width?: number;
  /** Land either side of the path, default 3.5. */
  margin?: number;
  route?: Route;
  /** Lifts: powered by a float stone (anyone floats up) rather than needing a wisp. */
  stone?: boolean;
  /** Paths through the inside of the island (under a dig floor, through a hill). */
  cave?: boolean;
  /** Walk edges over a brook: a little plank bridge. */
  deck?: boolean;
  /** Crumbling paths: how many driftlings it holds before it falls away (default 3). */
  crossings?: number;
  /** Gates: the switch node that holds it open. */
  pad?: string;
}

export interface DecorSpec {
  /** Roughly how many trees (default: by island size). */
  trees?: number;
  /** Mushroom clusters. */
  mushrooms?: number;
  /** Specific big trees: [x, z, height]. */
  bigTrees?: [number, number, number][];
  /** Time of day 0 (dusk) … 1 (noon). */
  tod?: number;
}

/** The world's base height (y of h = 0). */
export const BASE_Y = 14;

export const DEFAULT_WIDTH = 1.6;
export const DEFAULT_MARGIN = 5.5;
