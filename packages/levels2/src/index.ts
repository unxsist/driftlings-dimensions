export * from "./meadowBrook";
export * from "./tumbledownHollow";
export * from "./echoMere";
export * from "./levels";
export * from "./solutions";

import { ECHO_MERE, MEADOW_BROOK, TUMBLEDOWN_HOLLOW } from "./levels";
import { ECHO_MERE_SOLUTION, MEADOW_BROOK_SOLUTION, TUMBLEDOWN_HOLLOW_SOLUTION } from "./solutions";

/** The v2 levels in play order, with their golden solutions. */
export const CAMPAIGN2 = [
  { level: MEADOW_BROOK, solution: MEADOW_BROOK_SOLUTION, world: "the meadow", file: "meadow-brook.lrf" },
  { level: TUMBLEDOWN_HOLLOW, solution: TUMBLEDOWN_HOLLOW_SOLUTION, world: "the hollow", file: "tumbledown-hollow.lrf" },
  { level: ECHO_MERE, solution: ECHO_MERE_SOLUTION, world: "the mere", file: "echo-mere.lrf", echoFile: "echo-mere-echo.lrf" },
];
