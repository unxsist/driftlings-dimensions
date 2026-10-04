import { Hono } from "hono";
import { LIMITS, type AnonResponse, type EmailStartResponse, type LogoutResponse, type MeResponse, type OAuthStartResponse, type ProvidersResponse, type RedeemResponse } from "@driftlings/net";
import { claimAuthCode, createPlayer, createSession, identitiesOf, issueAuthCode, linkIdentity, playerById, playerView, renamePlayer } from "../accounts";
import type { AppEnv } from "../context";
import { pkce, sha256hex, token } from "../crypto";
import { ipHash, needActive, needPlayer, rate } from "../guards";
import { esc, fail, readBytes, readJson, safeRedirect, str } from "../http";
import { magicLinkMail } from "../mail";
import { OAUTH_PROVIDERS, authorizeUrl, exchange, type OAuthProvider } from "../oauth";
import { nameProblem, profane, tidyName } from "../words";
import { pageLang, pageWords } from "../i18n";

/** Sign-in: anonymous players, renames, magic links, Google and Discord, one-time codes. */
export const auth = new Hono<AppEnv>();

const SMALL = 4 * 1024;
const OAUTH_MINUTES = 10;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

auth.post("/api/auth/anon", async (c) => {
  const ctx = c.get("ctx");
  await rate(c, "anon", await ipHash(c));
  const row = await createPlayer(ctx);
  ctx.metrics.count("player", "", ctx.now());
  const body: AnonResponse = { token: await createSession(ctx, row.id), player: await playerView(ctx, row) };
  return c.json(body, 201);
});

auth.get("/api/me", async (c) => {
  const ctx = c.get("ctx");
  const p = needPlayer(c);
  const body: MeResponse = { player: await playerView(ctx, p), identities: await identitiesOf(ctx, p.id) };
  return c.json(body);
});

auth.patch("/api/me", async (c) => {
  const ctx = c.get("ctx");
  const p = needActive(c);
  const req = await readJson(c.req.raw, SMALL);
  const name = tidyName(str(req, "name", { max: 200 }));
  const problem = nameProblem(name);
  if (problem) fail(422, "bad_name", problem);
  if (profane(name)) fail(422, "profanity", "Let's pick a kinder name.");
  if (name !== p.name) {
    await rate(c, "renames", p.id);
    await renamePlayer(ctx, p.id, name);
  }
  const row = (await playerById(ctx, p.id))!;
  const body: MeResponse = { player: await playerView(ctx, row), identities: await identitiesOf(ctx, p.id) };
  return c.json(body);
});

auth.get("/api/auth/providers", (c) => {
  const ctx = c.get("ctx");
  const body: ProvidersResponse = { email: !!ctx.mailer, google: !!ctx.config.google, discord: !!ctx.config.discord };
  return c.json(body);
});

auth.post("/api/auth/email/start", async (c) => {
  const ctx = c.get("ctx");
  if (!ctx.mailer) fail(404, "provider_unavailable", "Email sign-in isn't switched on here.");
  const caller = c.get("player");
  if (caller?.banned) fail(403, "banned", "This account can't sign in elsewhere.");
  const req = await readJson(c.req.raw, SMALL);
  const email = str(req, "email", { max: 254 }).trim().toLowerCase();
  if (!EMAIL.test(email)) fail(400, "bad_request", "That doesn't look like an email address.");
  const redirect = safeRedirect(req.redirect);
  await rate(c, "emailPerIp", await ipHash(c));
  await rate(c, "emailPerAddress", await sha256hex(email));
  const t = token(ctx.random);
  await ctx.db.run(
    "INSERT INTO magic_links (token_hash, email, player_id, redirect, expires_at) VALUES (?, ?, ?, ?, ?)",
    await sha256hex(t), email, caller?.id ?? null, redirect, ctx.now() + LIMITS.magicLinkMinutes * 60_000,
  );
  const link = `${ctx.config.publicUrl}/api/auth/email/verify?token=${encodeURIComponent(t)}`;
  await ctx.mailer!.send(magicLinkMail(email, link, LIMITS.magicLinkMinutes));
  const body: EmailStartResponse = { sent: true };
  return c.json(body, 202);
});

/** Back to the game with a one-time code (or a reason it didn't work). */
function backToGame(appUrl: string, redirect: string, hash: string) {
  return `${appUrl}${redirect}#${hash}`;
}

/**
 * The magic link itself only shows a page that posts the token back: mail scanners that open
 * links ahead of the player (and never run scripts or submit forms) then can't use it up.
 */
auth.get("/api/auth/email/verify", (c) => {
  const t = (c.req.query("token") ?? "").slice(0, 100);
  const lang = pageLang(c.req.header("accept-language")), words = pageWords(lang);
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  return c.html(`<!doctype html>
<html lang="${lang}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(words.signInTitle)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:18px/1.4 system-ui,sans-serif;background:#f6e3d6;color:#4a3328}button{font:inherit;padding:.6em 1.4em;border-radius:999px;border:0;background:#6b3fa0;color:#fff;cursor:pointer}</style>
</head>
<body>
<form method="post" action="/api/auth/email/verify"><input type="hidden" name="token" value="${esc(t)}"><button>${esc(words.signIn)}</button></form>
<script>document.forms[0].submit();</script>
</body>
</html>
`);
});

auth.post("/api/auth/email/verify", async (c) => {
  const ctx = c.get("ctx");
  const form = new URLSearchParams(new TextDecoder().decode(await readBytes(c.req.raw, SMALL)));
  const hash = await sha256hex(form.get("token") ?? "");
  const now = ctx.now();
  const claimed = await ctx.db.run("UPDATE magic_links SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?", now, hash, now);
  const row = claimed.changes === 1 ? await ctx.db.get<{ email: string; player_id: string | null; redirect: string }>("SELECT email, player_id, redirect FROM magic_links WHERE token_hash = ?", hash) : undefined;
  if (!row) return c.redirect(backToGame(ctx.config.appUrl, "/", "auth_error=bad_link"), 303);
  const { playerId, merged } = await linkIdentity(ctx, row.player_id, "email", row.email, row.email);
  const code = await issueAuthCode(ctx, playerId, merged);
  return c.redirect(backToGame(ctx.config.appUrl, row.redirect, `auth=${code}`), 303);
});

function oauthProvider(name: string): OAuthProvider {
  return (OAUTH_PROVIDERS as readonly string[]).includes(name) ? (name as OAuthProvider) : fail(404, "provider_unavailable", "No such sign-in provider.");
}

const callbackUrl = (publicUrl: string, p: OAuthProvider) => `${publicUrl}/api/auth/oauth/${p}/callback`;

auth.post("/api/auth/oauth/:provider", async (c) => {
  const ctx = c.get("ctx");
  const p = oauthProvider(c.req.param("provider"));
  const client = ctx.config[p] ?? fail(404, "provider_unavailable", `${p} sign-in isn't switched on here.`);
  const caller = c.get("player");
  if (caller?.banned) fail(403, "banned", "This account can't sign in elsewhere.");
  const req = await readJson(c.req.raw, SMALL);
  const redirect = safeRedirect(req.redirect);
  await rate(c, "oauthStart", await ipHash(c));
  const state = token(ctx.random);
  const { verifier, challenge } = await pkce(ctx.random);
  await ctx.db.run(
    "INSERT INTO oauth_states (state, player_id, provider, verifier, redirect, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
    state, caller?.id ?? null, p, verifier, redirect, ctx.now() + OAUTH_MINUTES * 60_000,
  );
  const body: OAuthStartResponse = { url: authorizeUrl(p, client, callbackUrl(ctx.config.publicUrl, p), state, challenge) };
  return c.json(body);
});

auth.get("/api/auth/oauth/:provider/callback", async (c) => {
  const ctx = c.get("ctx");
  const p = oauthProvider(c.req.param("provider"));
  const client = ctx.config[p] ?? fail(404, "provider_unavailable", `${p} sign-in isn't switched on here.`);
  const state = c.req.query("state") ?? "";
  const row = await ctx.db.get<{ player_id: string | null; provider: string; verifier: string; redirect: string; expires_at: number }>("SELECT * FROM oauth_states WHERE state = ?", state);
  // A state works once, whatever happens next.
  if (row) await ctx.db.run("DELETE FROM oauth_states WHERE state = ?", state);
  const app = ctx.config.appUrl;
  if (!row || row.provider !== p || row.expires_at <= ctx.now()) return c.redirect(backToGame(app, "/", "auth_error=bad_link"), 302);
  const code = c.req.query("code");
  if (!code || c.req.query("error")) return c.redirect(backToGame(app, row.redirect, "auth_error=cancelled"), 302);
  let user;
  try {
    user = await exchange(p, client, callbackUrl(ctx.config.publicUrl, p), code, row.verifier, ctx.fetch);
  } catch (e) {
    ctx.log(`oauth ${p}: ${(e as Error).message}`);
    return c.redirect(backToGame(app, row.redirect, "auth_error=provider_failed"), 302);
  }
  const { playerId, merged } = await linkIdentity(ctx, row.player_id, p, user.subject, user.email);
  const one = await issueAuthCode(ctx, playerId, merged);
  return c.redirect(backToGame(app, row.redirect, `auth=${one}`), 302);
});

auth.post("/api/auth/redeem", async (c) => {
  const ctx = c.get("ctx");
  await rate(c, "redeem", await ipHash(c));
  const req = await readJson(c.req.raw, SMALL);
  const { playerId, merged } = await claimAuthCode(ctx, str(req, "code", { max: 100 }));
  const row = (await playerById(ctx, playerId)) ?? fail(400, "bad_link", "That account is gone.");
  const body: RedeemResponse = { token: await createSession(ctx, row.id), player: await playerView(ctx, row), merged };
  return c.json(body);
});

auth.post("/api/auth/logout", async (c) => {
  const ctx = c.get("ctx");
  needPlayer(c);
  await ctx.db.run("DELETE FROM sessions WHERE token_hash = ?", c.get("tokenHash"));
  const body: LogoutResponse = { ok: true };
  return c.json(body);
});
