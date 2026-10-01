import type { Object3D } from "three/webgpu";

/**
 * A decor prop the level places (LevelSpec v2 `props`): a part of a Blender kit (world/kits.ts)
 * standing on the ground at `at` (x, z), raised by `y`, turned by `rot` (radians about the
 * vertical) and scaled by `scale`.
 */
export interface PropPlacement {
  kit: string;
  part: string;
  at: [number, number];
  y?: number;
  rot?: number;
  scale?: number;
}

/**
 * The level's sky and air (LevelSpec v2 `weather`): time of day (0 dusk … 1 noon), the sun's
 * direction (radians), and how many fireflies, how much haze and how many motes, as a share of
 * the world's own (1 = as the world has them).
 */
export interface Weather {
  tod?: number;
  sunAz?: number;
  fireflies?: number;
  haze?: number;
  motes?: number;
}

/** Everything level-specific about how a world looks; the builder does the rest. */
export interface WorldDef {
  /** The island's baked terrain (see path/levelWorld.ts loadLevel). */
  field: Promise<Uint8Array>;
  /** Which world's look (meadow, crystal, cloud, mushroom). */
  theme?: string;
  /** On the island, away from its rim (for scattering props). */
  onLand?(x: number, z: number): boolean;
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
  /** Footprint ellipse for fireflies. */
  island: { cx: number; cz: number; rx: number; rz: number };
  /** Moss on up-facing stone, 0..1 (default 0.85). */
  stoneMoss?: number;
  /** Islands you can walk under: the underside's height (the camera can look up at it). */
  underAt?(x: number, z: number): number;
  /** The exit hangs upside down under the island. */
  hangingExit?: boolean;
  /** Level-specific extras (the brook and its waterfall mist). */
  extras?(scene: { add(o: Object3D): void }): { update(dt: number): void };
  /** Decor props the level places. */
  props?: PropPlacement[];
  /** The level's sky and air (unset: the world's own). */
  weather?: Weather;
}
