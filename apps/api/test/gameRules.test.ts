/// <reference types="node" />
// The real game rules (pathsim and levels3) behind the API: every campaign level's reference
// solution verifies, survives the JSON round trip community levels go through, and plays end to
// end through the routes.
import { describe, expect, it } from "vitest";
import { PathSim, SIM_VERSION, encodeReplay, fingerprint, score3, type Input, type PathLevel } from "@driftlings/pathsim";
import { compile, parseSpec } from "@driftlings/levels3";
import { campaignFromDisk } from "../src/adapters/nodeEnv";
import { realGameRules, solutionRun } from "../src/gameRules";
import { setup } from "./helpers";

describe("the real game rules", () => {
  const load = async () => ({ rules: realGameRules(campaignFromDisk()), solutionRun });

  it("verifies every campaign level's reference solution, also after a JSON round trip", async () => {
    const { rules, solutionRun } = await load();
    for (const file of rules.campaignKeys) {
      const spec = parseSpec(campaignFromDisk().read(file)!);
      expect(rules.validate(spec).filter((p) => p.level === "error"), file).toEqual([]);
      const prepared = rules.campaignLevel(file)!;
      const { replay, claimed } = solutionRun(rules, spec);
      const verdict = rules.verify(prepared.level, rules.decodeReplay(replay, prepared.level));
      expect(verdict.passed, file).toBe(true);
      expect({ saved: verdict.saved, score: verdict.score, ticks: verdict.ticks }).toEqual(claimed);
      // Community levels are stored as JSON: the round trip must change nothing.
      const stored = JSON.parse(JSON.stringify(prepared.level));
      expect(rules.compile(spec).fingerprint).toBe(prepared.fingerprint);
      expect(fingerprint(stored as PathLevel), file).toBe(prepared.fingerprint);
      expect(rules.verify(stored, rules.decodeReplay(replay, prepared.level))).toEqual(verdict);
    }
  });

  it("serves a real run and a real publish end to end", async () => {
    const { rules, solutionRun } = await load();
    const h = await setup({ game: rules });
    const a = await h.anon();
    const file = rules.campaignKeys[0]!;
    const spec = parseSpec(campaignFromDisk().read(file)!);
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
    // A client on an older sim is told to update; a number for the version works too.
    const old = await h.call("POST", "/api/runs", { token: b.token, body: { levelKey: `c:${file}`, replay, claimed, simVersion: 0, fingerprint } });
    expect(old.json).toMatchObject({ error: "sim_outdated", simVersion: rules.simVersion });
    expect((await h.call("POST", "/api/runs", { token: b.token, body: { levelKey: `c:${file}`, replay, claimed, simVersion: Number(rules.simVersion), fingerprint } })).status).toBe(200);
  });

  it("refuses broken levels, idle clears and mangled replays under the real rules", async () => {
    const { rules, solutionRun } = await load();
    const h = await setup({ game: rules });
    const a = await h.anon();
    const file = rules.campaignKeys[0]!;
    const spec = parseSpec(campaignFromDisk().read(file)!);
    const { replay, claimed } = solutionRun(rules, spec);
    const publish = (body: Record<string, unknown>) => h.call("POST", "/api/levels", { token: a.token, body: { spec, replay, claimed, simVersion: rules.simVersion, ...body } });

    // Two homes: levels3's validate says no.
    const exits = Object.entries(spec.nodes).filter(([, n]) => n.exit);
    const twoHomes = { ...spec, nodes: { ...spec.nodes, home2: { ...exits[0]![1], at: [exits[0]![1].at[0] + 3, exits[0]![1].at[1]] as [number, number] } } };
    const broken = await publish({ spec: twoHomes });
    expect(broken.status).toBe(422);
    expect(broken.json.error).toBe("invalid_level");
    expect(broken.json.problems.some((p: { level: string }) => p.level === "error")).toBe(true);

    // Doing nothing loses the level: no clear, no publish.
    const idle = solutionRun(rules, { ...spec, solution: [] });
    const notCleared = await publish({ replay: idle.replay, claimed: idle.claimed });
    expect(notCleared.status).toBe(422);
    expect(notCleared.json.error).toBe("not_cleared");

    const mangled = await publish({ replay: `${replay},zzzz` });
    expect(mangled.status).toBe(400);
    expect(mangled.json.error).toBe("bad_replay");
    const lie = await publish({ claimed: { ...claimed, score: claimed.score + 10 } });
    expect(lie.json.error).toBe("score_mismatch");
  });

  it("ranks a run whose signpost was planted before the Driftlings were let out (an input at tick 0)", async () => {
    const { rules } = await load();
    const h = await setup({ game: rules });
    const a = await h.anon();
    const file = "first-steps";
    const prepared = rules.campaignLevel(file)!;
    const level = prepared.level as PathLevel;
    const spec = parseSpec(campaignFromDisk().read(file)!);
    const c = compile(spec);
    // Planned while they wait (the game settles it at once, so the signpost stands), then let out.
    const fork = c.nodeNames.indexOf("fork"), home = c.nodeNames.indexOf("home");
    const edge = level.edges.findIndex((e) => (e.a === fork && e.b === home) || (e.b === fork && e.a === home));
    const planned: Input = { tick: 0, kind: "post", node: fork, edge };
    const sim = new PathSim(level, 1);
    sim.push(planned);
    sim.settle();
    while (!sim.finished) sim.step();
    const replay = encodeReplay({ v: SIM_VERSION, seed: 1, ticks: sim.tick, inputs: [planned] });
    const claimed = { saved: sim.stats.saved, score: score3(level, sim.stats, sim.tick, sim.skills).total, ticks: sim.tick };
    const run = await h.call("POST", "/api/runs", { token: a.token, body: { levelKey: `c:${file}`, replay, claimed, simVersion: rules.simVersion, fingerprint: prepared.fingerprint } });
    expect(run.status, run.text).toBe(200);
    expect(run.json).toMatchObject({ passed: true, rank: 1 });
  });
});
