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
 *
 * Format 2 (Gate E, everything optional) adds placed props, weather, an author line, how much
 * automatic scenery to grow, and light: beacons, lanes and prism spots, with doors, lifts and
 * runes powered by light points. `validate()` (validate.ts) checks a spec before it compiles.
 */
export interface LevelSpec {
  /** The spec format: 2 for levels using anything below marked "format 2". Absent: the first. */
  format?: 2;
  id: string;
  name: string;
  world: World;
  hint?: string;
  /** Format 2: who made it, and a line about it (shown in the community hub). */
  meta?: { author?: string; about?: string };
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
  /** Format 2: decor props placed by hand (on top of what the generator grows). */
  props?: PropSpec[];
  /** Format 2: the sky and air. `decor.tod` still works when `weather.tod` isn't given. */
  weather?: WeatherSpec;
  /**
   * Format 2: light points standing free of the paths (crystals, lamps), by name. Beacon
   * names share one namespace with node names: no beacon may be called like a node.
   */
  beacons?: Record<string, { at: [number, number]; h: number }>;
  /**
   * Format 2: light. `sources` shine on their own; `lanes` join two light points (beacon or
   * node names) that a beam can run along. Light carries straight on at a point (within about
   * 60°) or stops; a prism set down at a prism spot (`facet` node) splits it every way.
   */
  light?: { sources: string[]; lanes: [string, string][] };
  /**
   * Format 2: the opening view in play, when the island's middle at the usual angle would hide
   * what matters: `yaw` (radians, as `CameraRig.yaw`; the game's usual is 0.8), `pitch` (radians
   * added to the usual tilt), `zoom` (0 overview … 1 among the Driftlings; usually 0.28) and the
   * `focus` [x, z] it looks at (default: the island's middle). Only how it looks, never how it plays.
   */
  view?: { yaw: number; pitch?: number; zoom: number; focus?: [number, number] };
  /** A reference way to play it (tests, demos): see PlanStep. */
  solution?: PlanStep[];
  /**
   * Format 2: this is a teaching demo (`demos/*.demo.json5`), a tiny island showing one skill
   * or mechanic, played by its `solution` and looped in the intro cards and "How it works".
   */
  demo?: DemoSpec;
}

/** How a teaching demo is shown. */
export interface DemoSpec {
  /** One plain sentence saying what happens, e.g. "A builder lays planks across a gap." */
  caption: string;
  /**
   * The camera, in the game's camera rig terms: `yaw` (radians: 0 looks north from the south,
   * as `CameraRig.yaw`), `pitch` (radians added to the zoom's own pitch, as
   * `CameraRig.pitchBias`), `zoom` (0 overview … 1 down among the Driftlings) and the `focus`
   * point [x, z] it looks at (default: the island's middle).
   */
  cam: { yaw: number; pitch: number; zoom: number; focus?: [number, number] };
  /** Start again from the beginning once everyone is home (replaying the same inputs). */
  loop: boolean;
  /** The tick to hold as a still frame when motion is reduced (default: the middle). */
  poster?: number;
}

export type World = "meadow" | "crystal" | "cloud" | "mushroom"
  // Coral Cove: sunset lagoons, tides and rafts.
  | "cove";

/** A prop from a world's kit, placed by the level's creator. */
export interface PropSpec {
  /** The kit (e.g. "props_meadow") and the part in it (e.g. "fence_post"). */
  kit: string;
  part: string;
  /** Where it stands: x, z. */
  at: [number, number];
  /** Height above the ground there (default 0: standing on it). */
  y?: number;
  /** Turn about the vertical, in degrees (default 0). */
  rot?: number;
  /** Size (default 1). */
  scale?: number;
}

/** The sky and air over a level (each 0 … 1 unless noted). */
export interface WeatherSpec {
  /** Time of day: 0 dusk … 1 noon. */
  tod?: number;
  /** Where the sun stands, in degrees round from north (0 … 360). */
  sunAz?: number;
  /** How many fireflies. */
  fireflies?: number;
  /** How hazy the distance is. */
  haze?: number;
  /** Drifting motes and pollen in the air. */
  motes?: number;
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
  /** Format 2: a prism spot, where a Driftling carrying a prism sets it down. */
  facet?: boolean;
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
  /** Format 2: doors, lifts and runes: the light point (beacon or node name) powering it. */
  power?: string;
  /**
   * Tide crossings (Coral Cove), in seconds: the sandbar is dry for the first `dry` seconds of
   * every `period`, then under water for the rest; `phase` is how far into its cycle it starts
   * (default 0: just dry). Unset: TIDE_DEFAULT.
   */
  tide?: { period: number; dry: number; phase?: number };
}

/** A tide crossing's cycle when the level doesn't give one (seconds). */
export const TIDE_DEFAULT = { period: 16, dry: 8, phase: 0 } as const;

export interface DecorSpec {
  /** Roughly how many trees (default: by island size). */
  trees?: number;
  /** Mushroom clusters. */
  mushrooms?: number;
  /** Specific big trees: [x, z, height]. */
  bigTrees?: [number, number, number][];
  /** Time of day 0 (dusk) … 1 (noon). `weather.tod` wins when both are given. */
  tod?: number;
  /**
   * Format 2: how much scenery the generator grows by itself: "full" (the default), "light"
   * (fewer trees, rocks and mushrooms) or "none" (only what's placed by hand).
   */
  auto?: "full" | "light" | "none";
}

/** The world's base height (y of h = 0). */
export const BASE_Y = 14;

export const DEFAULT_WIDTH = 1.6;
export const DEFAULT_MARGIN = 5.5;
