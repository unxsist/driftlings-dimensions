/// <reference types="node" />
// Reading the demo islands and campaign levels in tests (the game imports them with
// import.meta.glob instead).
import { readFileSync } from "node:fs";
import { demoFile, parseSpec, type DemoKey, type LevelSpec } from "../src";

/** A demo island's text (demos/<key>.demo.json5). */
export const demoText = (key: DemoKey): string => readFileSync(new URL(`../demos/${demoFile(key)}`, import.meta.url), "utf8");

/** A demo island, parsed. */
export const loadDemo = (key: DemoKey): LevelSpec => parseSpec(demoText(key));

/** A campaign level, parsed (levels/<name>.level.json5). */
export const loadLevel = (name: string): LevelSpec => parseSpec(readFileSync(new URL(`../levels/${name}.level.json5`, import.meta.url), "utf8"));
