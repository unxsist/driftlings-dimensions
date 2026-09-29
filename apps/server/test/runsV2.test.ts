import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { encodeInputs } from "@lr/sim";
import { deserializeField } from "@lr/field";
import { SIM2_VERSION, runReplay2 } from "@lr/sim2";
import { MEADOW_BROOK, MEADOW_BROOK_SOLUTION, runRules } from "@lr/levels2";
import { b64, startTestServer, type TestServer } from "./helpers";

const field = () => deserializeField(new Uint8Array(readFileSync(fileURLToPath(import.meta.resolve("@lr/levels2/baked/meadow-brook.lrf")))));

describe("POST /api/v2/runs (verified in the worker pool)", () => {
  // Full replays in a worker: generous timeouts so a busy machine doesn't flake them.
  const SLOW = 30_000;
  let s: TestServer;
  let token: string;
  const { inputs, sim } = runRules(MEADOW_BROOK, field(), MEADOW_BROOK_SOLUTION);
  const ticks = sim.tick;
  const score = runReplay2(MEADOW_BROOK, field(), { simVersion: SIM2_VERSION, levelId: MEADOW_BROOK.id, inputs, ticks }).score.total;
  const body = { levelId: MEADOW_BROOK.id, simVersion: SIM2_VERSION, inputs: b64(encodeInputs(inputs as never)), ticks, claimedScore: score };

  beforeAll(async () => {
    s = await startTestServer();
    token = (await s.anon()).token;
  });
  afterAll(() => s.close());

  it("accepts the golden solution and ranks it", async () => {
    const r = await s.req("POST", "/api/v2/runs", { token, body });
    expect(r.status).toBe(200);
    expect(r.body.saved).toBe(10);
    expect(r.body.score).toBe(score);
    expect(r.body.rank).toBe(1);
  }, SLOW);

  it("rejects an inflated score and a tampered replay", async () => {
    expect((await s.req("POST", "/api/v2/runs", { token, body: { ...body, claimedScore: score + 1000 } })).status).toBe(409);
    const tampered = { ...body, inputs: b64(encodeInputs(inputs.slice(0, 1) as never)) };
    expect((await s.req("POST", "/api/v2/runs", { token, body: tampered })).status).toBe(409);
  }, SLOW);

});
