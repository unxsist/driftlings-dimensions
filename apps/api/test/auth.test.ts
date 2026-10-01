import { describe, expect, it } from "vitest";
import { sha256hex } from "../src/crypto";
import { cozyName, profane } from "../src/words";
import { setup, type Harness } from "./helpers";

/** Start a magic link for `email` and return the link from the mail sink. */
async function magicLink(h: Harness, email: string, token?: string, redirect?: string): Promise<string> {
  const r = await h.call("POST", "/api/auth/email/start", { token, body: { email, redirect } });
  expect(r.status).toBe(202);
  const mail = h.mailer.sent.at(-1)!;
  expect(mail.to).toBe(email.toLowerCase());
  return /http:\/\/api\.test\/api\/auth\/email\/verify\?token=[A-Za-z0-9_%-]+/.exec(mail.text)![0];
}

/** Open a magic link as a browser would (the page posts the token back) and return where it lands. */
async function follow(h: Harness, link: string): Promise<string> {
  const page = await h.call("GET", link.replace("http://api.test", ""));
  expect(page.status).toBe(200);
  expect(page.headers.get("content-type")).toContain("text/html");
  const token = /name="token" value="([^"]*)"/.exec(page.text)![1]!;
  expect(page.text).toContain('action="/api/auth/email/verify"');
  const r = await h.call("POST", "/api/auth/email/verify", { raw: new URLSearchParams({ token }).toString(), headers: { "content-type": "application/x-www-form-urlencoded" } });
  expect(r.status).toBe(303);
  return r.headers.get("location")!;
}

const codeIn = (location: string) => /#auth=([A-Za-z0-9_-]+)$/.exec(location)?.[1];

describe("anonymous players", () => {
  it("creates a player with a cozy name and a token whose hash only is stored", async () => {
    const h = await setup();
    const { token, player } = await h.anon();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(player.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ \d{4}$/);
    expect(player).toMatchObject({ role: "player", linked: false });
    const rows = await h.db.all<{ token_hash: string }>("SELECT token_hash FROM sessions");
    expect(rows).toEqual([{ token_hash: await sha256hex(token) }]);
    expect(JSON.stringify(await h.db.all("SELECT * FROM sessions"))).not.toContain(token);
  });

  it("generated names are always valid, kind and unique", async () => {
    let seed = 1;
    const random = (n: number) => Uint8Array.from({ length: n }, () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24);
    for (let k = 0; k < 2000; k++) {
      const name = cozyName(random);
      expect(name.length).toBeLessThanOrEqual(24);
      expect(profane(name)).toBeNull();
    }
    const h = await setup();
    const names = new Set<string>();
    for (let k = 0; k < 15; k++) names.add((await h.anon(`10.1.0.${k}`)).player.name);
    expect(names.size).toBe(15);
  });

  it("rate-limits new players per address", async () => {
    const h = await setup();
    for (let k = 0; k < 20; k++) await h.anon("10.9.9.9");
    const r = await h.call("POST", "/api/auth/anon", { ip: "10.9.9.9" });
    expect(r.status).toBe(429);
    expect(r.json.error).toBe("rate_limited");
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await h.call("POST", "/api/auth/anon", { ip: "10.9.9.10" })).status).toBe(201);
  });
});

describe("me and renaming", () => {
  it("needs a valid bearer token", async () => {
    const h = await setup();
    expect((await h.call("GET", "/api/me")).status).toBe(401);
    expect((await h.call("GET", "/api/me", { token: "x".repeat(43) })).status).toBe(401);
    const { token, player } = await h.anon();
    const r = await h.call("GET", "/api/me", { token });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ player, identities: [] });
  });

  it("renames within the rules", async () => {
    const h = await setup();
    const a = await h.anon();
    const b = await h.anon();
    const rename = (token: string, name: string) => h.call("PATCH", "/api/me", { token, body: { name } });

    const ok = await rename(a.token, "  Clover   Wanderer ");
    expect(ok.status).toBe(200);
    expect(ok.json.player.name).toBe("Clover Wanderer");
    for (const bad of ["ab", "x".repeat(25), "<script>", "-dash", "two--dashes", "emoji 🐸"]) {
      const r = await rename(a.token, bad);
      expect(r.status, bad).toBe(422);
      expect(r.json.error).toBe("bad_name");
    }
    const rude = await rename(a.token, "Sh1t Happens");
    expect(rude.status).toBe(422);
    expect(rude.json.error).toBe("profanity");
    const taken = await rename(b.token, "clover wanderer");
    expect(taken.status).toBe(409);
    expect(taken.json.error).toBe("name_taken");
    expect((await rename(a.token, "Clover Wanderer")).status).toBe(200);
    expect((await rename(b.token, "Grünwald 7")).status).toBe(200);
  });

  it("the profanity filter is strict on rude words and calm on innocent ones", () => {
    for (const rude of ["fuck", "F.U.C.K", "f u c k", "ShIIIt", "b1tch", "a$$hole", "you ass", "Spic"]) expect(profane(rude), rude).not.toBeNull();
    for (const fine of ["Grassy Knoll", "Classic Bass", "Torpedo Moth", "Spicy Pebble", "Prickly Pear", "Cocktail Sauce", "Hancock"]) expect(profane(fine), fine).toBeNull();
  });

  it("banned players can't rename", async () => {
    const h = await setup();
    const a = await h.anon();
    await h.db.run("UPDATE players SET banned = 1 WHERE id = ?", a.player.id);
    const r = await h.call("PATCH", "/api/me", { token: a.token, body: { name: "New Name" } });
    expect(r.status).toBe(403);
    expect(r.json.error).toBe("banned");
  });

  it("logs out (the token stops working)", async () => {
    const h = await setup();
    const a = await h.anon();
    expect((await h.call("POST", "/api/auth/logout", { token: a.token })).status).toBe(200);
    expect((await h.call("GET", "/api/me", { token: a.token })).status).toBe(401);
  });
});

describe("providers", () => {
  it("lists what is configured", async () => {
    expect((await (await setup()).call("GET", "/api/auth/providers")).json).toEqual({ email: true, google: true, discord: true });
    const bare = await setup({ mail: false, env: { GOOGLE_CLIENT_ID: "", DISCORD_CLIENT_SECRET: "" } });
    expect((await bare.call("GET", "/api/auth/providers")).json).toEqual({ email: false, google: false, discord: false });
    const r = await bare.call("POST", "/api/auth/email/start", { body: { email: "a@b.co" } });
    expect(r.status).toBe(404);
    expect(r.json.error).toBe("provider_unavailable");
  });
});

describe("email magic links", () => {
  it("links the address to the calling player and returns a one-time code", async () => {
    const h = await setup();
    const a = await h.anon();
    const link = await magicLink(h, "Fern@Example.com", a.token, "/play.html?level=2");
    const location = await follow(h, link);
    expect(location).toMatch(/^http:\/\/game\.test\/play\.html\?level=2#auth=/);
    const r = await h.call("POST", "/api/auth/redeem", { body: { code: codeIn(location) } });
    expect(r.status).toBe(200);
    expect(r.json.player).toMatchObject({ id: a.player.id, linked: true });
    expect(r.json.merged).toBe(false);
    const me = await h.call("GET", "/api/me", { token: r.json.token });
    expect(me.json.identities).toEqual([{ provider: "email", email: "fern@example.com" }]);
    // The old device token still works too.
    expect((await h.call("GET", "/api/me", { token: a.token })).status).toBe(200);

    // Links and codes work once.
    expect(await follow(h, link)).toBe("http://game.test/#auth_error=bad_link");
    const again = await h.call("POST", "/api/auth/redeem", { body: { code: codeIn(location) } });
    expect(again.status).toBe(400);
    expect(again.json.error).toBe("bad_link");
  });

  it("signs a new device into the player that owns the address", async () => {
    const h = await setup();
    const a = await h.anon();
    await follow(h, await magicLink(h, "moss@example.com", a.token)).then((loc) => h.call("POST", "/api/auth/redeem", { body: { code: codeIn(loc) } }));
    // Without any token at all.
    const loc = await follow(h, await magicLink(h, "moss@example.com"));
    const r = await h.call("POST", "/api/auth/redeem", { body: { code: codeIn(loc) } });
    expect(r.json.player.id).toBe(a.player.id);
  });

  it("survives mail scanners that open the link first", async () => {
    const h = await setup();
    const a = await h.anon();
    const link = await magicLink(h, "scanned@example.com", a.token);
    // A scanner fetches the page (and runs no script): nothing is used up.
    expect((await h.call("GET", link.replace("http://api.test", ""))).status).toBe(200);
    expect(await h.db.get("SELECT used_at FROM magic_links")).toEqual({ used_at: null });
    expect(codeIn(await follow(h, link))).toBeTruthy();
  });

  it("expires links after 15 minutes and codes after 5", async () => {
    const h = await setup();
    const a = await h.anon();
    const link = await magicLink(h, "late@example.com", a.token);
    h.clock.t += 16 * 60_000;
    expect(await follow(h, link)).toContain("auth_error=bad_link");

    const loc = await follow(h, await magicLink(h, "late@example.com", a.token));
    h.clock.t += 6 * 60_000;
    expect((await h.call("POST", "/api/auth/redeem", { body: { code: codeIn(loc) } })).status).toBe(400);
  });

  it("checks the address and rate-limits each mailbox", async () => {
    const h = await setup();
    const a = await h.anon();
    for (const bad of ["nope", "a@b", "a b@c.de"]) expect((await h.call("POST", "/api/auth/email/start", { token: a.token, body: { email: bad } })).status).toBe(400);
    expect((await h.call("POST", "/api/auth/email/start", { token: a.token, body: { email: "a@b.co", redirect: "//evil.test" } })).status).toBe(400);
    for (let k = 0; k < 3; k++) await magicLink(h, "busy@example.com", a.token);
    const r = await h.call("POST", "/api/auth/email/start", { token: a.token, body: { email: "busy@example.com" } });
    expect(r.status).toBe(429);
  });

  it("merges an anonymous player into the account they sign in to", async () => {
    const h = await setup();
    // A: a linked account with some progress.
    const a = await h.anon();
    await follow(h, await magicLink(h, "owner@example.com", a.token)).then((loc) => h.call("POST", "/api/auth/redeem", { body: { code: codeIn(loc) } }));
    const level = await h.publish(a.token);
    expect((await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("first-steps", 3000, 8) })).status).toBe(200);
    expect((await h.call("POST", "/api/runs", { token: a.token, body: h.campaignRun("mind-the-gap", 3000, 6) })).status).toBe(200);

    // B: a second device, anonymous, with its own progress.
    const b = await h.anon();
    const bLevel = await h.publish(b.token);
    expect((await h.call("POST", "/api/runs", { token: b.token, body: h.campaignRun("first-steps", 2000, 8) })).status).toBe(200); // better
    expect((await h.call("POST", "/api/runs", { token: b.token, body: h.campaignRun("mind-the-gap", 5000, 6) })).status).toBe(200); // worse
    await h.call("POST", `/api/levels/${level.code}/like`, { token: b.token });
    await h.call("POST", `/api/levels/${level.code}/play`, { token: b.token, body: { cleared: true } });
    await h.call("POST", `/api/levels/${bLevel.code}/like`, { token: a.token });
    await h.call("POST", `/api/levels/${bLevel.code}/like`, { token: b.token });

    // B signs in with A's address.
    const loc = await follow(h, await magicLink(h, "owner@example.com", b.token));
    const r = await h.call("POST", "/api/auth/redeem", { body: { code: codeIn(loc) } });
    expect(r.json).toMatchObject({ merged: true, player: { id: a.player.id } });

    // B is gone, and so is its token.
    expect(await h.db.get("SELECT * FROM players WHERE id = ?", b.player.id)).toBeUndefined();
    expect((await h.call("GET", "/api/me", { token: b.token })).status).toBe(401);
    // Best scores kept the better run of the two.
    const best = await h.db.all<{ level_key: string; ticks: number }>("SELECT level_key, ticks FROM best_scores WHERE player_id = ? AND level_key LIKE 'c:%' ORDER BY level_key", a.player.id);
    expect(best).toEqual([{ level_key: "c:first-steps", ticks: 2000 }, { level_key: "c:mind-the-gap", ticks: 3000 }]);
    // B's level is A's now (and found by A's name).
    const detail = await h.call("GET", `/api/levels/${bLevel.code}`);
    expect(detail.json.level.author.id).toBe(a.player.id);
    const search = await h.call("GET", `/api/levels?q=${encodeURIComponent(a.player.name.split(" ")[0]!)}`);
    expect(search.json.levels.map((l: { code: string }) => l.code)).toContain(bLevel.code);
    // Likes: union, with counts corrected (both had liked bLevel).
    const counts = await h.db.all<{ code: string; likes: number; plays: number; clears: number }>("SELECT code, likes, plays, clears FROM levels ORDER BY code");
    expect(counts.find((x) => x.code === bLevel.code)).toMatchObject({ likes: 1 });
    expect(counts.find((x) => x.code === level.code)).toMatchObject({ likes: 1, plays: 1, clears: 1 });
    expect(await h.db.all("SELECT player_id FROM likes WHERE player_id <> ?", a.player.id)).toEqual([]);
  });

  it("doesn't merge a player who has sign-ins of their own", async () => {
    const h = await setup();
    const a = await h.anon();
    await follow(h, await magicLink(h, "a@example.com", a.token));
    const b = await h.anon();
    await follow(h, await magicLink(h, "b@example.com", b.token));
    const loc = await follow(h, await magicLink(h, "a@example.com", b.token));
    const r = await h.call("POST", "/api/auth/redeem", { body: { code: codeIn(loc) } });
    expect(r.json).toMatchObject({ merged: false, player: { id: a.player.id } });
    expect(await h.db.get("SELECT id FROM players WHERE id = ?", b.player.id)).toEqual({ id: b.player.id });
  });
});
