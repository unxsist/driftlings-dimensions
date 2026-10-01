/**
 * The path sim: driftlings walk authored path lines (a graph of edges between nodes) instead of
 * roaming the terrain. The terrain is scenery; what matters is which edges are open, which
 * way each junction sends people, and what skills the driftlings carry.
 *
 * All positions are Q10 fixed point: 1024 = one driftling height (one world unit).
 */
export type QVec = [number, number, number];

export const SKILLS = ["guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern"] as const;
export type Skill = (typeof SKILLS)[number];

/**
 * What an edge is:
 * - walk: a path (always open).
 * - bridge / tunnel / dig / blast: closed until a builder / basher / digger opens it, or a
 *   bomb goes off near it; then open for everyone.
 * - drop: an edge over a cliff. Anyone may take it; a floater drifts down, anyone else falls
 *   (and splats if it's high).
 * - climb: up a wall; only climbers take it.
 * - lift: up a column of floating light. Open to all if a float stone powers it (`stone`),
 *   otherwise only for driftlings carrying a wisp.
 * - spirit: a spirit-glass bridge, faint and unwalkable until a driftling carrying a lantern
 *   walks onto it; then it stays solid for everyone (Mushroom Forest).
 * - bounce: a springy mushroom that throws anyone up to a higher ledge (one way).
 * - cart: a mine-cart ride along rails — quick, one way (Crystal Caverns).
 * - gust: a wind current across a gap; driftlings with an umbrella glide over it, the rest
 *   won't step off (one way; Cloud Sea).
 * - crumble: an old path over a gap that holds `crossings` driftlings (default 3); each one
 *   stepping on uses one up, and when none are left it falls away behind the last.
 * - gate: a garden gate, open only while a driftling stands guide on its switch (`pad`).
 */
export type EdgeKind = "walk" | "bridge" | "tunnel" | "dig" | "blast" | "drop" | "climb" | "lift" | "spirit" | "bounce" | "cart" | "gust" | "crumble" | "gate";

/** How hard (or hidden) a stretch of path is: scoring rewards the brave routes. */
export type Route = "easy" | "hard" | "secret";

export interface PathNode {
  pos: QVec;
  /** Reaching this node brings a driftling home. */
  exit?: boolean;
  /** A switch: a guide standing here holds its gates open. */
  pad?: boolean;
}

export interface PathEdge {
  a: number;
  b: number;
  kind: EdgeKind;
  /** Sample points from a to b (Q), about a quarter unit apart. */
  pts: QVec[];
  /** Cumulative length at each sample (Q); the last is the edge's length. */
  cum: number[];
  /** Walkers only go a → b (drops, digs, lifts, climbs are one-way). */
  oneWay?: boolean;
  route?: Route;
  /** A lift powered by a float stone (anyone floats up); otherwise it needs a wisp. */
  stone?: boolean;
  /** A drop's height (Q): above SPLAT_HEIGHT it's deadly without an umbrella. */
  drop?: number;
  /** A crumbling path: how many driftlings it holds before it falls away (default 3). */
  crossings?: number;
  /** A gate: the node of the switch that holds it open. */
  pad?: number;
}

/** Something to pick up on the way (the first driftling past collects it). */
export interface Collectible {
  edge: number;
  s: number;
}

export interface PathLevel {
  id: string;
  name: string;
  hint?: string;
  nodes: PathNode[];
  edges: PathEdge[];
  /**
   * Which way a junction sends people by default: for each node, a map from the edge they
   * arrive on to the edge they leave by. Missing: the straightest way on.
   */
  defaults: Record<number, Record<number, number>>;
  /** The entrance node and the edge the driftlings set off along. */
  entrance: { node: number; edge: number };
  collectibles?: Collectible[];
  driftlings: number;
  saveQuota: number;
  /** Saves for the perfect bonus (default: all). */
  perfect?: number;
  /** Ticks between releases at the default release rate. */
  releaseInterval: number;
  skills: Partial<Record<Skill, number>>;
  timeLimit: number;
  parTime: number;
  /** Score thresholds for 2 and 3 stars (1 star = quota met). */
  stars: [number, number];
}

export const enum LState {
  /** Drifting down from the portal in a bubble. */
  ARRIVE = 0,
  WALK = 1,
  GUIDE = 2,
  BUILD = 3,
  BASH = 4,
  DIG = 5,
  FALL = 6,
  FLOAT = 7,
  LIFT = 8,
  CLIMB = 9,
  EXITING = 10,
  SAVED = 11,
  DEAD = 12,
  /** Thrown up by a bounce mushroom. */
  BOUNCE = 13,
  /** Riding a mine cart. */
  RIDE = 14,
  /** Gliding on a gust under an umbrella. */
  GLIDE = 15,
}

export const enum Cause {
  NONE = 0,
  SPLAT = 1,
  EXPLODED = 2,
  DROWNED = 3,
}

/** The kit a driftling carries until it reaches the link it opens. */
export const enum Kit {
  NONE = 0,
  BUILDER = 1,
  BASHER = 2,
  DIGGER = 3,
}

export type Input =
  | { tick: number; kind: "assign"; driftling: number; skill: Skill }
  /** Point a guide along one of its junction's edges. */
  | { tick: number; kind: "point"; driftling: number; edge: number }
  /** Let a guide go: it rejoins the crowd along the way it points. */
  | { tick: number; kind: "release"; driftling: number }
  /** Plant a signpost at junction `node` pointing along `edge` (or point the guide there). */
  | { tick: number; kind: "post"; node: number; edge: number }
  /** Pull up a waiting signpost, or let go of the guide standing at `node`. */
  | { tick: number; kind: "unpost"; node: number }
  /** Release rate, 1 (slowest) … 99 (fastest). */
  | { tick: number; kind: "rate"; rate: number }
  | { tick: number; kind: "nuke" };

export type SimEvent =
  | { t: "spawn"; id: number }
  | { t: "land"; id: number }
  | { t: "saved"; id: number; tick: number }
  | { t: "death"; id: number; cause: Cause }
  | { t: "assign"; id: number; skill: Skill }
  | { t: "guide"; id: number; node: number; edge: number }
  | { t: "release"; id: number }
  | { t: "post"; node: number; edge: number }
  | { t: "unpost"; node: number }
  | { t: "turn"; id: number }
  /** Work on a link: `k` of `n` steps done at `pos` (the renderer lays a plank, carves…). */
  | { t: "work"; id: number; edge: number; kind: EdgeKind; k: number; n: number; pos: QVec }
  | { t: "open"; edge: number; by: number }
  | { t: "explode"; id: number; pos: QVec; opened: number[] }
  | { t: "collect"; id: number; k: number }
  | { t: "float"; id: number }
  | { t: "lift"; id: number; stone: boolean }
  | { t: "bounce"; id: number }
  | { t: "ride"; id: number; edge: number }
  | { t: "glide"; id: number }
  /** A lantern lit a spirit bridge. */
  | { t: "lit"; edge: number; by: number }
  /** Someone stepped onto a crumbling path: `left` crossings remain (0: it's done for). */
  | { t: "crack"; edge: number; by: number; left: number }
  /** A crumbling path fell away (its last walker stepped off). */
  | { t: "crumble"; edge: number }
  /** A gate swung open or shut (a guide stepped onto or off its switch). */
  | { t: "gate"; edge: number; open: boolean };
