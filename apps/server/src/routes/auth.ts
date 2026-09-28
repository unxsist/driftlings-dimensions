import { randomBytes } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { OAUTH_PROVIDERS, type AuthResponse, type MeResponse, type OAuthProvider, type RenameResponse } from "@lr/net/types";
import { createSession, findPlayerByToken, generateToken, hashToken, requirePlayer, toPlayerSelf } from "../auth";
import type { App, Ctx } from "../context";
import { clientIp, rateLimit } from "../context";
import { achievements, follows, players, sessions } from "../db/schema";
import { bad, HttpError, iso, readJson } from "../http";
import { generateName, validateName } from "../names";

interface ProviderSpec {
  authorize: string;
  token: string;
  user: string;
  scope: string;
  /** Extract a stable id and a display name from the user endpoint. */
  parse(u: Record<string, unknown>): { id: string; name: string | null };
}

const PROVIDERS: Record<OAuthProvider, ProviderSpec> = {
  github: {
    authorize: "https://github.com/login/oauth/authorize",
    token: "https://github.com/login/oauth/access_token",
    user: "https://api.github.com/user",
    scope: "read:user",
    parse: (u) => ({ id: String(u.id ?? ""), name: typeof u.login === "string" ? u.login : null }),
  },
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    user: "https://openidconnect.googleapis.com/v1/userinfo",
    scope: "openid profile",
    parse: (u) => ({ id: String(u.sub ?? ""), name: typeof u.given_name === "string" ? u.given_name : typeof u.name === "string" ? u.name : null }),
  },
  discord: {
    authorize: "https://discord.com/oauth2/authorize",
    token: "https://discord.com/api/oauth2/token",
    user: "https://discord.com/api/users/@me",
    scope: "identify",
    parse: (u) => ({ id: String(u.id ?? ""), name: typeof u.global_name === "string" ? u.global_name : typeof u.username === "string" ? u.username : null }),
  },
};

/** Pending OAuth flows: state → who started it and where to send them back. In-memory, 10 minute TTL. */
const pendingStates = new Map<string, { playerId: string | null; redirect: string | null; provider: OAuthProvider; at: number }>();
const STATE_TTL = 10 * 60_000;

function prunePending(now: number): void {
  for (const [k, v] of pendingStates) if (now - v.at > STATE_TTL) pendingStates.delete(k);
}

async function createAnonPlayer(ctx: Ctx): Promise<AuthResponse> {
  const token = generateToken();
  const tokenHash = hashToken(token);
  const [p] = await ctx.db.insert(players).values({ name: generateName(), anonTokenHash: tokenHash }).returning();
  await ctx.db.insert(sessions).values({ tokenHash, playerId: p!.id });
  return { player: toPlayerSelf(p!), token };
}

export function authRoutes(app: App, ctx: Ctx): void {
  app.post("/api/auth/anon", async (c) => {
    rateLimit(ctx, (l) => l.anon, `ip:${clientIp(c, ctx)}`);
    return c.json(await createAnonPlayer(ctx), 201);
  });

  app.get("/api/me", async (c) => {
    const p = requirePlayer(c);
    const [ach, fol] = await Promise.all([
      ctx.db.select().from(achievements).where(eq(achievements.playerId, p.id)).orderBy(asc(achievements.unlockedAt)),
      ctx.db
        .select({ id: players.id, name: players.name })
        .from(follows)
        .innerJoin(players, eq(players.id, follows.followee))
        .where(eq(follows.follower, p.id))
        .orderBy(asc(players.name)),
    ]);
    const body: MeResponse = {
      player: toPlayerSelf(p),
      achievements: ach.map((a) => ({ id: a.achievementId, unlockedAt: iso(a.unlockedAt) })),
      following: fol,
    };
    return c.json(body);
  });

  app.patch("/api/me", async (c) => {
    const p = requirePlayer(c);
    rateLimit(ctx, (l) => l.writes, p.id);
    const body = await readJson(c);
    const v = validateName(body.name);
    if (!v.ok) throw bad(v.error, "invalid_name");
    const [row] = await ctx.db.update(players).set({ name: v.name }).where(eq(players.id, p.id)).returning();
    const res: RenameResponse = { player: toPlayerSelf(row!) };
    return c.json(res);
  });

  // ─── OAuth scaffolding ────────────────────────────────────────────────────

  const providerOf = (raw: string): OAuthProvider => {
    if (!(OAUTH_PROVIDERS as readonly string[]).includes(raw)) throw new HttpError(404, "unknown_provider", `Unknown OAuth provider "${raw}"`);
    return raw as OAuthProvider;
  };
  const credsOf = (provider: OAuthProvider) => {
    const creds = ctx.config.oauth[provider];
    if (!creds) {
      const P = provider.toUpperCase();
      throw new HttpError(501, "oauth_not_configured", `${provider} login is not configured on this server. Set ${P}_CLIENT_ID and ${P}_CLIENT_SECRET.`);
    }
    return creds;
  };
  const redirectUri = (provider: OAuthProvider) => `${ctx.config.publicUrl}/api/auth/${provider}/callback`;
  const allowedRedirect = (r: string | undefined): string | null => {
    if (!r) return null;
    try {
      const u = new URL(r);
      return ctx.config.clientOrigins.includes(u.origin) ? u.toString() : null;
    } catch {
      return null;
    }
  };

  /**
   * GET /api/auth/:provider/start?token=<anon token>&redirect=<client url>
   * Browser navigation cannot send headers, so the current token may be passed as a query param
   * (or the Authorization header when called via fetch).
   */
  app.get("/api/auth/:provider/start", async (c) => {
    const provider = providerOf(c.req.param("provider"));
    const creds = credsOf(provider);
    const qToken = c.req.query("token");
    const current = c.get("player") ?? (qToken ? await findPlayerByToken(ctx.db, qToken) : null);
    const redirectParam = c.req.query("redirect");
    const redirect = allowedRedirect(redirectParam);
    if (redirectParam && !redirect) throw bad("redirect must be on an allowed client origin", "invalid_redirect");
    const now = Date.now();
    prunePending(now);
    const state = randomBytes(24).toString("base64url");
    pendingStates.set(state, { playerId: current?.id ?? null, redirect, provider, at: now });
    const spec = PROVIDERS[provider];
    const url = new URL(spec.authorize);
    url.searchParams.set("client_id", creds.clientId);
    url.searchParams.set("redirect_uri", redirectUri(provider));
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", spec.scope);
    url.searchParams.set("state", state);
    return c.redirect(url.toString(), 302);
  });

  app.get("/api/auth/:provider/callback", async (c) => {
    const provider = providerOf(c.req.param("provider"));
    const creds = credsOf(provider);
    const state = c.req.query("state") ?? "";
    const pending = pendingStates.get(state);
    pendingStates.delete(state);
    if (!pending || pending.provider !== provider || Date.now() - pending.at > STATE_TTL) throw bad("Invalid or expired OAuth state", "invalid_state");

    const finish = (res: AuthResponse | { error: string }) => {
      if (pending.redirect) {
        const u = new URL(pending.redirect);
        u.hash = "error" in res ? `lr_error=${encodeURIComponent(res.error)}` : `lr_token=${encodeURIComponent(res.token)}`;
        return c.redirect(u.toString(), 302);
      }
      return "error" in res ? c.json({ error: "oauth_failed", message: res.error }, 400) : c.json(res);
    };

    const code = c.req.query("code");
    if (!code) return finish({ error: c.req.query("error") ?? "missing_code" });

    const spec = PROVIDERS[provider];
    let identity: { id: string; name: string | null };
    try {
      const tokRes = await ctx.fetch(spec.token, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          code,
          redirect_uri: redirectUri(provider),
          grant_type: "authorization_code",
        }),
      });
      const tok = (await tokRes.json()) as { access_token?: string };
      if (!tok.access_token) return finish({ error: "token_exchange_failed" });
      const userRes = await ctx.fetch(spec.user, {
        headers: { Authorization: `Bearer ${tok.access_token}`, Accept: "application/json", "User-Agent": "driftlings" },
      });
      identity = spec.parse((await userRes.json()) as Record<string, unknown>);
    } catch {
      return finish({ error: "provider_unreachable" });
    }
    if (!identity.id) return finish({ error: "no_provider_id" });

    // 1) Account already linked to this provider id → log into it.
    const [existing] = await ctx.db
      .select()
      .from(players)
      .where(and(eq(players.oauthProvider, provider), eq(players.oauthId, identity.id)))
      .limit(1);
    if (existing) return finish({ player: toPlayerSelf(existing), token: await createSession(ctx.db, existing.id) });

    // 2) Link to the anon player who started the flow (if it isn't linked to something else already).
    if (pending.playerId) {
      const [cur] = await ctx.db.select().from(players).where(eq(players.id, pending.playerId)).limit(1);
      if (cur && !cur.oauthProvider) {
        const [linked] = await ctx.db
          .update(players)
          .set({ oauthProvider: provider, oauthId: identity.id })
          .where(eq(players.id, cur.id))
          .returning();
        return finish({ player: toPlayerSelf(linked!), token: await createSession(ctx.db, cur.id) });
      }
    }

    // 3) Fresh account.
    const v = identity.name ? validateName(identity.name) : null;
    const [created] = await ctx.db
      .insert(players)
      .values({ name: v?.ok ? v.name : generateName(), oauthProvider: provider, oauthId: identity.id })
      .returning();
    return finish({ player: toPlayerSelf(created!), token: await createSession(ctx.db, created!.id) });
  });
}
