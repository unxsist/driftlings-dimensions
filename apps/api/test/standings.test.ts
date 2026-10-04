/// <reference types="node" />
import { describe, expect, it } from "vitest";
import { setup, type Harness } from "./helpers";

/**
 * The campaign boards over many levels (fake rules: 8 Driftlings, quota 5, stars at 5500 and
 * 7000; a run scores saved × 1000 plus a speed bonus of (36000 − ticks) / 10). So 8 home in 3000
 * ticks is 11300 (3 stars), 5 home in 30000 ticks 5600 (2 stars), 5 home in 35000 ticks 5100 (1).
 */
async function run(h: Harness, token: string, file: string, ticks: number, saved: number) {
  const r = await h.call("POST", "/api/runs", { token, body: h.campaignRun(file, ticks, saved) });
  expect(r.status, r.text).toBe(200);
  return r.json;
}

describe("campaign boards", () => {
  it("ranks the overall board by stars, then total score", async () => {
    const h = await setup();
    const [a, b, c] = [await h.anon(), await h.anon(), await h.anon()];
    // a: two levels, 3 + 1 stars = 4. b: one level, 3 stars, but the best score there. c: 2 + 2 = 4, less score than a.
    await run(h, a.token, "first-steps", 3000, 8);
    await run(h, a.token, "glimmer-mine", 35000, 5);
    await run(h, b.token, "first-steps", 1000, 8);
    await run(h, c.token, "first-steps", 30000, 5);
    await run(h, c.token, "glimmer-mine", 29000, 5);

    const r = await h.call("GET", "/api/standings/overall", { token: a.token });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ scope: "overall", levels: 3, maxStars: 9, total: 3 });
    const rows = r.json.top.map((e: any) => [e.name === a.player.name ? "a" : e.name === b.player.name ? "b" : "c", e.stars, e.levels]);
    // a and c tie on 4 stars; a's 11300 + 5100 beats c's 5600 + 5700.
    expect(rows).toEqual([["a", 4, 2], ["c", 4, 2], ["b", 3, 1]]);
    expect(r.json.me).toMatchObject({ rank: 1, playerId: a.player.id, score: 11300 + 5100 });
  });

  it("has a board per world, and none for a world without campaign levels", async () => {
    const h = await setup();
    const a = await h.anon(), b = await h.anon();
    await run(h, a.token, "first-steps", 3000, 8);
    await run(h, b.token, "glimmer-mine", 3000, 8);
    const meadow = await h.call("GET", "/api/standings/world/meadow");
    expect(meadow.json).toMatchObject({ scope: "world:meadow", levels: 2, maxStars: 6, total: 1 });
    expect(meadow.json.top[0].playerId).toBe(a.player.id);
    const crystal = await h.call("GET", "/api/standings/world/crystal");
    expect(crystal.json.top.map((e: any) => e.playerId)).toEqual([b.player.id]);
    expect((await h.call("GET", "/api/standings/world/cloud")).status).toBe(404);
    expect((await h.call("GET", "/api/standings/world/nowhere")).status).toBe(404);
  });

  it("counts only verified runs on the levels as they are, by players in good standing", async () => {
    const h = await setup();
    const a = await h.anon(), b = await h.anon(), cheat = await h.anon();
    await run(h, a.token, "first-steps", 3000, 8);
    await run(h, b.token, "first-steps", 4000, 8);
    // A claim the server can't reproduce is refused and never reaches a board.
    const bad = h.campaignRun("first-steps", 3000, 8);
    const r = await h.call("POST", "/api/runs", { token: cheat.token, body: { ...bad, claimed: { ...bad.claimed, score: 99999 } } });
    expect(r.status).toBe(409);
    // A failed run (under the quota) isn't a clear.
    await run(h, cheat.token, "mind-the-gap", 3000, 2);
    let board = (await h.call("GET", "/api/standings/overall")).json;
    expect(board.top.map((e: any) => e.playerId)).toEqual([a.player.id, b.player.id]);

    // A banned player drops off at once (the cached board is forgotten).
    const admin = await h.anon();
    await h.makeAdmin(admin.player.id);
    expect((await h.call("POST", `/api/mod/players/${a.player.id}`, { token: admin.token, body: { action: "ban" } })).status).toBe(200);
    board = (await h.call("GET", "/api/standings/overall")).json;
    expect(board.top.map((e: any) => e.playerId)).toEqual([b.player.id]);

    // A run on an older version of the level (another fingerprint) doesn't count.
    await h.db.run("UPDATE best_scores SET fingerprint = 'old' WHERE player_id = ?", b.player.id);
    h.clock.t += 61_000;
    board = (await h.call("GET", "/api/standings/overall")).json;
    expect(board.total).toBe(0);
  });

  it("shows a better run at once, and the rows around you", async () => {
    const h = await setup();
    const players = [];
    for (let k = 0; k < 8; k++) players.push(await h.anon(`10.0.1.${k}`));
    for (const [k, p] of players.entries()) await run(h, p.token, "first-steps", 2000 + k * 500, 8);
    const me = players[6]!;
    let r = await h.call("GET", "/api/standings/overall?limit=3&around=me", { token: me.token });
    expect(r.json.top).toHaveLength(3);
    expect(r.json.me.rank).toBe(7);
    expect(r.json.around.map((e: any) => e.rank)).toEqual([5, 6, 7, 8]);
    // A better run: the board knows straight away (no minute's wait for the cache).
    await run(h, me.token, "mind-the-gap", 3000, 8);
    r = await h.call("GET", "/api/standings/overall?limit=3&around=me", { token: me.token });
    expect(r.json.me.rank).toBe(1);
    expect(r.json.around.map((e: any) => e.rank)).toEqual([1, 2, 3]);
    // Limits are clamped.
    r = await h.call("GET", "/api/standings/overall?limit=5000");
    expect(r.json.top).toHaveLength(8);
  });

  it("lists every campaign board with your places on them", async () => {
    const h = await setup();
    const a = await h.anon(), b = await h.anon();
    await run(h, a.token, "first-steps", 3000, 8);
    await run(h, b.token, "first-steps", 2000, 8);
    await run(h, b.token, "glimmer-mine", 2000, 8);
    const anon = await h.call("GET", "/api/standings");
    expect(anon.status).toBe(200);
    expect(anon.json.levels.map((l: any) => [l.key, l.world, l.players])).toEqual([["c:first-steps", "meadow", 2], ["c:mind-the-gap", "meadow", 0], ["c:glimmer-mine", "crystal", 1]]);
    expect(anon.json.levels[0].name).toBe("First Steps");
    expect(anon.json.levels[0].me).toBeUndefined();
    expect(anon.json.overall).toEqual({ levels: 3, players: 2 });
    const mine = (await h.call("GET", "/api/standings", { token: a.token })).json;
    expect(mine.levels[0].me).toEqual({ rank: 2, score: 11300 });
    expect(mine.levels[2].me).toBeUndefined();
    expect(mine.overall.me).toMatchObject({ rank: 2, stars: 3 });
    expect(mine.worlds).toEqual([
      { world: "meadow", levels: 2, players: 2, me: { rank: 2, stars: 3 } },
      { world: "crystal", levels: 1, players: 1 },
    ]);
  });
});
