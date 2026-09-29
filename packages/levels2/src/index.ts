export * from "./meadowBrook";
export * from "./tumbledownHollow";
export * from "./lanternMere";
export * from "./topsyIsle";
export * from "./levels";
export * from "./solutions";

import { LANTERN_MERE, MEADOW_BROOK, TOPSY_ISLE, TUMBLEDOWN_HOLLOW } from "./levels";
import { LANTERN_MERE_SOLUTION, MEADOW_BROOK_SOLUTION, TOPSY_ISLE_SOLUTION, TUMBLEDOWN_HOLLOW_SOLUTION } from "./solutions";

/** The v2 levels in play order, with their golden solutions. */
export const CAMPAIGN2 = [
  { level: MEADOW_BROOK, solution: MEADOW_BROOK_SOLUTION, world: "the meadow", file: "meadow-brook.lrf" },
  { level: TUMBLEDOWN_HOLLOW, solution: TUMBLEDOWN_HOLLOW_SOLUTION, world: "the hollow", file: "tumbledown-hollow.lrf" },
  { level: LANTERN_MERE, solution: LANTERN_MERE_SOLUTION, world: "the mere", file: "lantern-mere.lrf", spiritFile: "lantern-mere-spirit.lrf" },
  { level: TOPSY_ISLE, solution: TOPSY_ISLE_SOLUTION, world: "the isle", file: "topsy-isle.lrf" },
];
