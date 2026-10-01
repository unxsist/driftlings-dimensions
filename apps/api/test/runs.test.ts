import { describe, expect, it } from "vitest";
import { fakeGame } from "../src/fakeGame";
import { fakeReplay, setup } from "./helpers";

describe("POST /api/runs", () => {
  it("verifies a cleared run and ranks it", async () => {
    const h = await setup();
    const a = await h.anon();
    const r = await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("first-steps", 3000, 8) });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ passed: true, improved: true, rank: 1, total: 1, best: { ticks: 3000, saved: 8 } });
    expect(r.json.score).toBe(r.json.best.score);
  });

  it("checks every guard in turn", async () => {
    const h = await setup();
    const a = await h.anon();
    const post = (body: unknown, token: string | undefined = a.token) => h.call("POST", "/api/runs", { token, body });
    const good = h.campaignRun("first-steps", 3000, 8);
    const expectError = async (p: Promise<{ status: number; json: any }>, status: number, code: string) => {
      const r = await p;
      expect(r.status, code).toBe(status);
      expect(r.json.error).toBe(code);
      return r;
    };

    await expectError(post(good, ""), 401, "unauthorized");
    await expectError(h.call("POST", "/api/runs", { token: a.token, raw: "x".repeat(70_000), headers: { "content-type": "application/json" } }), 413, "too_large");
    await expectError(h.call("POST", "/api/runs", { token: a.token, raw: "{nope", headers: { "content-type": "application/json" } }), 400, "bad_request");
    await expectError(post({ ...good, claimed: { saved: 8, score: -1, ticks: 3000 } }), 400, "bad_request");
    await expectError(post({ ...good, levelKey: "first-steps" }), 400, "bad_request");
    const outdated = await expectError(post({ ...good, simVersion: "fake-0" }), 409, "sim_outdated");
    expect(outdated.json.simVersion).toBe("fake-1");
    await expectError(post({ ...good, levelKey: "c:no-such-level" }), 404, "not_found");
    await expectError(post({ ...good, levelKey: "u:ZZZZZZZZ" }), 404, "not_found");
    await expectError(post({ ...good, fingerprint: "deadbeef" }), 409, "level_mismatch");
    await expectError(post({ ...good, replay: "garbage" }), 400, "bad_replay");
    await expectError(post({ ...good, replay: fakeReplay({ seed: 2, ticks: 3000, saved: 8 }) }), 400, "bad_replay");
    await expectError(post(h.campaignRun("first-steps", 600 * 60 + 1, 8)), 400, "bad_replay");
    await expectError(post({ ...good, claimed: { ...good.claimed, score: good.claimed.score + 1 } }), 409, "score_mismatch");
    const mismatches = await h.db.all<{ player_id: string; level_key: string; claimed: string; actual: string }>("SELECT * FROM run_mismatches");
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0]).toMatchObject({ player_id: a.player.id, level_key: "c:first-steps" });
    expect(JSON.parse(mismatches[0]!.actual).score).toBe(good.claimed.score);

    await h.db.run("UPDATE players SET banned = 1 WHERE id = ?", a.player.id);
    await expectError(post(good), 403, "banned");
    expect(await h.db.all("SELECT * FROM best_scores")).toEqual([]);
  });

  it("rate-limits submissions per player", async () => {
    const h = await setup();
    const a = await h.anon();
    for (let k = 0; k < 60; k++) await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("first-steps", 3000 + k, 8) });
    const r = await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("first-steps", 3000, 8) });
    expect(r.status).toBe(429);
    h.clock.t += 61_000;
    expect((await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("first-steps", 3000, 8) })).status).toBe(200);
  });

  it("doesn't rank runs that miss the quota", async () => {
    const h = await setup();
    const a = await h.anon();
    const r = await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("first-steps", 3000, 3) });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ passed: false, improved: false, best: null, rank: null, total: 0 });
  });

  it("keeps each player's best: a higher score, or the same score in fewer ticks", async () => {
    const h = await setup();
    const a = await h.anon();
    const run = (ticks: number, saved: number) => h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("mind-the-gap", ticks, saved) });
    const first = await run(5000, 7);
    expect(first.json.improved).toBe(true);
    const worse = await run(5000, 6);
    expect(worse.json).toMatchObject({ improved: false, best: { saved: 7, ticks: 5000 } });
    const better = await run(4000, 8);
    expect(better.json).toMatchObject({ improved: true, best: { saved: 8, ticks: 4000 } });
    expect(await h.db.all("SELECT ticks, saved FROM best_scores")).toEqual([{ ticks: 4000, saved: 8 }]);
  });

  it("ties on score go to fewer ticks", async () => {
    // A level whose score ignores time, so equal scores in different times can happen.
    const game = fakeGame();
    const flat = { ...game, verify: (l: unknown, r: Parameters<typeof game.verify>[1]) => ({ ...game.verify(l, r), score: 1000 }) };
    const h = await setup({ game: flat });
    const a = await h.anon();
    const body = (ticks: number) => ({ ...h.campaignRun("first-steps", ticks, 8), claimed: { saved: 8, score: 1000, ticks } });
    await h.call("POST", "/api/runs", { token: a.token, body: body(5000) });
    expect((await h.call("POST", "/api/runs", { token: a.token, body: body(6000) })).json.improved).toBe(false);
    expect((await h.call("POST", "/api/runs", { token: a.token, body: body(4000) })).json).toMatchObject({ improved: true, best: { ticks: 4000 } });
    const b = await h.anon();
    await h.call("POST", "/api/runs", { token: b.token, body: body(4500) });
    const board = await h.call("GET", "/api/leaderboard/c:first-steps");
    expect(board.json.top.map((e: { playerId: string }) => e.playerId)).toEqual([a.player.id, b.player.id]);
  });
});

describe("leaderboards", () => {
  it("orders by score, shows me, and the rows around me", async () => {
    const h = await setup();
    const players = [];
    // Twelve players, the k-th slower than the last (so lower scores).
    for (let k = 0; k < 12; k++) {
      const p = await h.anon(`10.2.0.${k}`);
      players.push(p);
      expect((await h.call("POST", "/api/runs", { token: p.token, body: h.campaignRun("first-steps", 2000 + k * 100, 8) })).json.rank).toBeLessThanOrEqual(k + 1);
    }
    const top = await h.call("GET", "/api/leaderboard/c:first-steps");
    expect(top.json.total).toBe(12);
    expect(top.json.top).toHaveLength(10);
    expect(top.json.top.map((e: { rank: number }) => e.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const scores = top.json.top.map((e: { score: number }) => e.score);
    expect([...scores].sort((x, y) => y - x)).toEqual(scores);
    expect(top.json.top[0]).toMatchObject({ playerId: players[0]!.player.id, name: players[0]!.player.name, ticks: 2000, saved: 8 });
    expect(top.json.me).toBeUndefined();

    const three = await h.call("GET", "/api/leaderboard/c:first-steps?limit=3");
    expect(three.json.top).toHaveLength(3);

    const mine = await h.call("GET", "/api/leaderboard/c:first-steps?around=me", { token: players[8]!.token });
    expect(mine.json.me).toMatchObject({ rank: 9, playerId: players[8]!.player.id });
    expect(mine.json.around.map((e: { rank: number }) => e.rank)).toEqual([7, 8, 9, 10, 11]);
    const last = await h.call("GET", "/api/leaderboard/c:first-steps?around=me", { token: players[11]!.token });
    expect(last.json.around.map((e: { rank: number }) => e.rank)).toEqual([10, 11, 12]);

    // Banned players drop off the board.
    await h.db.run("UPDATE players SET banned = 1 WHERE id = ?", players[0]!.player.id);
    const after = await h.call("GET", "/api/leaderboard/c:first-steps");
    expect(after.json.total).toBe(11);
    expect(after.json.top[0].playerId).toBe(players[1]!.player.id);
  });

  it("only shows runs on the level's current fingerprint", async () => {
    const h = await setup();
    const a = await h.anon();
    await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("first-steps", 2000, 8) });
    await h.db.run("UPDATE best_scores SET fingerprint = 'older'");
    expect((await h.call("GET", "/api/leaderboard/c:first-steps")).json.total).toBe(0);
    // A new run replaces the stale one, even if it scores less.
    const r = await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("first-steps", 5000, 6) });
    expect(r.json).toMatchObject({ improved: true, rank: 1, total: 1 });
  });

  it("serves a ranked replay to watch", async () => {
    const h = await setup();
    const a = await h.anon();
    const body = h.campaignRun("first-steps", 2000, 8);
    await h.call("POST", "/api/runs", { token: a.token, body });
    const r = await h.call("GET", `/api/replays/c:first-steps/${a.player.id}`);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ levelKey: "c:first-steps", playerId: a.player.id, name: a.player.name, replay: body.replay, fingerprint: body.fingerprint, ticks: 2000 });
    expect((await h.call("GET", "/api/replays/c:first-steps/NOBODY")).status).toBe(404);
    expect((await h.call("GET", "/api/leaderboard/c:nowhere")).status).toBe(404);
  });

  it("community runs count plays and clears, once per player", async () => {
    const h = await setup();
    const author = await h.anon();
    const { code } = await h.publish(author.token);
    const a = await h.anon();
    const fail = await h.call("POST", "/api/runs", { token: a.token, body: await h.levelRun(code, 3000, 2) });
    expect(fail.json.passed).toBe(false);
    expect(await h.db.get("SELECT plays, clears FROM levels")).toEqual({ plays: 1, clears: 0 });
    const ok = await h.call("POST", "/api/runs", { token: a.token, body: await h.levelRun(code, 3000, 8) });
    expect(ok.json).toMatchObject({ passed: true, total: 2 });
    expect(await h.db.get("SELECT plays, clears FROM levels")).toEqual({ plays: 1, clears: 1 });
    const board = await h.call("GET", `/api/leaderboard/u:${code}`);
    expect(board.json.top.map((e: { playerId: string }) => e.playerId).sort()).toEqual([author.player.id, a.player.id].sort());
  });

  it("recompiles a community level made under an older simulation version", async () => {
    const h = await setup();
    const author = await h.anon();
    const { code } = await h.publish(author.token);
    await h.db.run("UPDATE levels SET sim_version = 'fake-0', compiled = '{}', fingerprint = 'old'");
    const detail = await h.call("GET", `/api/levels/${code}`);
    expect(detail.json.fingerprint).not.toBe("old");
    expect(await h.db.get("SELECT sim_version FROM levels")).toEqual({ sim_version: "fake-1" });
    const a = await h.anon();
    expect((await h.call("POST", "/api/runs", { token: a.token, body: await h.levelRun(code, 3000, 8) })).status).toBe(200);
  });
});
