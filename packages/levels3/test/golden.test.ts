/// <reference types="node" />
// Golden numbers for the campaign: each level's gameplay fingerprint, and how its reference
// solution ends (the sim's hash, the score). A change that moves any of these changes how the
// game plays, so old replays and leaderboard scores stop verifying: bump SIM_VERSION, then
// regenerate with UPDATE_GOLDEN=1 npx vitest run packages/levels3/test/golden.test.ts
import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { SIM_VERSION, fingerprint, score3 } from "@driftlings/pathsim";
import { CAMPAIGN3, compile, parseSpec, runPlan } from "../src";

interface Golden {
  simVersion: number;
  levels: Record<string, { fingerprint: string; hash: number; score: number; saved: number; ticks: number }>;
}

const file = new URL("./golden.json", import.meta.url);
const update = process.env.UPDATE_GOLDEN === "1";

function measure(): Golden {
  const out: Golden = { simVersion: SIM_VERSION, levels: {} };
  for (const name of CAMPAIGN3) {
    const c = compile(parseSpec(readFileSync(new URL(`../levels/${name}.level.json5`, import.meta.url), "utf8")));
    const { sim } = runPlan(c, c.spec.solution ?? []);
    const sc = score3(c.level, sim.stats, sim.tick, sim.skills);
    out.levels[name] = { fingerprint: fingerprint(c.level), hash: sim.hash(), score: sc.total, saved: sim.stats.saved, ticks: sim.tick };
  }
  return out;
}

describe("golden campaign", () => {
  it.runIf(update)("regenerates golden.json", () => {
    writeFileSync(file, JSON.stringify(measure(), null, 2) + "\n");
  });

  it.skipIf(update)("every campaign level plays exactly as recorded", () => {
    const want = JSON.parse(readFileSync(file, "utf8")) as Golden;
    const got = measure();
    expect(got.simVersion).toBe(want.simVersion);
    expect(Object.keys(got.levels)).toEqual(Object.keys(want.levels));
    for (const name of CAMPAIGN3) expect({ name, ...got.levels[name] }).toEqual({ name, ...want.levels[name] });
  });
});
