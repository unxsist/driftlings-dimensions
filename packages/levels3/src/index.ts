import JSON5 from "json5";
import type { PathLevel } from "@driftlings/pathsim";
import type { SdfScene } from "@driftlings/field";
import { compile, type Compiled } from "./compile";
import { placeDecor, type Decor } from "./decor";
import type { LevelSpec } from "./spec";
import { TerrainGen, sceneOf } from "./terrain";

export * from "./spec";
export * from "./compile";
export * from "./tide";
export * from "./decor";
export * from "./validate";
export * from "./terrain";
export * from "./teach";

/** Everything a written level becomes: the graph to play, the island to bake, the scenery. */
export interface Generated {
  spec: LevelSpec;
  compiled: Compiled;
  level: PathLevel;
  terrain: TerrainGen;
  scene: SdfScene;
  decor: Decor;
}

export function parseSpec(text: string): LevelSpec {
  return JSON5.parse(text) as LevelSpec;
}

/** Write a level back out (readable JSON5; comments aren't kept). */
export function stringifySpec(spec: LevelSpec): string {
  return JSON5.stringify(spec, null, 2);
}

export function generate(spec: LevelSpec): Generated {
  const compiled = compile(spec);
  const terrain = new TerrainGen(compiled);
  return { spec, compiled, level: compiled.level, terrain, scene: sceneOf(terrain), decor: placeDecor(compiled, terrain) };
}
export * from "./plan";

/** The campaign, world by world, in play order (file names under levels/). */
export const CAMPAIGN3 = [
  "first-steps", "mind-the-gap", "up-and-over", "brookside-stroll", "three-hollows",
  "crumbling-crossing", "garden-gate", "wisp-lights", "knock-and-dig", "lantern-terraces",
  "glimmer-mine", "prism-hall", "rune-hollow", "geode-deeps",
  "updraft-steps", "kite-hill", "temple-of-winds", "windward-spire",
  "lantern-glade", "moonlit-spires", "glowcap-village", "hollow-lanterns",
  // Coral Cove.
  "cove-low-tide", "cove-switch-islet", "cove-low-water-blast", "cove-coral-crown",
] as const;
