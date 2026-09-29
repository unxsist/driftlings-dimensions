import { toQ } from "@lr/field";
import type { Level2, QVec, Water } from "@lr/sim2";
import { RIDGE, STREAM, groundHeight, streamDist, waterLevel } from "./meadowBrook";
import { HOLLOW, pathHeight } from "./tumbledownHollow";
import { ECHO, echoGround } from "./echoMere";

const q3 = (x: number, y: number, z: number): QVec => [toQ(x), toQ(y), toQ(z)];
/** Heading from a direction in XZ (0 = +Z, 1024 = +X), for authoring only. */
export const headingOf = (dx: number, dz: number) => ((Math.round((Math.atan2(dx, dz) / (Math.PI * 2)) * 4096) % 4096) + 4096) % 4096;

function streamWater(): Water[] {
  const out: Water[] = [];
  for (let i = 0; i < STREAM.length - 2; i++) {
    const [ax, az] = STREAM[i]!, [bx, bz] = STREAM[i + 1]!;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const w = 1.5 + 0.4 * Math.sin(streamDist(mx, mz).t * 17);
    out.push({ ax: toQ(ax), az: toQ(az), bx: toQ(bx), bz: toQ(bz), r: toQ(w * 0.85), top: toQ(waterLevel(mx, mz) + 0.05) });
  }
  return out;
}

/** The sky portal hangs this far above the ground; lemmings drift down in bubbles. */
export const PORTAL_UP = 5.5;

const EX = 22;
/**
 * Meadow Brook (Gate 2): lemmings drop from a hatch in the south meadow and walk north.
 * The brook is in the way, and past it a grassy earth ridge stands before the exit.
 */
export const MEADOW_BROOK: Level2 = {
  id: "v2-meadow-brook",
  name: "Meadow Brook",
  hint: "The brook is too wide to wade. Builders lay planks; the ridge beyond is soft earth.",
  entrances: [{ pos: q3(EX, groundHeight(EX, 35.5) + PORTAL_UP, 35.5), heading: headingOf(0, -1) }],
  exits: [{ pos: q3(EX, groundHeight(EX, 20.6), 20.6), radius: toQ(0.7) }],
  water: streamWater(),
  lemmings: 10,
  saveQuota: 7,
  releaseInterval: 150,
  skills: { builder: 3, basher: 2, blocker: 2, digger: 1, climber: 2, floater: 2, bomber: 1, turner: 2 },
  timeLimit: 4 * 60 * 60,
  parTime: 75 * 60,
};

const HZ = HOLLOW.z;
/**
 * Tumbledown Hollow (Gate 3a): a rocky gully. The lemmings roll a log into a trench on their
 * own; then a boulder blocks the way. Blast it loose and it tumbles down, bursts through the
 * crumble wall and sails off the edge. One lemming has to be the hero.
 */
export const TUMBLEDOWN_HOLLOW: Level2 = {
  id: "v2-tumbledown-hollow",
  name: "Tumbledown Hollow",
  hint: "A boulder blocks the gully and the sandstone below won't budge for picks or bombs. Something heavier, then…",
  entrances: [{ pos: q3(HOLLOW.entranceX, HOLLOW.plateau + PORTAL_UP, HZ), heading: headingOf(1, 0) }],
  exits: [{ pos: q3(HOLLOW.exitX, pathHeight(HOLLOW.exitX), HZ), radius: toQ(0.7) }],
  water: [],
  lemmings: 10,
  saveQuota: 6,
  perfect: 9,
  releaseInterval: 120,
  skills: { bomber: 1, blocker: 2, builder: 2, digger: 2, basher: 2, climber: 1, floater: 2, turner: 1 },
  timeLimit: 4 * 60 * 60,
  parTime: 80 * 60,
  bodies: [
    { kind: "log", pos: q3(13.6, HOLLOW.plateau + 0.5, HZ), r: toQ(0.5), halfLen: toQ(1.5), axis: 0 },
    { kind: "boulder", pos: q3(19.6, HOLLOW.plateau + 0.87, HZ), r: toQ(0.87) },
  ],
};

/**
 * Echo Mere (Gate 3b): a ruin blocks the way now; in the echo it was never built, but the
 * floor beyond has collapsed. Phase one lemming to bridge the collapse, then the rest.
 */
export const ECHO_MERE: Level2 = {
  id: "v2-echo-mere",
  name: "Echo Mere",
  hint: "The old wall won't budge. In the echo there's no wall at all… but mind your step there. Tab to peek.",
  entrances: [{ pos: q3(ECHO.entranceX, echoGround(ECHO.entranceX, ECHO.z) + PORTAL_UP, ECHO.z), heading: headingOf(1, 0) }],
  exits: [{ pos: q3(ECHO.exitX, echoGround(ECHO.exitX, ECHO.z), ECHO.z), radius: toQ(0.7) }],
  water: [],
  lemmings: 8,
  saveQuota: 5,
  releaseInterval: 120,
  skills: { phaser: 8, builder: 2, blocker: 2, digger: 1, basher: 1, floater: 1 },
  timeLimit: 4 * 60 * 60,
  parTime: 90 * 60,
  echo: true,
};

export { RIDGE };
