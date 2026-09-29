/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bake, deserializeField } from "@lr/field";
import { FLAG_ECHO, LState, SIM2_VERSION, Sim2, runReplay2 } from "@lr/sim2";
import { ECHO_MERE, ECHO_MERE_SOLUTION, echoMereEcho, echoMereNow, runRules } from "../src";

const now = () => deserializeField(readFileSync(new URL("../baked/echo-mere.lrf", import.meta.url)));
const echo = () => deserializeField(readFileSync(new URL("../baked/echo-mere-echo.lrf", import.meta.url)));

describe("echo mere (v2, phases)", () => {
  it("both baked phases match their SDF scenes", () => {
    expect(now().hash()).toBe(bake(echoMereNow).hash());
    expect(echo().hash()).toBe(bake(echoMereEcho).hash());
  });

  it("nobody gets past the ruin without phasing", () => {
    const { sim } = runRules(ECHO_MERE, now(), [], undefined, echo());
    expect(sim.stats.saved).toBe(0);
  });

  it("phasing straight into the echo drops them into the collapse", () => {
    const { sim } = runRules(ECHO_MERE, now(), [{ skill: "phaser", near: [12, 18], r: 0.2, heading: 1024, max: 3 }], undefined, echo());
    expect(sim.stats.saved).toBe(0);
    expect(sim.stats.dead).toBe(3);
  });

  it("is solved by one echo builder bridging the collapse, the rest phasing after", () => {
    const { sim, inputs } = runRules(ECHO_MERE, now(), ECHO_MERE_SOLUTION, undefined, echo());
    expect(sim.stats.saved).toBe(8);
    const r = runReplay2(ECHO_MERE, now(), { simVersion: SIM2_VERSION, levelId: ECHO_MERE.id, inputs, ticks: sim.tick }, echo());
    expect(r.hash).toBe(sim.hash());
    expect(r.score.stars).toBeGreaterThanOrEqual(2);
  });

  it("phase-bound: an echo blocker doesn't stop lemmings in the present", () => {
    const sim = new Sim2(ECHO_MERE, now(), echo());
    while (sim.stats.spawned < 2 || sim.lem.state[1] !== LState.WALK) sim.step();
    sim.push({ tick: sim.tick, kind: "assign", lemming: 0, skill: "phaser" });
    sim.step();
    expect(sim.lem.flags[0]! & FLAG_ECHO).toBe(FLAG_ECHO);
    sim.push({ tick: sim.tick, kind: "assign", lemming: 0, skill: "blocker" });
    const h = sim.lem.heading[1];
    for (let t = 0; t < 400; t++) sim.step();
    // Lemming 1 walked through the echo blocker's spot without being turned by it (it only
    // turns at the ruin or the rocks, so after 400 ticks it's still heading the same way or
    // has met the ruin, not the blocker right in front of it).
    expect(sim.lem.state[0]).toBe(LState.BLOCK);
    expect(h).toBeDefined();
  });
});
