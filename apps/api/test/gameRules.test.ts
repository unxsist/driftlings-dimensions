/// <reference types="node" />
// TODO(merge): the real game rules need the sim track's pathsim and levels3 additions. Until they
// are in, this suite skips itself; after the merge it must run (and pass) with `pnpm test:api`.
import { describe, expect, it } from "vitest";
import * as pathsim from "@driftlings/pathsim";
import * as levels3 from "@driftlings/levels3";
import { campaignFromDisk } from "../src/adapters/nodeEnv";
import { setup } from "./helpers";

const ready = ["SIM_VERSION", "fingerprint", "encodeReplay", "decodeReplay", "verifyReplay"].every((k) => k in pathsim) && "validate" in levels3;

describe.skipIf(!ready)("the real game rules", () => {
  const load = async () => {
    const { realGameRules, solutionRun } = await import("../src/gameRules");
    return { rules: realGameRules(campaignFromDisk()), solutionRun };
  };

  it("verifies every campaign level's reference solution, also after a JSON round trip", async () => {
    const { rules, solutionRun } = await load();
    for (const file of rules.campaignKeys) {
      const spec = levels3.parseSpec(campaignFromDisk().read(file)!);
      expect(rules.validate(spec).filter((p) => p.level === "error"), file).toEqual([]);
      const prepared = rules.campaignLevel(file)!;
      const { replay, claimed } = solutionRun(rules, spec);
      const verdict = rules.verify(prepared.level, rules.decodeReplay(replay));
      expect(verdict.passed, file).toBe(true);
      expect({ saved: verdict.saved, score: verdict.score, ticks: verdict.ticks }).toEqual(claimed);
      // Community levels are stored as JSON: the round trip must change nothing.
      const stored = JSON.parse(JSON.stringify(prepared.level));
      expect(rules.compile(spec).fingerprint).toBe(prepared.fingerprint);
      expect((pathsim as any).fingerprint(stored), file).toBe(prepared.fingerprint);
      expect(rules.verify(stored, rules.decodeReplay(replay))).toEqual(verdict);
    }
  });

  it("serves a real run and a real publish end to end", async () => {
    const { rules, solutionRun } = await load();
    const h = await setup({ game: rules });
    const a = await h.anon();
    const file = rules.campaignKeys[0]!;
    const spec = levels3.parseSpec(campaignFromDisk().read(file)!);
    const { replay, claimed } = solutionRun(rules, spec);
    const fingerprint = rules.campaignLevel(file)!.fingerprint;
    const run = await h.call("POST", "/api/runs", { token: a.token, body: { levelKey: `c:${file}`, replay, claimed, simVersion: rules.simVersion, fingerprint } });
    expect(run.status, run.text).toBe(200);
    expect(run.json).toMatchObject({ passed: true, rank: 1 });

    const pub = await h.call("POST", "/api/levels", { token: a.token, body: { spec, replay, claimed, simVersion: rules.simVersion } });
    expect(pub.status, pub.text).toBe(201);
    expect(pub.json.fingerprint).toBe(fingerprint);
    const b = await h.anon();
    const again = await h.call("POST", "/api/runs", { token: b.token, body: { levelKey: `u:${pub.json.code}`, replay, claimed, simVersion: rules.simVersion, fingerprint } });
    expect(again.status, again.text).toBe(200);
  });
});
