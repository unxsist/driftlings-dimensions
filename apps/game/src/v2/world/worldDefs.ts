import type { Object3D } from "three/webgpu";
import type { PropSpec, WeatherSpec } from "@driftlings/levels3";
import type { Landmarks } from "./village";

/**
 * A decor prop the level places (LevelSpec v2 `props`): a kit part ("props_meadow" or "meadow")
 * standing on the ground at `at` (x, z), raised by `y`, turned by `rot` degrees, scaled.
 */
export type PropPlacement = PropSpec;

/**
 * The level's sky and air (LevelSpec v2 `weather`): time of day (0 dusk … 1 noon), the sun's
 * direction (degrees), and fireflies, haze and motes from 0 (none) to 1, where ½ is the world's
 * own amount (1 is twice it).
 */
export type Weather = WeatherSpec;

/** Everything level-specific about how a world looks; the builder does the rest. */
export interface WorldDef {
  /** The island's baked terrain (see path/levelWorld.ts loadLevel). */
  field: Promise<Uint8Array>;
  /** Which world's look (meadow, crystal, cloud, mushroom). */
  theme?: string;
  /** On the island, away from its rim (for scattering props). */
  onLand?(x: number, z: number): boolean;
  /** Distance to the island's edge, negative inside (its rim is where it nears 0). */
  edgeAt?(x: number, z: number): number;
  /** Where the level's homes, junctions and ways are (the homesteads gather round them). */
  landmarks?: Landmarks;
  /** Spots to keep clear of generated clutter (x, z, radius): a scene's own set pieces. */
  clearings?: [number, number, number][];
  /** Spirit structures (levels with lanterns). */
  spiritFieldUrl?: string;
  size: [number, number, number];
  heightAt(x: number, z: number): number;
  /** Sun azimuth/elevation (radians) and the default time of day (0 dusk … 1 noon). */
  sun: { az: number; el: number; tod: number };
  /** Trees: x, z, height, rotation, seed. */
  trees: [number, number, number, number, number][];
  /** Rock props: x, z, scale (given a seeded rng and distance to the driftlings' path). */
  rocks(rr: () => number, pathDist: (x: number, z: number) => number): [number, number, number][];
  /** Mushroom clusters: centre x, z and count. */
  mushrooms: [number, number, number][];
  /** No grass here (water, tree trunks…). */
  grassExclude(x: number, y: number, z: number): boolean;
  /** Grass allowed on steep ground here (turf banks). */
  steepGrass(x: number, y: number, z: number): boolean;
  /** The level's brooks: points along each one's water surface (ducks, fish and lily pads live there). */
  brooks?: [number, number, number][][];
  /** Footprint ellipse for fireflies. */
  island: { cx: number; cz: number; rx: number; rz: number };
  /** Each spot's distance to the nearest ground path, on a grid (the terrain draws dirt paths from it). */
  pathMap?: { dist: Float32Array; nx: number; nz: number; cell: number };
  /** Moss on up-facing stone, 0..1 (default 0.85). */
  stoneMoss?: number;
  /**
   * The rock the island hangs from (levels3 root.ts): the world y of its top (just under the
   * lowest land) and of its lowest point, and how tall its strata are.
   */
  root?: { rim: number; bottom: number; band: number };
  /** Islands you can walk under: the underside's height (the camera can look up at it). */
  underAt?(x: number, z: number): number;
  /** The exit hangs upside down under the island. */
  hangingExit?: boolean;
  /**
   * Level-specific extras (the brook and its waterfall mist, lantern posts, signposts), added to
   * `scene`; `dispose` says the island is going (what was added goes with it).
   */
  extras?(scene: { add(o: Object3D): void }): { update(dt: number): void; dispose?(): void };
  /** Decor props the level places. */
  props?: PropPlacement[];
  /** The level's sky and air (unset: the world's own). */
  weather?: Weather;
}
