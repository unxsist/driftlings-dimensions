import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { encodeInputs, levelToJSON } from "@lr/sim";
import { b64, runBody, solvedReplay, startTestServer, type TestServer } from "./helpers";

let s: TestServer;
beforeAll(async () => {
  s = await startTestServer();
});
afterAll(async () => {
  await s.close();
});

describe("UGC publishing", () => {
  const { level, inputs, ticks } = solvedReplay("meadow-2");
  const json = levelToJSON(level);

  it("rejects a publish without a valid clear", async () => {
    const { token } = await s.anon();
    const none = await s.req("POST", "/api/levels", { token, body: { name: "No Replay", level: json } });
    expect(none.status).toBe(400);
    const empty = await s.req("POST", "/api/levels", { token, body: { name: "Lazy Level", level: json, replay: { inputs: "", ticks } } });
    expect(empty.status).toBe(422);
    expect(empty.body.error).toBe("not_cleared");
    // A valid clear on a *different* level doesn't count either.
    const other = solvedReplay("meadow-3");
    const wrong = b64(encodeInputs(other.inputs));
    const mismatch = await s.req("POST", "/api/levels", { token, body: { name: "Wrong Replay", level: json, replay: { inputs: wrong, ticks: Math.min(other.ticks, level.timeLimit) } } });
    expect([400, 422]).toContain(mismatch.status);
  });

  it("rejects oversized or invalid levels", async () => {
    const { token } = await s.anon();
    const replay = { inputs: b64(encodeInputs(inputs)), ticks };
    const big = await s.req("POST", "/api/levels", { token, body: { name: "Huge", level: { ...json, size: [65, 10, 10] }, replay } });
    expect(big.status).toBe(413);
    const crowd = await s.req("POST", "/api/levels", { token, body: { name: "Crowd", level: { ...json, lemmings: 101 }, replay } });
    expect(crowd.status).toBe(400);
    const junk = await s.req("POST", "/api/levels", { token, body: { name: "Junk", level: { ...json, mat: "1:9" }, replay } });
    expect(junk.status).toBe(400);
  });

  it("publishes with a verified clear, lists, likes and plays", async () => {
    const author = await s.anon();
    const pub = await s.req("POST", "/api/levels", {
      token: author.token,
      body: { name: "My First Level", level: json, replay: { inputs: b64(encodeInputs(inputs)), ticks } },
    });
    expect(pub.status).toBe(201);
    const id: string = pub.body.level.id;
    expect(id).toMatch(/^ugc-\d+$/);

    const detail = await s.req("GET", `/api/levels/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.level.id).toBe(id);
    expect(detail.body.level.size).toEqual(json.size);
    expect(detail.body.author.id).toBe(author.player.id);

    const fan = await s.anon();
    const like = await s.req("POST", `/api/levels/${id}/like`, { token: fan.token });
    expect(like.body).toEqual({ liked: true, likes: 1 });
    const unlike = await s.req("POST", `/api/levels/${id}/like`, { token: fan.token });
    expect(unlike.body).toEqual({ liked: false, likes: 0 });
    await s.req("POST", `/api/levels/${id}/like`, { token: fan.token });
    const play = await s.req("POST", `/api/levels/${id}/play`, { token: fan.token });
    expect(play.body.plays).toBe(1);

    const list = await s.req("GET", "/api/levels?sort=top", { token: fan.token });
    expect(list.body.levels[0].id).toBe(id);
    expect(list.body.levels[0].likedByMe).toBe(true);
    expect((await s.req("GET", "/api/levels?sort=featured")).body.levels).toHaveLength(0);

    // Runs on the user level are verified against the stored level.
    const ugcLevel = { ...level, id };
    const run = await s.req("POST", "/api/runs", { token: fan.token, body: runBody(ugcLevel, inputs, ticks) });
    expect(run.status).toBe(201);
    expect(run.body.levelId).toBe(id);
  });
});
