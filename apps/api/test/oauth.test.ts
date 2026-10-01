import { describe, expect, it } from "vitest";
import { base64url, sha256 } from "../src/crypto";
import { setup, type Harness } from "./helpers";

/** Mock the provider: a token endpoint and a userinfo endpoint answering with `user`. */
function provider(h: Harness, user: Record<string, unknown>, o: { tokenStatus?: number } = {}) {
  const seen: { url: string; body: URLSearchParams | null; auth: string | null }[] = [];
  h.fetch.mockImplementation(async (input, init) => {
    const url = String(input);
    seen.push({ url, body: init?.body ? new URLSearchParams(String(init.body)) : null, auth: new Headers(init?.headers).get("authorization") });
    if (/token$/.test(url)) {
      return o.tokenStatus ? new Response("nope", { status: o.tokenStatus }) : Response.json({ access_token: "at-123", token_type: "Bearer" });
    }
    return Response.json(user);
  });
  return seen;
}

/** Start a flow and come back through the callback with `code`. */
async function roundTrip(h: Harness, name: string, token?: string, redirect = "/") {
  const start = await h.call("POST", `/api/auth/oauth/${name}`, { token, body: { redirect } });
  expect(start.status).toBe(200);
  const url = new URL(start.json.url);
  const state = url.searchParams.get("state")!;
  const back = await h.call("GET", `/api/auth/oauth/${name}/callback?code=the-code&state=${state}`);
  expect(back.status).toBe(302);
  return { url, state, location: back.headers.get("location")! };
}

const codeIn = (location: string) => /#auth=([A-Za-z0-9_-]+)$/.exec(location)?.[1];

describe("OAuth sign-in", () => {
  it("builds a Google consent URL with PKCE and state", async () => {
    const h = await setup();
    const r = await h.call("POST", "/api/auth/oauth/google", { body: {} });
    const url = new URL(r.json.url);
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "g-id",
      response_type: "code",
      redirect_uri: "http://api.test/api/auth/oauth/google/callback",
      code_challenge_method: "S256",
      scope: "openid email",
    });
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("refuses unknown and unconfigured providers", async () => {
    const h = await setup({ env: { DISCORD_CLIENT_ID: "" } });
    expect((await h.call("POST", "/api/auth/oauth/myspace", { body: {} })).json.error).toBe("provider_unavailable");
    const r = await h.call("POST", "/api/auth/oauth/discord", { body: {} });
    expect(r.status).toBe(404);
    expect(r.json.error).toBe("provider_unavailable");
    expect((await h.call("POST", "/api/auth/oauth/google", { body: { redirect: "https://evil.test/" } })).status).toBe(400);
  });

  it("links Google to the calling player, sending the PKCE verifier", async () => {
    const h = await setup();
    const a = await h.anon();
    const seen = provider(h, { sub: "g-42", email: "fern@gmail.com", email_verified: true });
    const { url, location } = await roundTrip(h, "google", a.token, "/galaxy.html");
    expect(location).toMatch(/^http:\/\/game\.test\/galaxy\.html#auth=/);

    const tokenCall = seen[0]!;
    expect(tokenCall.url).toBe("https://oauth2.googleapis.com/token");
    expect(tokenCall.body!.get("code")).toBe("the-code");
    expect(tokenCall.body!.get("grant_type")).toBe("authorization_code");
    expect(tokenCall.body!.get("client_secret")).toBe("g-secret");
    const verifier = tokenCall.body!.get("code_verifier")!;
    expect(base64url(await sha256(verifier))).toBe(url.searchParams.get("code_challenge"));
    expect(seen[1]).toMatchObject({ url: "https://openidconnect.googleapis.com/v1/userinfo", auth: "Bearer at-123" });

    const r = await h.call("POST", "/api/auth/redeem", { body: { code: codeIn(location) } });
    expect(r.json.player).toMatchObject({ id: a.player.id, linked: true });
    expect((await h.call("GET", "/api/me", { token: r.json.token })).json.identities).toEqual([{ provider: "google", email: "fern@gmail.com" }]);
  });

  it("signs into the Discord owner and merges the anonymous device", async () => {
    const h = await setup();
    provider(h, { id: "d-7", email: "x@y.z", verified: false });
    const a = await h.anon();
    const first = await roundTrip(h, "discord", a.token);
    await h.call("POST", "/api/auth/redeem", { body: { code: codeIn(first.location) } });
    expect(await h.db.get("SELECT email FROM identities WHERE provider = 'discord'")).toEqual({ email: null });

    const b = await h.anon();
    await h.call("POST", "/api/runs", { token: b.token, body: h.campaignRun("first-steps", 2500, 8) });
    const second = await roundTrip(h, "discord", b.token);
    const r = await h.call("POST", "/api/auth/redeem", { body: { code: codeIn(second.location) } });
    expect(r.json).toMatchObject({ merged: true, player: { id: a.player.id } });
    expect(await h.db.get("SELECT player_id FROM best_scores")).toEqual({ player_id: a.player.id });
  });

  it("creates a player when nobody is signed in", async () => {
    const h = await setup();
    provider(h, { sub: "g-new", email: "new@gmail.com", email_verified: true });
    const { location } = await roundTrip(h, "google");
    const r = await h.call("POST", "/api/auth/redeem", { body: { code: codeIn(location) } });
    expect(r.status).toBe(200);
    expect(r.json.player.linked).toBe(true);
  });

  it("states work once, for their provider, before they expire", async () => {
    const h = await setup();
    provider(h, { sub: "g-1" });
    const { state } = await roundTrip(h, "google");
    const reuse = await h.call("GET", `/api/auth/oauth/google/callback?code=c&state=${state}`);
    expect(reuse.headers.get("location")).toBe("http://game.test/#auth_error=bad_link");

    const start = await h.call("POST", "/api/auth/oauth/google", { body: {} });
    const s2 = new URL(start.json.url).searchParams.get("state")!;
    expect((await h.call("GET", `/api/auth/oauth/discord/callback?code=c&state=${s2}`)).headers.get("location")).toContain("auth_error=bad_link");

    const start3 = await h.call("POST", "/api/auth/oauth/google", { body: {} });
    const s3 = new URL(start3.json.url).searchParams.get("state")!;
    h.clock.t += 11 * 60_000;
    expect((await h.call("GET", `/api/auth/oauth/google/callback?code=c&state=${s3}`)).headers.get("location")).toContain("auth_error=bad_link");
  });

  it("handles a cancelled consent and a failing provider", async () => {
    const h = await setup();
    const start = await h.call("POST", "/api/auth/oauth/google", { body: { redirect: "/play.html" } });
    const state = new URL(start.json.url).searchParams.get("state")!;
    const cancelled = await h.call("GET", `/api/auth/oauth/google/callback?error=access_denied&state=${state}`);
    expect(cancelled.headers.get("location")).toBe("http://game.test/play.html#auth_error=cancelled");

    provider(h, {}, { tokenStatus: 400 });
    const { location } = await roundTrip(h, "google");
    expect(location).toBe("http://game.test/#auth_error=provider_failed");
    provider(h, { nothing: true });
    expect((await roundTrip(h, "discord")).location).toContain("auth_error=provider_failed");
  });
});
