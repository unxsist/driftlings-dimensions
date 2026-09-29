import { describe, expect, it } from "vitest";
import {
  Dir, LState, LevelBuilder, Mat, Simulation, SIM_VERSION, computeScore, decodeInputs, encodeInputs,
  levelFromJSON, levelToJSON, runReplay, turn, type Input, type Level,
} from "../src";

function corridor(opts: Partial<Level> = {}): Level {
  const b = new LevelBuilder(20, 8, 3);
  b.box([0, 0, 0], [19, 1, 2], Mat.EARTH);
  b.box([0, 0, 0], [0, 5, 2], Mat.STONE);
  return b.build({
    id: "t", name: "t", entrances: [{ pos: [2, 4, 1], facing: Dir.PX }], exits: [{ pos: [17, 2, 1] }],
    lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: {}, timeLimit: 60 * 60, parTime: 60 * 30, ...opts,
  });
}

function run(level: Level, inputs: Input[] = [], ticks = level.timeLimit): Simulation {
  const sim = new Simulation(level);
  const q = [...inputs];
  while (!sim.finished && sim.tick < ticks) {
    while (q.length && q[0]!.tick <= sim.tick) sim.push(q.shift()!);
    sim.step();
  }
  return sim;
}

describe("walker", () => {
  it("falls from the entrance, walks to the exit and is saved", () => {
    const sim = run(corridor());
    expect(sim.stats.saved).toBe(1);
    expect(sim.finished).toBe(true);
  });

  it("turns around at a two-high wall", () => {
    const b = new LevelBuilder(20, 8, 3);
    b.box([0, 0, 0], [19, 1, 2]);
    b.box([8, 2, 0], [8, 3, 2], Mat.STONE);
    const lv = b.build({ id: "w", name: "w", entrances: [{ pos: [4, 2, 1], facing: Dir.PX }], exits: [{ pos: [17, 2, 1] }],
      lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: {}, timeLimit: 60 * 20, parTime: 1 });
    const sim = run(lv);
    expect(sim.stats.saved).toBe(0);
    expect(sim.lem.x[0]).toBeLessThan(8);
  });

  it("steps up a single block", () => {
    const b = new LevelBuilder(20, 8, 3);
    b.box([0, 0, 0], [19, 1, 2]);
    b.box([8, 2, 0], [19, 2, 2]);
    const lv = b.build({ id: "s", name: "s", entrances: [{ pos: [4, 2, 1], facing: Dir.PX }], exits: [{ pos: [17, 3, 1] }],
      lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: {}, timeLimit: 60 * 60, parTime: 1 });
    expect(run(lv).stats.saved).toBe(1);
  });

  it("splats after a long fall but floats with a floater", () => {
    const b = new LevelBuilder(20, 20, 3);
    b.box([0, 0, 0], [19, 0, 2]);
    b.box([0, 12, 0], [6, 12, 2]);
    const base = { id: "f", name: "f", entrances: [{ pos: [2, 13, 1] as [number, number, number], facing: Dir.PX }], exits: [{ pos: [15, 1, 1] as [number, number, number] }],
      lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: { floater: 1 }, timeLimit: 60 * 60, parTime: 1 };
    const lv = b.build(base);
    expect(run(lv).stats.dead).toBe(1);
    const floated = run(lv, [{ tick: 60, kind: "assign", lemming: 0, skill: "floater" }]);
    expect(floated.stats.saved).toBe(1);
  });
});

describe("skills", () => {
  it("blocker turns other lemmings around", () => {
    const lv = corridor({ lemmings: 2, releaseInterval: 200, skills: { blocker: 1 } });
    const sim = run(lv, [{ tick: 150, kind: "assign", lemming: 0, skill: "blocker" }], 60 * 20);
    expect(sim.lem.state[0]).toBe(LState.BLOCK);
    expect(sim.stats.saved).toBe(0);
  });

  it("digger digs down through earth and stops on stone", () => {
    const b = new LevelBuilder(12, 10, 3);
    b.box([0, 0, 0], [11, 0, 2], Mat.STONE);
    b.box([0, 1, 0], [11, 5, 2], Mat.EARTH);
    const lv = b.build({ id: "d", name: "d", entrances: [{ pos: [2, 6, 1], facing: Dir.PX }], exits: [{ pos: [11, 9, 1] }],
      lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: { digger: 1 }, timeLimit: 60 * 30, parTime: 1 });
    const sim = run(lv, [{ tick: 80, kind: "assign", lemming: 0, skill: "digger" }], 60 * 12);
    expect(sim.lem.y[0]).toBe(1);
    expect(sim.stats.skillsUsed).toBe(1);
  });

  it("builder builds a staircase over a wall", () => {
    const b = new LevelBuilder(24, 12, 3);
    b.box([0, 0, 0], [23, 1, 2]);
    b.box([12, 2, 0], [12, 5, 2], Mat.STONE);
    const lv = b.build({ id: "b", name: "b", entrances: [{ pos: [3, 2, 1], facing: Dir.PX }], exits: [{ pos: [20, 2, 1] }],
      lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: { builder: 1 }, timeLimit: 60 * 60, parTime: 1 });
    const sim = run(lv, [{ tick: 60, kind: "assign", lemming: 0, skill: "builder" }]);
    expect(sim.stats.saved).toBe(1);
  });

  it("gravitator walks the lemming up a wall", () => {
    const b = new LevelBuilder(12, 12, 3);
    b.box([0, 0, 0], [11, 0, 2]);
    b.box([8, 1, 0], [8, 10, 2], Mat.STONE);
    const lv = b.build({ id: "g", name: "g", entrances: [{ pos: [2, 1, 1], facing: Dir.PX }], exits: [{ pos: [7, 8, 1] }],
      lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: { gravitator: 1 }, timeLimit: 60 * 60, parTime: 1 });
    const sim = run(lv, [{ tick: 50, kind: "assign", lemming: 0, skill: "gravitator" }]);
    expect(sim.lem.gravity[0]).toBe(Dir.PX);
    expect(sim.stats.saved).toBe(1);
  });

  it("shifter moves a lemming into the other phase", () => {
    const b = new LevelBuilder(20, 8, 3);
    b.box([0, 0, 0], [19, 1, 2]);
    b.phaseA([10, 2, 0], [10, 4, 2], Mat.STONE);
    const lv = b.build({ id: "p", name: "p", entrances: [{ pos: [3, 2, 1], facing: Dir.PX }], exits: [{ pos: [16, 2, 1] }],
      lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: { shifter: 1 }, timeLimit: 60 * 40, parTime: 1 });
    expect(run(lv).stats.saved).toBe(0);
    expect(run(lv, [{ tick: 60, kind: "assign", lemming: 0, skill: "shifter" }]).stats.saved).toBe(1);
  });

  it("turner rotates 90 degrees around up", () => {
    expect(turn(Dir.PX, Dir.NY, true)).toBe(Dir.PZ);
    expect(turn(Dir.PX, Dir.NY, false)).toBe(Dir.NZ);
  });

  it("perspective link only works from the right camera snap", () => {
    const b = new LevelBuilder(20, 8, 3);
    b.box([0, 0, 0], [7, 1, 2]);
    b.box([12, 0, 0], [19, 1, 2]);
    const lv = b.build({ id: "l", name: "l", entrances: [{ pos: [2, 2, 1], facing: Dir.PX }], exits: [{ pos: [16, 2, 1] }],
      lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: {}, timeLimit: 60 * 40, parTime: 1,
      links: [{ snap: 1, from: [7, 2, 1], dir: Dir.PX, to: [12, 2, 1] }] });
    expect(run(lv).stats.saved).toBe(0);
    expect(run(lv, [{ tick: 0, kind: "snap", snap: 1 }]).stats.saved).toBe(1);
  });

  it("nuke ends the level", () => {
    const lv = corridor({ lemmings: 5, releaseInterval: 30 });
    const sim = run(lv, [{ tick: 100, kind: "nuke" }]);
    expect(sim.finished).toBe(true);
    expect(sim.stats.dead + sim.stats.saved).toBe(sim.stats.spawned);
  });
});

describe("determinism & replay", () => {
  it("same inputs produce identical hashes, and snapshots restore exactly", () => {
    const lv = corridor({ lemmings: 10, releaseInterval: 20, skills: { digger: 2, builder: 2, bomber: 1 } });
    const inputs: Input[] = [
      { tick: 90, kind: "assign", lemming: 0, skill: "builder" },
      { tick: 140, kind: "assign", lemming: 2, skill: "digger" },
      { tick: 200, kind: "assign", lemming: 3, skill: "bomber" },
    ];
    const a = run(lv, inputs, 900);
    const b = run(lv, inputs, 900);
    expect(a.hash()).toBe(b.hash());

    const c = run(lv, inputs, 300);
    const snap = c.snapshot();
    for (let i = 0; i < 100; i++) c.step();
    const h1 = c.hash();
    c.restore(snap);
    for (let i = 0; i < 100; i++) c.step();
    expect(c.hash()).toBe(h1);
  });

  it("encodes inputs compactly and replays to the same score", () => {
    const lv = corridor({ lemmings: 3, releaseInterval: 30, skills: { builder: 1 } });
    const inputs: Input[] = [{ tick: 70, kind: "assign", lemming: 0, skill: "builder", param: 1 }, { tick: 5, kind: "snap", snap: 2 }];
    const dec = decodeInputs(encodeInputs(inputs));
    expect(dec).toEqual([...inputs].sort((a, b) => a.tick - b.tick));
    const r = runReplay(lv, { simVersion: SIM_VERSION, levelId: lv.id, inputs: dec, ticks: lv.timeLimit, rewinds: 0, perks: ["eagerFeet"] });
    expect(r.score.total).toBeGreaterThan(0);
    expect(levelFromJSON(levelToJSON(lv)).mat).toEqual(lv.mat);
  });

  it("scores combos and stars", () => {
    const s = computeScore({ stats: { spawned: 3, saved: 3, dead: 0, secretSaved: 0, skillsUsed: 0, gems: 1, golden: 0, exitTicks: [100, 130, 160], vipSaved: 0, vipLost: 0 },
      lemmings: 3, saveQuota: 2, ticks: 600, parTime: 1200, skillsAllowed: 2 });
    expect(s.bestChain).toBe(3);
    expect(s.stars).toBe(3);
    expect(s.timeMult).toBe(2);
  });
});

describe("signpost", () => {
  it("steers walkers 90 degrees into a side lane", () => {
    const b = new LevelBuilder(16, 6, 12);
    b.box([0, 0, 4], [15, 0, 4]);
    b.box([8, 0, 4], [8, 0, 11]);
    const lv = b.build({ id: "sp", name: "sp", entrances: [{ pos: [1, 1, 4], facing: Dir.PX }], exits: [{ pos: [8, 1, 10] }],
      lemmings: 3, saveQuota: 2, releaseInterval: 60, skills: { turner: 1 }, timeLimit: 60 * 60, parTime: 1 });
    // Lemming 0 walks from x=1 to x=9 then plants a sign pointing +Z (right of +X is +Z).
    const sim = new Simulation(lv);
    let assigned = false;
    while (!sim.finished && sim.tick < lv.timeLimit) {
      if (!assigned && sim.stats.spawned > 0 && sim.lem.x[0] === 9 && sim.lem.state[0] === LState.WALK) {
        sim.push({ tick: sim.tick, kind: "assign", lemming: 0, skill: "turner", param: 1 });
        assigned = true;
      }
      sim.step();
    }
    expect(sim.stats.saved).toBe(2);
  });
});

describe("twists", () => {
  const base = { id: "tw", name: "tw", lemmings: 1, saveQuota: 1, releaseInterval: 60, skills: {}, timeLimit: 60 * 40, parTime: 1 } as const;

  it("crumbling blocks vanish after being walked over", () => {
    const b = new LevelBuilder(20, 8, 3);
    b.box([0, 0, 0], [19, 1, 2]);
    b.box([8, 1, 1], [10, 1, 1], Mat.CRUMBLE);
    const lv = b.build({ ...base, entrances: [{ pos: [2, 2, 1], facing: Dir.PX }], exits: [{ pos: [17, 2, 1] }] });
    const sim = run(lv);
    expect(sim.stats.saved).toBe(1);
    expect(sim.grid.get(9, 1, 1)).toBe(Mat.AIR);
  });

  it("conveyors carry lemmings", () => {
    const b = new LevelBuilder(20, 8, 3);
    b.box([0, 0, 0], [19, 1, 2]);
    b.box([12, 2, 0], [12, 3, 2], Mat.STONE);
    // Walker turns at the wall and would walk back left; the belt keeps pushing +X toward an exit past a gap in the wall row.
    const lv = b.build({ ...base, entrances: [{ pos: [4, 2, 1], facing: Dir.NX }], exits: [{ pos: [10, 2, 1] }],
      hazards: [{ kind: "conveyor", pos: [1, 2, 1], size: [11, 1, 1], dir: Dir.PX }] });
    expect(run(lv).stats.saved).toBe(1);
  });

  it("losing a VIP fails the level even when the quota is met", () => {
    const b = new LevelBuilder(20, 20, 3);
    b.box([0, 0, 0], [19, 0, 2]);
    b.box([0, 12, 0], [6, 12, 2]);
    const lv = b.build({ ...base, lemmings: 2, saveQuota: 1, vips: [0], entrances: [{ pos: [2, 13, 1], facing: Dir.PX }], exits: [{ pos: [15, 1, 1] }], skills: { floater: 1 } });
    const sim = run(lv, [{ tick: 150, kind: "assign", lemming: 1, skill: "floater" }]);
    expect(sim.stats.vipLost).toBe(1);
    expect(sim.stats.saved).toBe(1);
    expect(computeScore({ stats: sim.stats, lemmings: 2, saveQuota: 1, ticks: sim.tick, parTime: 1, skillsAllowed: 1 }).passed).toBe(false);
  });

  it("the creature sleeps through a single walker but wakes for a crowd", () => {
    const b = new LevelBuilder(24, 8, 3);
    b.box([0, 0, 0], [23, 1, 2]);
    const one = b.build({ ...base, entrances: [{ pos: [2, 2, 1], facing: Dir.PX }], exits: [{ pos: [20, 2, 1] }], hazards: [{ kind: "creature", pos: [10, 3, 0] }] });
    expect(run(one).stats.saved).toBe(1);
    const crowd = b.build({ ...base, lemmings: 6, saveQuota: 1, releaseInterval: 8, entrances: [{ pos: [2, 2, 1], facing: Dir.PX }], exits: [{ pos: [20, 2, 1] }], hazards: [{ kind: "creature", pos: [10, 2, 0] }] });
    const sim = run(crowd);
    expect(sim.stats.dead).toBeGreaterThan(0);
  });
});
