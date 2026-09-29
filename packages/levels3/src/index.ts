import JSON5 from "json5";
import type { PathLevel } from "@lr/pathsim";
import type { SdfScene } from "@lr/field";
import { compile, type Compiled } from "./compile";
import { placeDecor, type Decor } from "./decor";
import type { LevelSpec } from "./spec";
import { TerrainGen, sceneOf } from "./terrain";

export * from "./spec";
export * from "./compile";
export * from "./decor";
export * from "./terrain";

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

export function generate(spec: LevelSpec): Generated {
  const compiled = compile(spec);
  const terrain = new TerrainGen(compiled);
  return { spec, compiled, level: compiled.level, terrain, scene: sceneOf(terrain), decor: placeDecor(compiled, terrain) };
}
export * from "./plan";

/** The meadow world's levels, in play order (file names under levels/). */
export const CAMPAIGN3 = ["brookside-stroll", "three-hollows", "lantern-terraces"] as const;
