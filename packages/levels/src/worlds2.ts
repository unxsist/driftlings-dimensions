import { Dir, LevelBuilder, Mat } from "@lr/sim";
import type { LevelDef } from "./meadow";
import { P, slab } from "./shapes";

const S = 60;

// ─── Clockwork: gravity ─────────────────────────────────────────────────────

function tickTock(): LevelDef {
  const b = new LevelBuilder(16, 18, 13);
  b.box([2, 0, 4], [12, 1, 9], Mat.METAL);
  b.box([12, 2, 4], [12, 15, 9], Mat.METAL);
  b.box([2, 16, 4], [12, 16, 9], Mat.METAL);
  b.box([2, 2, 3], [11, 15, 3], Mat.METAL);
  b.clear([2, 0, 4], [3, 1, 9]);
  return {
    level: b.build({
      id: "clock-1", name: "Tick Tock", world: "clockwork", tod: "golden",
      hint: "Clockwork turns. When it does, walls become floors. Keep everyone safe until then.",
      entrances: [{ pos: P(8, 6, 6), facing: Dir.NX }], exits: [{ pos: P(11, 12, 6) }],
      events: [{ tick: 1100, kind: "rotate", gravity: Dir.PX, label: "The clockwork turns!" }],
      hazards: [{ kind: "collectible", pos: P(11, 14, 6) }],
      lemmings: 8, saveQuota: 6, releaseInterval: 70, skills: { blocker: 1, climber: 2 }, timeLimit: 3 * 60 * S, parTime: 40 * S,
    }),
    solution: { rules: [{ skill: "blocker", at: P(5, 2, 6) }] },
  };
}

function gearUp(): LevelDef {
  const b = new LevelBuilder(28, 18, 13);
  b.box([1, 0, 4], [14, 1, 9], Mat.METAL);
  b.box([14, 2, 4], [15, 12, 9], Mat.METAL);
  b.box([4, 13, 4], [15, 13, 9], Mat.METAL);
  b.box([10, 2, 4], [11, 3, 9], Mat.EARTH);
  b.box([1, 2, 4], [1, 3, 9], Mat.METAL);
  return {
    level: b.build({
      id: "clock-2", name: "Ceiling Walk", world: "clockwork", tod: "dusk",
      hint: "Two pads, two new downs. Clear the way to the first one.",
      entrances: [{ pos: P(4, 5, 6), facing: Dir.PX }], exits: [{ pos: P(6, 12, 6) }],
      hazards: [
        { kind: "gravityPad", pos: P(13, 2, 6), dir: Dir.PX },
        { kind: "gravityPad", pos: P(13, 12, 6), dir: Dir.PY },
        { kind: "golden", pos: P(9, 12, 6) },
      ],
      lemmings: 10, saveQuota: 8, releaseInterval: 70, skills: { basher: 1, digger: 1 }, timeLimit: 3 * 60 * S, parTime: 45 * S,
    }),
    solution: { rules: [{ skill: "basher", at: P(9, 2, 6), facing: Dir.PX }] },
  };
}

// ─── Mirror Realm: phases ───────────────────────────────────────────────────

function reflections(): LevelDef {
  const b = new LevelBuilder(30, 14, 13);
  slab(b, 1, 28, 4, 8, 4, 3, 21);
  b.clear([10, 2, 4], [13, 4, 8]);
  b.phaseB([10, 4, 5], [13, 4, 7], Mat.EARTH);
  b.phaseB([18, 5, 4], [18, 7, 8], Mat.STONE);
  b.box([1, 5, 4], [1, 6, 8], Mat.STONE);
  b.box([28, 5, 4], [28, 6, 8], Mat.STONE);
  return {
    level: b.build({
      id: "mirror-1", name: "Reflections", world: "mirror", tod: "night",
      hint: "The gate sends everyone into the mirror world. What you build there stays there.",
      entrances: [{ pos: P(3, 8, 6), facing: Dir.PX }], exits: [{ pos: P(25, 5, 6) }],
      hazards: [{ kind: "phaseGate", pos: P(6, 5, 6) }, { kind: "collectible", pos: P(12, 5, 6) }],
      lemmings: 10, saveQuota: 8, releaseInterval: 70, skills: { builder: 2, shifter: 2 }, timeLimit: 3 * 60 * S, parTime: 55 * S,
    }),
    solution: { rules: [{ skill: "builder", at: P(15, 5, 6), facing: Dir.PX }] },
  };
}

function glassWall(): LevelDef {
  const b = new LevelBuilder(30, 14, 13);
  slab(b, 3, 28, 4, 8, 4, 3, 22);
  b.phaseA([19, 5, 4], [19, 8, 8], Mat.STONE);
  b.box([28, 5, 4], [28, 6, 8], Mat.STONE);
  return {
    level: b.build({
      id: "mirror-2", name: "Glass Wall", world: "mirror", tod: "night",
      hint: "The glass wall won't last forever. Hold them back until it shatters.",
      entrances: [{ pos: P(12, 8, 6), facing: Dir.NX }], exits: [{ pos: P(25, 5, 6) }],
      events: [{ tick: 1300, kind: "collapse", phase: 0, label: "The glass shatters!" }],
      hazards: [{ kind: "golden", pos: P(22, 5, 6) }],
      lemmings: 10, saveQuota: 8, releaseInterval: 60, skills: { blocker: 1, shifter: 3 }, timeLimit: 3 * 60 * S, parTime: 45 * S,
    }),
    solution: { rules: [{ skill: "blocker", at: P(6, 5, 6) }] },
  };
}

// ─── Impossible Garden: perspective ────────────────────────────────────────

function eschersWalk(): LevelDef {
  const b = new LevelBuilder(32, 18, 20);
  slab(b, 1, 10, 3, 7, 4, 3, 31);
  slab(b, 14, 22, 3, 7, 9, 3, 32);
  slab(b, 24, 30, 12, 17, 5, 3, 33);
  b.box([1, 5, 3], [1, 6, 7], Mat.STONE);
  b.box([22, 10, 3], [22, 11, 7], Mat.STONE);
  b.box([11, 5, 3], [11, 6, 7], Mat.STONE);
  b.box([14, 10, 3], [14, 11, 7], Mat.EARTH);
  return {
    level: b.build({
      id: "garden-1", name: "Escher's Walk", world: "garden", tod: "noon",
      hint: "Two impossible bridges, two different angles. Timing is everything.",
      entrances: [{ pos: P(4, 8, 5), facing: Dir.PX }], exits: [{ pos: P(27, 6, 14) }],
      links: [
        { snap: 1, from: P(10, 5, 5), dir: Dir.PX, to: P(15, 10, 5) },
        { snap: 3, from: P(21, 10, 5), dir: Dir.PX, to: P(24, 6, 14) },
      ],
      hazards: [{ kind: "collectible", pos: P(18, 10, 5) }],
      lemmings: 8, saveQuota: 6, releaseInterval: 80, skills: { blocker: 1 }, timeLimit: 3 * 60 * S, parTime: 60 * S,
    }),
    solution: { rules: [], inputs: [{ tick: 0, kind: "snap", snap: 1 }, { tick: 1100, kind: "snap", snap: 3 }] },
  };
}

function hangingGarden(): LevelDef {
  const b = new LevelBuilder(30, 18, 13);
  slab(b, 1, 12, 4, 8, 4, 3, 34);
  slab(b, 17, 28, 4, 8, 9, 3, 35);
  b.box([1, 5, 4], [1, 6, 8], Mat.STONE);
  b.box([28, 10, 4], [28, 11, 8], Mat.STONE);
  return {
    level: b.build({
      id: "garden-2", name: "Hanging Garden", world: "garden", tod: "golden",
      hint: "The bridge only appears from above. Can you reach it?",
      entrances: [{ pos: P(4, 8, 6), facing: Dir.PX }], exits: [{ pos: P(25, 10, 6) }],
      links: [{ snap: 2, from: P(13, 8, 6), dir: Dir.PX, to: P(17, 10, 6) }],
      hazards: [{ kind: "golden", pos: P(20, 10, 6) }],
      lemmings: 10, saveQuota: 8, releaseInterval: 70, skills: { builder: 2 }, timeLimit: 3 * 60 * S, parTime: 55 * S,
    }),
    solution: { rules: [{ skill: "builder", at: P(9, 5, 6), facing: Dir.PX }], inputs: [{ tick: 0, kind: "snap", snap: 2 }] },
  };
}

// ─── Storm Isles: world events ──────────────────────────────────────────────

function risingTide(): LevelDef {
  const b = new LevelBuilder(30, 16, 13);
  b.box([1, 0, 3], [28, 1, 9], Mat.STONE);
  b.box([1, 2, 3], [16, 2, 9], Mat.SAND);
  b.box([17, 2, 3], [28, 6, 9], Mat.EARTH);
  b.box([17, 2, 3], [17, 6, 9], Mat.STONE);
  b.box([1, 3, 3], [1, 4, 9], Mat.STONE);
  return {
    level: b.build({
      id: "storm-1", name: "Rising Tide", world: "storm", tod: "dusk",
      hint: "The sea is coming in. Get to high ground!",
      entrances: [{ pos: P(5, 6, 6), facing: Dir.PX }], exits: [{ pos: P(25, 7, 6) }],
      hazards: [
        { kind: "water", pos: P(0, 2, 0), size: P(30, 1, 13), rise: 900, riseMax: 4 },
        { kind: "collectible", pos: P(21, 7, 6) },
      ],
      lemmings: 10, saveQuota: 8, releaseInterval: 60, skills: { builder: 3 }, timeLimit: 3 * 60 * S, parTime: 45 * S,
    }),
    solution: { rules: [{ skill: "builder", at: P(13, 3, 6), facing: Dir.PX }, { skill: "builder", at: P(15, 5, 6), facing: Dir.PX }] },
  };
}

function stormSurge(): LevelDef {
  const b = new LevelBuilder(30, 16, 16);
  slab(b, 1, 12, 2, 6, 4, 3, 41);
  slab(b, 17, 28, 9, 13, 4, 3, 42);
  b.box([1, 5, 2], [1, 6, 6], Mat.STONE);
  b.box([28, 5, 9], [28, 6, 13], Mat.STONE);
  return {
    level: b.build({
      id: "storm-2", name: "Storm Surge", world: "storm", tod: "night",
      hint: "Teleporters hum in the rain. But they only work for walkers who step on them.",
      entrances: [{ pos: P(3, 8, 4), facing: Dir.PX }], exits: [{ pos: P(20, 5, 11) }],
      hazards: [
        { kind: "teleporter", pos: P(10, 5, 4), pair: 1 },
        { kind: "teleporter", pos: P(26, 5, 11), pair: 1, receiver: true },
        { kind: "golden", pos: P(23, 5, 11) },
      ],
      lemmings: 10, saveQuota: 8, releaseInterval: 60, skills: { blocker: 1, turner: 1 }, timeLimit: 3 * 60 * S, parTime: 40 * S,
    }),
    solution: { rules: [] },
  };
}

// ─── The Void: everything ──────────────────────────────────────────────────

function lastLight(): LevelDef {
  const b = new LevelBuilder(32, 20, 16);
  slab(b, 1, 10, 5, 9, 6, 3, 51);
  b.box([1, 7, 5], [1, 8, 9], Mat.STONE);
  b.phaseB([11, 6, 6], [15, 6, 8], Mat.STONE);
  slab(b, 16, 22, 5, 9, 6, 3, 52);
  b.box([22, 7, 5], [23, 17, 9], Mat.STONE);
  slab(b, 24, 30, 5, 9, 14, 3, 53);
  b.box([19, 7, 5], [19, 8, 9], Mat.EARTH);
  return {
    level: b.build({
      id: "void-1", name: "The Last Light", world: "void", tod: "noon",
      hint: "Everything you've learned. Nothing is what it seems.",
      entrances: [{ pos: P(4, 10, 7), facing: Dir.PX }], exits: [{ pos: P(21, 13, 7) }],
      hazards: [
        { kind: "phaseGate", pos: P(9, 7, 7) },
        { kind: "phaseGate", pos: P(17, 7, 7) },
        { kind: "gravityPad", pos: P(21, 7, 7), dir: Dir.PX },
        { kind: "golden", pos: P(13, 7, 7) },
      ],
      lemmings: 12, saveQuota: 9, releaseInterval: 60, skills: { blocker: 1, builder: 1, floater: 2, gravitator: 1 }, timeLimit: 4 * 60 * S, parTime: 60 * S,
    }),
    solution: { rules: [{ skill: "builder", at: P(17, 7, 7), facing: Dir.PX }] },
  };
}

export const CLOCKWORK = [tickTock(), gearUp()];
export const MIRROR = [reflections(), glassWall()];
export const GARDEN = [eschersWalk(), hangingGarden()];
export const STORM = [risingTide(), stormSurge()];
export const VOID = [lastLight()];

// ─── Secret: found through Crossroads' hidden exit ─────────────────────────

function goldenBurrow(): LevelDef {
  const b = new LevelBuilder(28, 14, 13);
  slab(b, 1, 26, 3, 9, 4, 4, 61);
  b.box([1, 5, 3], [1, 6, 9], Mat.STONE);
  b.box([26, 5, 3], [26, 6, 9], Mat.STONE);
  b.box([12, 5, 3], [12, 5, 9], Mat.EARTH);
  return {
    level: b.build({
      id: "secret-1", name: "The Golden Burrow", world: "meadow", tod: "night",
      hint: "You found the secret burrow! Grab everything that glitters.",
      entrances: [{ pos: P(4, 8, 6), facing: Dir.PX }], exits: [{ pos: P(23, 5, 6) }],
      hazards: [
        { kind: "golden", pos: P(8, 5, 6) }, { kind: "golden", pos: P(16, 5, 6) },
        { kind: "collectible", pos: P(10, 5, 6) }, { kind: "collectible", pos: P(14, 5, 6) },
        { kind: "collectible", pos: P(18, 5, 6) }, { kind: "collectible", pos: P(20, 5, 6) },
        { kind: "collectible", pos: P(6, 5, 4) }, { kind: "collectible", pos: P(6, 5, 8) },
      ],
      lemmings: 10, saveQuota: 5, releaseInterval: 50, skills: { turner: 2, blocker: 1 }, timeLimit: 2 * 60 * S, parTime: 30 * S,
    }),
    solution: { rules: [] },
  };
}

export const SECRET = [goldenBurrow()];

// ─── Twist levels: crumbling floors, conveyor belts, and the Snorlump ─────

function holdYourBreath(): LevelDef {
  const b = new LevelBuilder(32, 14, 13);
  slab(b, 1, 12, 4, 8, 4, 3, 71);
  slab(b, 20, 30, 4, 8, 4, 3, 72);
  b.box([13, 3, 5], [19, 4, 7], Mat.CRUMBLE);
  b.box([1, 5, 4], [1, 6, 8], Mat.STONE);
  b.box([30, 5, 4], [30, 6, 8], Mat.STONE);
  b.box([8, 5, 4], [8, 6, 8], Mat.STONE);
  b.box([9, 4, 5], [12, 4, 7], Mat.STONE);
  return {
    level: b.build({
      id: "storm-3", name: "Hold Your Breath", world: "storm", tod: "dusk",
      hint: "The old bridge crumbles behind every step. Cross together, or not at all.",
      entrances: [{ pos: P(9, 8, 6), facing: Dir.PX }], exits: [{ pos: P(26, 5, 6) }],
      hazards: [{ kind: "collectible", pos: P(16, 5, 6) }, { kind: "golden", pos: P(23, 5, 6) }],
      lemmings: 10, saveQuota: 7, releaseInterval: 30, skills: { blocker: 1, bomber: 1 }, timeLimit: 3 * 60 * S, parTime: 40 * S,
    }),
    solution: {
      rules: [{ skill: "blocker", at: P(11, 5, 6), facing: Dir.PX }],
      inputs: [{ tick: 400, kind: "assign", lemming: 0, skill: "bomber" }],
    },
  };
}

function beltLine(): LevelDef {
  const b = new LevelBuilder(26, 14, 16);
  b.box([1, 0, 4], [19, 1, 8], Mat.METAL);
  b.box([16, 0, 9], [18, 1, 14], Mat.METAL);
  b.box([1, 2, 4], [1, 3, 8], Mat.METAL);
  return {
    level: b.build({
      id: "clock-3", name: "Belt Line", world: "clockwork", tod: "golden",
      hint: "The belts never stop. Where will a signpost send them?",
      entrances: [{ pos: P(3, 5, 6), facing: Dir.PX }], exits: [{ pos: P(16, 2, 13) }],
      hazards: [
        { kind: "conveyor", pos: P(4, 2, 5), size: P(10, 1, 3), dir: Dir.PX },
        { kind: "collectible", pos: P(17, 2, 10) },
      ],
      lemmings: 10, saveQuota: 8, releaseInterval: 50, skills: { turner: 1, blocker: 1 }, timeLimit: 3 * 60 * S, parTime: 35 * S,
    }),
    solution: { rules: [{ skill: "turner", at: P(17, 2, 6), facing: Dir.PX, param: 1 }] },
  };
}

function sleepingLump(): LevelDef {
  const b = new LevelBuilder(30, 14, 16);
  slab(b, 1, 28, 2, 12, 4, 3, 81);
  b.box([1, 5, 2], [1, 6, 12], Mat.STONE);
  b.box([28, 5, 2], [28, 6, 12], Mat.STONE);
  b.box([7, 5, 5], [24, 5, 5], Mat.STONE);
  return {
    level: b.build({
      id: "garden-3", name: "Let Sleeping Lumps Lie", world: "garden", tod: "dusk",
      hint: "Shh! A crowd will wake the Snorlump. Find a quieter way round, and bring the golden VIP home.",
      entrances: [{ pos: P(4, 8, 7), facing: Dir.PX }], exits: [{ pos: P(26, 5, 7) }],
      vips: [4],
      hazards: [{ kind: "creature", pos: P(15, 5, 8) }, { kind: "collectible", pos: P(15, 5, 3) }],
      lemmings: 10, saveQuota: 7, releaseInterval: 22, skills: { turner: 3, blocker: 1 }, timeLimit: 3 * 60 * S, parTime: 45 * S,
    }),
    solution: {
      rules: [
        { skill: "turner", at: P(6, 5, 7), facing: Dir.PX, param: 0 },
        { skill: "turner", at: P(5, 5, 2), facing: Dir.NZ, param: 1 },
        { skill: "turner", at: P(27, 5, 3), facing: Dir.PX, param: 1 },
      ],
    },
  };
}

export const TWISTS = [holdYourBreath(), beltLine(), sleepingLump()];
