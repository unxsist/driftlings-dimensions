export * from "./meadowBrook";
export * from "./tumbledownHollow";
export * from "./levels";
export * from "./solutions";

import { MEADOW_BROOK, TUMBLEDOWN_HOLLOW } from "./levels";
import { MEADOW_BROOK_SOLUTION, TUMBLEDOWN_HOLLOW_SOLUTION } from "./solutions";

/** The v2 levels in play order, with their golden solutions. */
export const CAMPAIGN2 = [
  { level: MEADOW_BROOK, solution: MEADOW_BROOK_SOLUTION, world: "the meadow", file: "meadow-brook.lrf" },
  { level: TUMBLEDOWN_HOLLOW, solution: TUMBLEDOWN_HOLLOW_SOLUTION, world: "the hollow", file: "tumbledown-hollow.lrf" },
];
