import type { Vector2, Vector3, WebGPURenderer } from "three/webgpu";
import type { WorldDef } from "./worldDefs";
import { buildShell, type Shell } from "./shell";
import { dressIsland, type DressOptions, type Dressing } from "./dressing";

export { buildShell, type Shell } from "./shell";
export { dressIsland, type DressOptions, type Dressing } from "./dressing";

export interface WorldOptions {
  renderer: WebGPURenderer;
  webgpu: boolean;
  /** Include the decorative footbridge (the beauty scene) or leave the brook open (the level). */
  bridge: boolean;
  /** Footpaths to mow through the grass (lines of points in world units). */
  paths: Vector3[][];
  overview: Vector3;
  grassDensity?: number;
  /** The level has lantern-bearers: give their lanterns real lights. (Every point light costs
   * every lit pixel, lit or not, so levels without lanterns go without.) */
  lanterns?: boolean;
  /** The level's homes and path nodes (see DressOptions). */
  landmarks?: DressOptions["landmarks"];
}

/**
 * A floating-island world: sky, lights, haze, baked sculpted terrain, grass, flowers, trees,
 * mushrooms and all the ambient life, dressed per level by its WorldDef. The shell (sky, light,
 * camera, post) and the island's dressing (world/dressing.ts) in one.
 */
export async function buildWorld(o: WorldOptions, def: WorldDef) {
  const shell = await buildShell({ renderer: o.renderer, webgpu: o.webgpu, theme: def.theme, sun: def.sun, size: def.size, overview: o.overview, weather: def.weather });
  const dressing = await dressIsland(shell, def, { paths: o.paths, bridge: o.bridge, grassDensity: o.grassDensity, lanterns: o.lanterns, landmarks: o.landmarks });
  return islandWorld(shell, dressing);
}

/**
 * The shell and the island dressed in it, as one world. The island's parts (terrain, grass, buds…)
 * are always the current dressing's: `redress()` swaps it for a new one.
 */
export function islandWorld(shell: Shell, first: Dressing) {
  let dressing = first;
  /** The player's grass density (a share of the default), kept for the next dressing. */
  let grassK = 1;
  const world = {
    shell,
    get dressing() {
      return dressing;
    },
    scene: shell.scene, rig: shell.rig, sun: shell.sun, sky: shell.sky, look: shell.look, pipeline: shell.pipeline, sunDir: shell.sunDir, center: shell.center, dirt: shell.dirt, birds: shell.birds,
    get terrain() {
      return dressing.terrain;
    },
    get spiritTerrain() {
      return dressing.spiritTerrain;
    },
    get spiritBytes() {
      return dressing.spiritBytes;
    },
    get grass() {
      return dressing.grass;
    },
    get buds() {
      return dressing.buds;
    },
    get walkables() {
      return dressing.walkables;
    },
    setLanterns: (spots: Vector3[]) => dressing.setLanterns(spots),
    setTimeOfDay: shell.setTimeOfDay,
    pickGround: shell.pickGround,
    update(t: number, dt: number, driftlings: Vector3[], cursor: Vector2) {
      shell.update(t, dt);
      dressing.update(t, dt, driftlings, cursor);
    },
    lowHaze: shell.lowHaze,
    /** Haze/fog amount (0 … 1.5 × the default). */
    setHaze: shell.setHaze,
    /** Grass density as a share of the default (0.2 … 1.5). */
    setGrass: (k: number) => {
      grassK = k;
      dressing.setGrass(k);
    },
    render: shell.render,
    /** Called when a lantern first wakes a spirit structure (with a point on it). */
    get onSpiritWake() {
      return dressing.onSpiritWake;
    },
    set onSpiritWake(f: ((at: Vector3) => void) | undefined) {
      dressing.onSpiritWake = f;
    },
    /**
     * Dress the island anew (after the editor re-bakes its terrain, or changes its scenery): the
     * new dressing goes up first, then the old one is freed. Pass the terrain to keep it
     * (`opts.terrain`), else `def.field` is baked afresh.
     */
    async redress(def: WorldDef, opts: DressOptions): Promise<Dressing> {
      const old = dressing;
      const next = await dressIsland(shell, def, opts);
      next.grass.wind.value = old.grass.wind.value;
      next.setGrass(grassK);
      next.onSpiritWake = old.onSpiritWake;
      dressing = next;
      old.dispose();
      return next;
    },
  };
  return world;
}

export type World = Awaited<ReturnType<typeof buildWorld>>;
