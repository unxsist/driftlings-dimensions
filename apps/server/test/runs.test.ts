import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { encodeInputs } from "@lr/sim";
import { b64, runBody, solvedReplay, startTestServer, type TestServer } from "./helpers";

let s: TestServer;
beforeAll(async () => {
  s = await startTestServer();
});
afterAll(async () => {
  await s.close();
});

describe("auth", () => {
  it("creates an anon player with a cute name", async () => {
    const { player, token } = await s.anon();
    expect(player.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ #\d{4}$/);
    expect(Buffer.from(token, "base64url").length).toBe(32);
    const me = await s.req("GET", "/api/me", { token });
    expect(me.status).toBe(200);
    expect(me.body.player.id).toBe(player.id);
  });

  it("rejects missing / bad tokens", async () => {
    expect((await s.req("GET", "/api/me")).status).toBe(401);
    expect((await s.req("GET", "/api/me", { token: "nope" })).status).toBe(401);
  });

  it("validates renames", async () => {
    const { token } = await s.anon();
    expect((await s.req("PATCH", "/api/me", { token, body: { name: "ab" } })).status).toBe(400);
    expect((await s.req("PATCH", "/api/me", { token, body: { name: "x".repeat(25) } })).status).toBe(400);
    expect((await s.req("PATCH", "/api/me", { token, body: { name: "Sh1t Head" } })).status).toBe(400);
    const ok = await s.req("PATCH", "/api/me", { token, body: { name: "  Lemmy   Kilmister " } });
    expect(ok.status).toBe(200);
    expect(ok.body.player.name).toBe("Lemmy Kilmister");
  });

  it("returns 501 for unconfigured OAuth providers", async () => {
    const r = await s.req("GET", "/api/auth/github/start");
    expect(r.status).toBe(501);
    expect(r.body.message).toContain("GITHUB_CLIENT_ID");
  });
});

describe("run verification", () => {
  it("accepts a valid replay and stores the server score", async () => {
    const { token } = await s.anon();
    const { level, inputs, ticks } = solvedReplay("meadow-2");
    const body = runBody(level, inputs, ticks);
    const r = await s.req("POST", "/api/runs", { token, body });
    expect(r.status).toBe(201);
    expect(r.body.score).toBe(body.claimedScore);
    expect(r.body.passed).toBe(true);
    expect(r.body.saved).toBeGreaterThanOrEqual(level.saveQuota);
    expect(r.body.personalBest).toBe(true);
    expect(r.body.rank).toBe(1);

    const replay = await s.req("GET", `/api/replays/${r.body.runId}`);
    expect(replay.status).toBe(200);
    expect(replay.body.inputs).toBe(body.inputs);
    expect(replay.body.ticks).toBe(ticks);
    expect(replay.body.score).toBe(body.claimedScore);
  });

  it("rejects a replay with inputs removed (score mismatch)", async () => {
    const { token } = await s.anon();
    const { level, inputs, ticks } = solvedReplay("meadow-2");
    const honest = runBody(level, inputs, ticks);
    const tampered = { ...honest, inputs: b64(encodeInputs(inputs.slice(0, Math.floor(inputs.length / 2)))) };
    const r = await s.req("POST", "/api/runs", { token, body: tampered });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("score_mismatch");
    expect(r.body.serverScore).toBeLessThan(honest.claimedScore);
  });

  it("rejects an inflated claimed score", async () => {
    const { token } = await s.anon();
    const { level, inputs, ticks } = solvedReplay("meadow-2");
    const body = runBody(level, inputs, ticks);
    const r = await s.req("POST", "/api/runs", { token, body: { ...body, claimedScore: body.claimedScore + 5000 } });
    expect(r.status).toBe(409);
    expect(r.body.serverScore).toBe(body.claimedScore);
  });

  it("derives the perk multiplier server-side and ignores unknown perks", async () => {
    const { token } = await s.anon();
    const { level, inputs, ticks } = solvedReplay("meadow-2");
    const withPerk = runBody(level, inputs, ticks, { perks: ["glassCannon"] });
    const plain = runBody(level, inputs, ticks);
    expect(withPerk.claimedScore).toBeGreaterThan(plain.claimedScore);
    expect((await s.req("POST", "/api/runs", { token, body: withPerk })).status).toBe(201);
    // Claiming the boosted score with a bogus perk id gets rejected.
    const bogus = { ...plain, perks: ["superCheat"], claimedScore: withPerk.claimedScore };
    expect((await s.req("POST", "/api/runs", { token, body: bogus })).status).toBe(409);
  });

  it("guards malformed submissions", async () => {
    const { token } = await s.anon();
    const { level, inputs, ticks } = solvedReplay("meadow-2");
    const body = runBody(level, inputs, ticks);
    expect((await s.req("POST", "/api/runs", { token, body: { ...body, levelId: "nope" } })).status).toBe(404);
    expect((await s.req("POST", "/api/runs", { token, body: { ...body, simVersion: 999 } })).status).toBe(409);
    expect((await s.req("POST", "/api/runs", { token, body: { ...body, ticks: level.timeLimit + 100 } })).status).toBe(400);
    expect((await s.req("POST", "/api/runs", { token, body: { ...body, inputs: "!!not base64!!" } })).status).toBe(400);
    const badLemming = b64(encodeInputs([{ tick: 1, kind: "assign", skill: "digger", lemming: 9999 }]));
    expect((await s.req("POST", "/api/runs", { token, body: { ...body, inputs: badLemming } })).status).toBe(400);
    expect((await s.req("POST", "/api/runs", { body })).status).toBe(401);
  });
});

describe("leaderboards", () => {
  it("ranks best run per player", async () => {
    const { level, inputs, ticks } = solvedReplay("meadow-3");
    const a = await s.anon();
    const b = await s.anon();
    const c = await s.anon();
    // a: full clear. b: full clear with the glassCannon perk (1.5x). c: a failed run (no inputs) then a clear with rewinds.
    const full = runBody(level, inputs, ticks);
    const boosted = runBody(level, inputs, ticks, { perks: ["glassCannon"] });
    const failed = runBody(level, [], ticks);
    const rewound = runBody(level, inputs, ticks, { rewinds: 5 });
    expect((await s.req("POST", "/api/runs", { token: a.token, body: full })).status).toBe(201);
    expect((await s.req("POST", "/api/runs", { token: b.token, body: boosted })).status).toBe(201);
    expect((await s.req("POST", "/api/runs", { token: c.token, body: failed })).status).toBe(201);
    expect((await s.req("POST", "/api/runs", { token: c.token, body: rewound })).status).toBe(201);
    // A second, worse run from b must not displace b's best.
    expect((await s.req("POST", "/api/runs", { token: b.token, body: failed })).status).toBe(201);

    const board = await s.req("GET", `/api/leaderboards/${level.id}?type=score`, { token: c.token });
    expect(board.status).toBe(200);
    const names = board.body.entries.map((e: any) => e.player.id);
    expect(names).toEqual([b.player.id, a.player.id, c.player.id]);
    expect(board.body.entries.map((e: any) => e.rank)).toEqual([1, 2, 3]);
    const scores = board.body.entries.map((e: any) => e.score);
    expect(scores).toEqual([...scores].sort((x: number, y: number) => y - x));
    expect(board.body.me.player.id).toBe(c.player.id);
    expect(board.body.me.rank).toBe(3);
    expect(board.body.me.score).toBe(rewound.claimedScore);

    // Time board only counts passing runs; all three passed with the same ticks.
    const time = await s.req("GET", `/api/leaderboards/${level.id}?type=time`);
    expect(time.body.entries).toHaveLength(3);
    expect(time.body.me).toBeNull();

    // Friends scope: c follows a → c sees only a and themself.
    expect((await s.req("POST", `/api/follow/${a.player.id}`, { token: c.token })).status).toBe(200);
    const friends = await s.req("GET", `/api/leaderboards/${level.id}?scope=friends`, { token: c.token });
    expect(friends.body.entries.map((e: any) => e.player.id)).toEqual([a.player.id, c.player.id]);

    const limited = await s.req("GET", `/api/leaderboards/${level.id}?limit=1`, { token: c.token });
    expect(limited.body.entries).toHaveLength(1);
    expect(limited.body.me.rank).toBe(3);

    const global = await s.req("GET", "/api/leaderboards/global");
    expect(global.status).toBe(200);
    expect(global.body.entries.length).toBeGreaterThan(0);
  });

  it("time board excludes runs below quota", async () => {
    const { level, ticks } = solvedReplay("meadow-4");
    const p = await s.anon();
    expect((await s.req("POST", "/api/runs", { token: p.token, body: runBody(level, [], ticks) })).status).toBe(201);
    const time = await s.req("GET", `/api/leaderboards/${level.id}?type=time`);
    expect(time.body.entries).toHaveLength(0);
    const score = await s.req("GET", `/api/leaderboards/${level.id}?type=score`);
    expect(score.body.entries).toHaveLength(1);
  });
});

describe("daily", () => {
  it("only the first submitted attempt of the day is official", async () => {
    const daily = await s.req("GET", "/api/daily");
    expect(daily.status).toBe(200);
    expect(daily.body.mutators).toHaveLength(2);
    const day: number = daily.body.day;
    const p = await s.anon();
    const body = { levelId: `daily-${day}`, simVersion: 1, inputs: "", ticks: 60, rewinds: 0, perks: [], mods: [], daily: day };
    // Compute the do-nothing score by asking the server (409 tells us), then submit twice.
    const probe = await s.req("POST", "/api/runs", { token: p.token, body: { ...body, claimedScore: -1 } });
    expect(probe.status).toBe(409);
    const first = await s.req("POST", "/api/runs", { token: p.token, body: { ...body, claimedScore: probe.body.serverScore } });
    expect(first.status).toBe(201);
    expect(first.body.dailyOfficial).toBe(true);
    const second = await s.req("POST", "/api/runs", { token: p.token, body: { ...body, claimedScore: probe.body.serverScore } });
    expect(second.status).toBe(201);
    expect(second.body.dailyOfficial).toBe(false);
    const board = await s.req("GET", `/api/leaderboards/daily-${day}?scope=daily`);
    expect(board.body.entries.map((e: any) => e.runId)).toEqual([first.body.runId]);
    const again = await s.req("GET", "/api/daily", { token: p.token });
    expect(again.body.attempted).toBe(true);
  });
});

describe("social + achievements", () => {
  it("searches players and stores achievements idempotently", async () => {
    const a = await s.anon();
    await s.req("PATCH", "/api/me", { token: a.token, body: { name: "Findable Fred" } });
    const b = await s.anon();
    const found = await s.req("GET", "/api/players/search?q=findable", { token: b.token });
    expect(found.body.players.map((p: any) => p.id)).toContain(a.player.id);

    const r1 = await s.req("POST", "/api/achievements", { token: a.token, body: { ids: ["first-clear", "gem-hunter"] } });
    expect(r1.body.added.sort()).toEqual(["first-clear", "gem-hunter"]);
    const r2 = await s.req("POST", "/api/achievements", { token: a.token, body: { ids: ["first-clear"] } });
    expect(r2.body.added).toEqual([]);
    const me = await s.req("GET", "/api/me", { token: a.token });
    expect(me.body.achievements.map((x: any) => x.id).sort()).toEqual(["first-clear", "gem-hunter"]);
  });
});
