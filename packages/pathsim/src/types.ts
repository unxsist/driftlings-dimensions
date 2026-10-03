/**
 * The path sim: driftlings walk authored path lines (a graph of edges between nodes) instead of
 * roaming the terrain. The terrain is scenery; what matters is which edges are open, which
 * way each junction sends people, and what skills the driftlings carry.
 *
 * All positions are Q10 fixed point: 1024 = one driftling height (one world unit).
 */
export type QVec = [number, number, number];

/** Every skill, in a fixed order: replays store a skill as its index here, so only ever append. */
export const SKILLS = ["guide", "builder", "basher", "digger", "floater", "climber", "bomber", "wisp", "lantern", "prism", "kite",
  // Coral Cove.
  "raft",
] as const;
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
 * - door: a crystal door, open only while the light point that powers it (`power`) is lit.
 * - rune: a pair of teleport runes. Anyone may step on; the walker warps across in a fixed
 *   48 ticks. Two-way unless `oneWay`; with `power`, it only works while that point is lit.
 * - updraft: a rising column of wind; only kite-bearers ride it up (one way; Cloud Sea).
 * - tide: a low path across a sandbar that floods and drains on a fixed cycle (`tide`). Dry, anyone
 *   walks it. Flooded, walkers wait at the shore until it drains, then file across one after
 *   another while there's time (the rest wait on); anyone out on the sand when it floods is washed
 *   back to the shore it stepped on from (whichever way it's heading by then); a raft-bearer
 *   paddles across, even one handed its raft while being washed back (Coral Cove).
 * - lagoon: water all the time; only raft-bearers paddle across (two-way; Coral Cove).
 *
 * A lift with `power` is open to everyone while its light point is lit (and needs a wisp
 * otherwise).
 */
export type EdgeKind = "walk" | "bridge" | "tunnel" | "dig" | "blast" | "drop" | "climb" | "lift" | "spirit" | "bounce" | "cart" | "gust" | "crumble" | "gate" | "door" | "rune" | "updraft"
  // Coral Cove.
  | "tide" | "lagoon";

/** Every edge kind, in a fixed order (fingerprints store a kind as its index here: only append). */
export const EDGE_KINDS: readonly EdgeKind[] = ["walk", "bridge", "tunnel", "dig", "blast", "drop", "climb", "lift", "spirit", "bounce", "cart", "gust", "crumble", "gate", "door", "rune", "updraft",
  // Coral Cove.
  "tide", "lagoon",
];

/** How hard (or hidden) a stretch of path is: scoring rewards the brave routes. */
export type Route = "easy" | "hard" | "secret";

export interface PathNode {
  pos: QVec;
  /** Reaching this node brings a driftling home. */
  exit?: boolean;
  /** A switch: a guide standing here holds its gates open. */
  pad?: boolean;
  /** A prism spot: a driftling carrying a prism sets it down here. */
  facet?: boolean;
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
  /** Doors, lifts and runes: the light point (index into `PathLevel.light.points`) powering it. */
  power?: number;
  /** A tide crossing: when its sandbar is dry and when it's under water (see `TideCycle`). */
  tide?: TideCycle;
}

/**
 * A tide crossing's cycle, in ticks. At tick t it is `(t + phase) mod period` ticks into its
 * cycle: dry for the first `dry` ticks, then under water for the rest (so `phase` 0 starts dry,
 * the moment the water last went out).
 */
export interface TideCycle {
  period: number;
  dry: number;
  phase: number;
}

/**
 * Light (Crystal Caverns): beams run along lanes between light points, from the sources. At a
 * point without a prism, light carries straight on (along `through`) or stops; at a point with
 * a prism it splits along every other lane. Lit points power doors, lifts and runes.
 */
export interface LightGraph {
  /** Where each light point stands (Q). */
  points: QVec[];
  /** The path node each point stands on (a prism spot can hold a prism), or -1 for a beacon. */
  node: number[];
  /** Lanes between two points: lane l runs points[lanes[l][0]] ↔ points[lanes[l][1]]. */
  lanes: [number, number][];
  /** The points that shine on their own: they send light along all their lanes. */
  sources: number[];
  /**
   * Where light goes on at a point without a prism. Indexed by beam (a lane with a direction:
   * 2·l for lanes[l][0] → lanes[l][1], 2·l + 1 the other way): the beam it carries on along
   * from the far point (the most straight-on lane within about 60°), or -1 where it stops.
   */
  through: number[];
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
  /** Light beams, prisms and what they power (Crystal Caverns). */
  light?: LightGraph;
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
  /** Riding an updraft up under a kite. */
  SOAR = 16,
  /** Warping between teleport runes (a fixed 48 ticks). */
  WARP = 17,
  // Coral Cove (numbered apart, so another world's new states can't take the same numbers).
  /** Waiting at the shore (the start of a flooded tide crossing) for the water to go out. */
  WAIT = 20,
  /** Washed back along a tide crossing by the rising water, to the shore it set off from. */
  WASH = 21,
  /** Paddling a raft across water (a flooded tide crossing, or a lagoon). */
  PADDLE = 22,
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
  /** A prism, set down at the next prism spot (`facet`) it reaches. */
  PRISM = 4,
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
  | { t: "gate"; edge: number; open: boolean }
  /** A prism was set down at prism spot `node`. */
  | { t: "prism"; node: number; by: number }
  /**
   * The light changed (and once at the start, if anything shines): every beam now lit (2·lane,
   * +1 when it runs from lanes[l][1] to lanes[l][0]) and every lit point, both ascending.
   */
  | { t: "light"; beams: number[]; points: number[] }
  /** A crystal door opened or closed as its light point lit up or went dark. */
  | { t: "door"; edge: number; open: boolean }
  /** A kite-bearer caught an updraft. */
  | { t: "soar"; id: number }
  /** A driftling stepped onto a teleport rune and warps along edge `edge`. */
  | { t: "warp"; id: number; edge: number }
  // Coral Cove.
  /** The tide came in over (`high`) or went out from a tide crossing. */
  | { t: "tide"; edge: number; high: boolean }
  /** A driftling stopped at the shore of a tide crossing: under water, or others still queueing there. */
  | { t: "wait"; id: number; edge: number }
  /** The rising tide caught a driftling out on a crossing: it's washed back to the shore. */
  | { t: "wash"; id: number; edge: number }
  /** A raft-bearer pushed off across water. */
  | { t: "paddle"; id: number; edge: number }
  /** Out of the water onto dry land again (a raft beached, or washed up on the shore). */
  | { t: "ashore"; id: number; edge: number };
