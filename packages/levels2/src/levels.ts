import { toQ } from "@lr/field";
import type { Level2, QVec, Water } from "@lr/sim2";
import { FORDS, RIDGE, STREAM, groundHeight, hedgeZ, streamWidth, waterLevel } from "./meadowBrook";
import { HOLLOW, RAMP, pathHeight } from "./tumbledownHollow";
import { MERE, mereGround } from "./lanternMere";

const q3 = (x: number, y: number, z: number): QVec => [toQ(x), toQ(y), toQ(z)];
/** Heading from a direction in XZ (0 = +Z, 1024 = +X), for authoring only. */
export const headingOf = (dx: number, dz: number) => ((Math.round((Math.atan2(dx, dz) / (Math.PI * 2)) * 4096) % 4096) + 4096) % 4096;

function streamWater(): Water[] {
  const out: Water[] = [];
  // Short pieces, so the pinched fords get their own narrow water.
  const S = 4;
  for (let i = 0; i < STREAM.length - 2; i++) {
    const [x0, z0] = STREAM[i]!, [x1, z1] = STREAM[i + 1]!;
    for (let k = 0; k < S; k++) {
      const ax = x0 + ((x1 - x0) * k) / S, az = z0 + ((z1 - z0) * k) / S;
      const bx = x0 + ((x1 - x0) * (k + 1)) / S, bz = z0 + ((z1 - z0) * (k + 1)) / S;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      out.push({ ax: toQ(ax), az: toQ(az), bx: toQ(bx), bz: toQ(bz), r: toQ(streamWidth(mx, mz) * 0.85), top: toQ(waterLevel(mx, mz) + 0.05) });
    }
  }
  return out;
}

/** The sky portal hangs this far above the ground; lemmings drift down in bubbles. */
export const PORTAL_UP = 5.5;

const EX = 22;

/**
 * Meadow Brook's guides, laid along the real hedge lines: a fork on the south meadow toward
 * the two fords, a chain of zones hugging each hedge that steer walkers along it to the
 * nearest ford, the ford mouths that face them straight across, and north of the brook,
 * zones that point them away from the water toward the lantern tree.
 */
function meadowGuides(): NonNullable<Level2["forks"]> {
  const H = (dx: number, dz: number) => headingOf(dx, dz);
  const exit = [24, 16.5];
  const fords = FORDS.map(([a, b]) => (a + b) / 2);
  const out: NonNullable<Level2["forks"]> = [];
  const mouth = fords.map((x) => [x, hedgeZ(x, 1)] as const);
  out.push({ pos: q3(21, groundHeight(21, 34), 34), r: toQ(3.5), dirs: mouth.map(([x, z]) => H(x - 21, z - 34)) });
  for (let x = 9.5; x <= 45; x += 2.2) {
    // North side: away from the water, toward home (right behind the fords too).
    const zn = hedgeZ(x, -1) - 1.3;
    out.push({ pos: q3(x, groundHeight(x, zn), zn), r: toQ(1.6), dirs: [H(exit[0]! - x, exit[1]! - zn)] });
    if (fords.some((f) => Math.abs(x - f) < 0.9)) continue;
    // South side: steer along the hedge toward the nearest ford (just short of the hedge).
    const zs = hedgeZ(x, 1) + 0.9;
    const f = fords.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
    const tz = hedgeZ(f, 1) + 0.4;
    out.push({ pos: q3(x, groundHeight(x, zs), zs), r: toQ(1.35), dirs: [H(f - x, tz - zs)] });
  }
  // The ford mouths: straight across (perpendicular to the brook there).
  for (const x of fords) {
    const zs = hedgeZ(x, 1), zn = hedgeZ(x, -1);
    out.push({ pos: q3(x, groundHeight(x, zs), zs - 0.2), r: toQ(0.9), dirs: [H(0, zn - zs)] });
    // Across, on the far bank: walk on away from the water (and anyone wandering back to it
    // notices and turns round).
    out.push({ pos: q3(x, groundHeight(x, zn - 0.5), zn - 0.5), r: toQ(1.8), dirs: [H(0, -1)], back: true });
  }
  return out;
}
const mb = (x: number, z: number, up = 0) => q3(x, groundHeight(x, z) + up, z);
/**
 * Meadow Brook: the brook splits the island; hedges line it, open at two fords. A fork on
 * the south meadow sends each lemming to one ford or the other. Build across, or herd them.
 */
export const MEADOW_BROOK: Level2 = {
  id: "v2-meadow-brook",
  name: "Meadow Brook",
  hint: "The brook is too wide to wade. There are two fords; lemmings will wander to both.",
  entrances: [{ pos: mb(EX, 35.5, PORTAL_UP), heading: headingOf(0, -1) }],
  exits: [{ pos: mb(24, 16.5), radius: toQ(1.4) }],
  water: streamWater(),
  lemmings: 10,
  saveQuota: 7,
  releaseInterval: 120,
  skills: { builder: 3, blocker: 2, turner: 2, basher: 1, digger: 1, climber: 2, floater: 2, bomber: 1 },
  timeLimit: 4 * 60 * 60,
  parTime: 110 * 60,
  // The first island: calm walkers (a gentle meander), so the fords are easy to read.
  wander: 60,
  // The lantern tree's glow draws them in from across the north meadow.
  homeReach: toQ(11),
  forks: meadowGuides(),
  curiosities: [
    { pos: mb(12.5, 34), r: toQ(1.2) },
    { pos: mb(33.8, 31.2), r: toQ(1.2) },
    { pos: mb(17.8, 20), r: toQ(1.1) },
  ],
  critters: [{ a: mb(13, 36.5), b: mb(31, 35.8), every: [1300, 2100], speed: 7 }],
  gusts: { every: [1600, 2600], dir: headingOf(1, 0), strength: 60, length: 150 },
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
  wander: 110,
  // On the portal meadow each lemming either drops into the gully or climbs to the high path.
  forks: [
    { pos: q3(9.4, HOLLOW.plateau, HZ), r: toQ(1.2), dirs: [headingOf(1, 0), headingOf(6, -6.6)] },
    // A path worn through the grass to the gap in the stone gate.
    ...[-1, 1].map((s) => {
      const gz = HOLLOW.gate.z + s * 2.1;
      return { pos: q3(HOLLOW.gate.x - 1.8, HOLLOW.high.h, gz), r: toQ(1.4), dirs: [headingOf(1.8, HOLLOW.gate.z - gz)] };
    }),
    { pos: q3(HOLLOW.gate.x - 0.7, HOLLOW.high.h, HOLLOW.gate.z), r: toQ(0.55), dirs: [headingOf(1, 0)] },
    // At the top of the ramp: those coming up set off east along the high path; those
    // heading back west go down again (each guide only turns walkers roughly its way).
    { pos: q3(RAMP.bx + 0.4, HOLLOW.high.h, RAMP.bz - 0.2), r: toQ(1.4), dirs: [headingOf(1, 0)] },
    { pos: q3(RAMP.bx + 3.4, HOLLOW.high.h, HOLLOW.gate.z), r: toQ(3), dirs: [headingOf(-3.4, RAMP.bz - HOLLOW.gate.z)] },
    { pos: q3(RAMP.bx + 0.2, HOLLOW.high.h, RAMP.bz), r: toQ(1.3), dirs: [headingOf(RAMP.ax - RAMP.bx, RAMP.az - RAMP.bz)] },
  ],
  bodies: [
    { kind: "log", pos: q3(13.6, HOLLOW.plateau + 0.5, HZ), r: toQ(0.5), halfLen: toQ(1.95), axis: 0 },
    { kind: "boulder", pos: q3(19.6, HOLLOW.plateau + 0.87, HZ), r: toQ(0.87) },
  ],
};

const mq = (x: number, z: number, up = 0) => q3(x, mereGround(x, z) + up, z);
/**
 * Lantern Mere: an open meadow split by a chasm. Spirit bridges cross it, solid only in a
 * lantern's light. A fork sends the crowd north and south; a hedgehog wanders the meadow.
 */
export const LANTERN_MERE: Level2 = {
  id: "v2-lantern-mere",
  name: "Lantern Mere",
  hint: "The bridges are only spirit… until a lantern shines on them. Lanterns walk on, unless something makes them stay.",
  entrances: [{ pos: mq(MERE.entrance[0], MERE.entrance[1], PORTAL_UP), heading: headingOf(1, 0) }],
  exits: [{ pos: mq(MERE.exit[0], MERE.exit[1]), radius: toQ(1.4) }],
  water: [],
  lemmings: 12,
  saveQuota: 8,
  releaseInterval: 110,
  skills: { lantern: 2, blocker: 3, turner: 2, builder: 2, basher: 1, digger: 1, floater: 2 },
  perfect: 10,
  timeLimit: 5 * 60 * 60,
  parTime: 200 * 60,
  spirit: true,
  wander: 160,
  // The lantern tree's glow carries across the east meadow.
  homeReach: toQ(10),
  forks: [
    // The meadow splits toward the two bridges…
    { pos: mq(MERE.fork[0], MERE.fork[1]), r: toQ(5.5), dirs: [headingOf(11, -8), headingOf(11, 8)] },
    // …walkers who reach the chasm's lip follow it to the nearest bridge…
    ...[7.2, 14.8, 17.2, 19.4, 21.6, 23.2, 30.8].map((z) => {
      const b = z < 19 ? 11 : 27;
      return { pos: mq(22.4, z), r: toQ(1.5), dirs: [headingOf(0.4, b - z)] };
    }),
    // …guides at each bridge head straighten them onto the deck…
    { pos: mq(22.5, 11), r: toQ(2.2), dirs: [headingOf(1, 0)] },
    { pos: mq(22.5, 27), r: toQ(2.2), dirs: [headingOf(1, 0)] },
    // …and across, the way home bends toward the lantern tree.
    { pos: mq(32.5, 11), r: toQ(2.0), dirs: [headingOf(10, 8)] },
    { pos: mq(32.5, 27), r: toQ(2.0), dirs: [headingOf(10, -8)] },
  ],
  curiosities: [
    { pos: mq(11, 27.5), r: toQ(1.3) },
    { pos: mq(18, 12), r: toQ(1.1) },
    { pos: mq(37, 23), r: toQ(1.0) },
  ],
  critters: [{ a: mq(10, 9.5), b: mq(10.5, 29), every: [1100, 1900], speed: 7 }],
  gusts: { every: [1400, 2400], dir: headingOf(0, -1), strength: 70, length: 150 },
};

export { RIDGE, FORDS };
