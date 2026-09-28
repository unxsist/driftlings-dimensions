import { Dir, LevelBuilder, Mat, type Level } from "@lr/sim";
import type { Solution } from "./script";
import { P, slab } from "./shapes";

const S = 60;
const W = "meadow";

export interface LevelDef {
  level: Level;
  solution: Solution;
}

function firstSteps(): LevelDef {
  const b = new LevelBuilder(30, 14, 15);
  slab(b, 2, 27, 4, 10, 4, 4, 1);
  b.box([12, 5, 6], [14, 5, 8], Mat.EARTH);
  b.box([18, 5, 6], [21, 5, 8], Mat.EARTH);
  b.box([19, 6, 6], [20, 6, 8], Mat.EARTH);
  b.box([2, 5, 4], [2, 6, 10], Mat.STONE);
  return {
    level: b.build({
      id: "meadow-1", name: "First Steps", world: W, tod: "golden",
      hint: "Lemmings walk on their own. Just watch, and enjoy the view.",
      entrances: [{ pos: P(5, 8, 7), facing: Dir.PX }], exits: [{ pos: P(25, 5, 7) }],
      hazards: [{ kind: "collectible", pos: P(16, 5, 7) }],
      lemmings: 10, saveQuota: 7, releaseInterval: 70, skills: {}, timeLimit: 3 * 60 * S, parTime: 40 * S,
    }),
    solution: { rules: [] },
  };
}

function stairway(): LevelDef {
  const b = new LevelBuilder(30, 16, 15);
  slab(b, 1, 28, 4, 10, 4, 4, 2);
  b.box([16, 5, 4], [28, 7, 10], Mat.EARTH);
  b.box([16, 5, 4], [16, 7, 10], Mat.STONE);
  b.box([1, 5, 4], [1, 6, 10], Mat.STONE);
  return {
    level: b.build({
      id: "meadow-2", name: "Stairway", world: W, tod: "noon",
      hint: "The wall is too high. Pick Builder (5) and click a lemming a few steps before the wall.",
      entrances: [{ pos: P(4, 8, 7), facing: Dir.PX }], exits: [{ pos: P(25, 8, 7) }],
      hazards: [{ kind: "collectible", pos: P(21, 8, 7) }],
      lemmings: 12, saveQuota: 10, releaseInterval: 80, skills: { builder: 2 }, timeLimit: 3 * 60 * S, parTime: 55 * S,
    }),
    solution: { rules: [{ skill: "builder", at: P(13, 5, 7), facing: Dir.PX }] },
  };
}

function digIt(): LevelDef {
  const b = new LevelBuilder(28, 14, 15);
  b.box([1, 0, 4], [26, 1, 10], Mat.STONE);
  b.box([1, 4, 4], [26, 6, 10], Mat.EARTH);
  b.box([1, 2, 4], [1, 3, 10], Mat.STONE);
  b.box([26, 2, 4], [26, 3, 10], Mat.STONE);
  b.box([1, 2, 4], [26, 3, 4], Mat.STONE);
  b.box([1, 2, 10], [26, 3, 10], Mat.STONE);
  b.box([2, 7, 4], [2, 8, 10], Mat.STONE);
  b.box([25, 7, 4], [25, 8, 10], Mat.STONE);
  return {
    level: b.build({
      id: "meadow-3", name: "Dig It", world: W, tod: "dawn",
      hint: "The exit is underground. Diggers (7) dig straight down.",
      entrances: [{ pos: P(6, 10, 7), facing: Dir.PX }], exits: [{ pos: P(21, 2, 7) }],
      hazards: [{ kind: "collectible", pos: P(4, 2, 7) }],
      lemmings: 10, saveQuota: 8, releaseInterval: 70, skills: { digger: 2 }, timeLimit: 3 * 60 * S, parTime: 50 * S,
    }),
    solution: { rules: [{ skill: "digger", at: P(12, 7, 7) }] },
  };
}

function holdTheLine(): LevelDef {
  const b = new LevelBuilder(30, 14, 15);
  slab(b, 1, 20, 4, 10, 4, 4, 3);
  b.box([1, 5, 4], [1, 6, 10], Mat.STONE);
  return {
    level: b.build({
      id: "meadow-4", name: "Hold the Line", world: W, tod: "golden",
      hint: "They're heading for the edge! Blockers (4) turn everyone around.",
      entrances: [{ pos: P(9, 8, 7), facing: Dir.PX }], exits: [{ pos: P(3, 5, 7) }],
      hazards: [{ kind: "collectible", pos: P(19, 5, 7) }, { kind: "golden", pos: P(17, 5, 7) }],
      lemmings: 12, saveQuota: 10, releaseInterval: 70, skills: { blocker: 1 }, timeLimit: 3 * 60 * S, parTime: 45 * S,
    }),
    solution: { rules: [{ skill: "blocker", at: P(12, 5, 7) }] },
  };
}

function breakThrough(): LevelDef {
  const b = new LevelBuilder(30, 14, 15);
  slab(b, 1, 28, 4, 10, 4, 4, 4);
  b.box([14, 5, 4], [17, 8, 10], Mat.EARTH);
  b.box([1, 5, 4], [1, 6, 10], Mat.STONE);
  b.box([28, 5, 4], [28, 6, 10], Mat.STONE);
  return {
    level: b.build({
      id: "meadow-5", name: "Break Through", world: W, tod: "noon",
      hint: "Bashers (6) tunnel horizontally through soft earth.",
      entrances: [{ pos: P(4, 8, 7), facing: Dir.PX }], exits: [{ pos: P(24, 5, 7) }],
      hazards: [{ kind: "collectible", pos: P(16, 9, 7) }],
      lemmings: 12, saveQuota: 10, releaseInterval: 70, skills: { basher: 2, builder: 1 }, timeLimit: 3 * 60 * S, parTime: 50 * S,
    }),
    solution: { rules: [{ skill: "basher", at: P(13, 5, 7), facing: Dir.PX }] },
  };
}

function umbrellaDrop(): LevelDef {
  const b = new LevelBuilder(30, 22, 15);
  slab(b, 1, 12, 5, 9, 15, 5, 5);
  b.box([1, 16, 5], [1, 17, 9], Mat.STONE);
  slab(b, 8, 28, 3, 11, 2, 2, 6);
  b.box([28, 3, 3], [28, 4, 11], Mat.STONE);
  return {
    level: b.build({
      id: "meadow-6", name: "Umbrella Drop", world: W, tod: "dusk",
      hint: "A long way down. Floaters (2) open a tiny umbrella.",
      entrances: [{ pos: P(4, 19, 7), facing: Dir.PX }], exits: [{ pos: P(24, 3, 7) }],
      hazards: [{ kind: "collectible", pos: P(14, 3, 7) }],
      lemmings: 10, saveQuota: 7, releaseInterval: 80, skills: { floater: 8 }, timeLimit: 3 * 60 * S, parTime: 60 * S,
    }),
    solution: { rules: [{ skill: "floater", at: P(9, 16, 7), max: 8 }] },
  };
}

function twoWorlds(): LevelDef {
  const b = new LevelBuilder(30, 14, 15);
  slab(b, 1, 28, 4, 10, 4, 4, 7);
  b.clear([18, 3, 4], [20, 4, 10]);
  b.phaseB([18, 4, 6], [20, 4, 8], Mat.EARTH);
  b.phaseA([13, 5, 4], [13, 7, 10], Mat.STONE);
  b.box([1, 5, 4], [1, 6, 10], Mat.STONE);
  b.box([28, 5, 4], [28, 6, 10], Mat.STONE);
  return {
    level: b.build({
      id: "meadow-7", name: "Two Worlds", world: W, tod: "golden",
      hint: "Some things only exist in one world. Press Tab to peek, and use Shifters (9) to cross over.",
      entrances: [{ pos: P(4, 8, 7), facing: Dir.PX }], exits: [{ pos: P(25, 5, 7) }],
      hazards: [{ kind: "collectible", pos: P(19, 5, 7) }],
      lemmings: 8, saveQuota: 6, releaseInterval: 90, skills: { shifter: 8 }, timeLimit: 3 * 60 * S, parTime: 60 * S,
    }),
    solution: { rules: [{ skill: "shifter", at: P(9, 5, 7), max: 8 }] },
  };
}

function upTheWall(): LevelDef {
  const b = new LevelBuilder(28, 20, 15);
  slab(b, 3, 20, 4, 10, 4, 4, 8);
  b.box([20, 5, 4], [21, 16, 10], Mat.STONE);
  b.box([19, 13, 4], [19, 13, 10], Mat.STONE);
  return {
    level: b.build({
      id: "meadow-8", name: "Up the Wall", world: W, tod: "noon",
      hint: "Gravity pads make walls into floors. Get the lemmings to the pad, and remember the drop behind you.",
      entrances: [{ pos: P(10, 8, 7), facing: Dir.NX }], exits: [{ pos: P(19, 11, 7) }],
      hazards: [
        { kind: "gravityPad", pos: P(19, 5, 7), dir: Dir.PX },
        { kind: "golden", pos: P(19, 9, 7) },
      ],
      lemmings: 12, saveQuota: 10, releaseInterval: 70, skills: { blocker: 1, gravitator: 2 }, timeLimit: 3 * 60 * S, parTime: 45 * S,
    }),
    solution: { rules: [{ skill: "blocker", at: P(6, 5, 7) }] },
  };
}

function impossibleBridge(): LevelDef {
  const b = new LevelBuilder(30, 14, 15);
  slab(b, 1, 11, 4, 10, 4, 4, 9);
  slab(b, 18, 28, 4, 10, 4, 4, 10);
  b.box([1, 5, 4], [1, 6, 10], Mat.STONE);
  b.box([28, 5, 4], [28, 6, 10], Mat.STONE);
  return {
    level: b.build({
      id: "meadow-9", name: "Impossible Bridge", world: W, tod: "dusk",
      hint: "Rotate the view (Q / E). From the right angle, the gap is not a gap.",
      entrances: [{ pos: P(5, 8, 7), facing: Dir.PX }], exits: [{ pos: P(24, 5, 7) }],
      links: [{ snap: 1, from: P(11, 5, 7), dir: Dir.PX, to: P(18, 5, 7) }],
      hazards: [{ kind: "golden", pos: P(21, 5, 7) }],
      lemmings: 10, saveQuota: 8, releaseInterval: 70, skills: {}, timeLimit: 3 * 60 * S, parTime: 40 * S,
    }),
    solution: { rules: [], inputs: [{ tick: 0, kind: "snap", snap: 1 }] },
  };
}

function crossroads(): LevelDef {
  const b = new LevelBuilder(26, 14, 26);
  slab(b, 1, 24, 11, 14, 4, 3, 11);
  slab(b, 11, 14, 1, 24, 4, 3, 12);
  b.box([1, 5, 11], [1, 6, 14], Mat.STONE);
  return {
    level: b.build({
      id: "meadow-10", name: "Crossroads", world: W, tod: "golden",
      hint: "Signposts (8) point walkers left or right. Right-click assigns a left-pointing sign.",
      entrances: [{ pos: P(4, 8, 12), facing: Dir.PX }], exits: [{ pos: P(12, 5, 22) }, { pos: P(13, 5, 3), secret: true }],
      hazards: [{ kind: "collectible", pos: P(12, 5, 18) }],
      lemmings: 12, saveQuota: 9, releaseInterval: 70, skills: { turner: 2, blocker: 1 }, timeLimit: 3 * 60 * S, parTime: 50 * S,
    }),
    solution: { rules: [{ skill: "turner", at: P(13, 5, 12), facing: Dir.PX, param: 1 }] },
  };
}

export const MEADOW: LevelDef[] = [
  firstSteps(), stairway(), digIt(), holdTheLine(), breakThrough(), umbrellaDrop(), twoWorlds(), upTheWall(), impossibleBridge(), crossroads(),
];
