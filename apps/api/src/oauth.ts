import type { OAuthClient } from "./config";

/**
 * Google and Discord sign-in: the authorisation code flow with PKCE (S256). We only read who the
 * player is (a stable id, and an address if the provider shares one) from the userinfo endpoint,
 * so there are no ID tokens to verify.
 */
export type OAuthProvider = "google" | "discord";
export const OAUTH_PROVIDERS: readonly OAuthProvider[] = ["google", "discord"];

export interface OAuthUser {
  subject: string;
  email: string | null;
}

interface ProviderDef {
  authorize: string;
  token: string;
  userinfo: string;
  scope: string;
  extra: Record<string, string>;
  user(json: Record<string, unknown>): OAuthUser | null;
}

const asString = (v: unknown) => (typeof v === "string" && v ? v : null);

const PROVIDERS: Record<OAuthProvider, ProviderDef> = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    userinfo: "https://openidconnect.googleapis.com/v1/userinfo",
    scope: "openid email",
    extra: { prompt: "select_account" },
    user: (j) => {
      const subject = asString(j.sub);
      return subject ? { subject, email: j.email_verified === true ? asString(j.email) : null } : null;
    },
  },
  discord: {
    authorize: "https://discord.com/oauth2/authorize",
    token: "https://discord.com/api/oauth2/token",
    userinfo: "https://discord.com/api/users/@me",
    scope: "identify email",
    extra: { prompt: "none" },
    user: (j) => {
      const subject = asString(j.id);
      return subject ? { subject, email: j.verified === true ? asString(j.email) : null } : null;
    },
  },
};

/** The provider's consent page to send the player to. */
export function authorizeUrl(p: OAuthProvider, client: OAuthClient, redirectUri: string, state: string, challenge: string): string {
  const d = PROVIDERS[p];
  const q = new URLSearchParams({
    response_type: "code",
    client_id: client.clientId,
    redirect_uri: redirectUri,
    scope: d.scope,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...d.extra,
  });
  return `${d.authorize}?${q}`;
}

/** Swap the callback's code for an access token, then read the user. Throws on any failure. */
export async function exchange(p: OAuthProvider, client: OAuthClient, redirectUri: string, code: string, verifier: string, fetcher: typeof fetch): Promise<OAuthUser> {
  const d = PROVIDERS[p];
  const res = await fetcher(d.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      client_id: client.clientId,
      client_secret: client.clientSecret,
    }).toString(),
  });
  if (!res.ok) throw new Error(`${p} token exchange: ${res.status}`);
  const tok = (await res.json()) as Record<string, unknown>;
  const access = asString(tok.access_token);
  if (!access) throw new Error(`${p} token exchange: no access token`);
  const me = await fetcher(d.userinfo, { headers: { authorization: `Bearer ${access}`, accept: "application/json" } });
  if (!me.ok) throw new Error(`${p} userinfo: ${me.status}`);
  const user = d.user((await me.json()) as Record<string, unknown>);
  if (!user) throw new Error(`${p} userinfo: no user id`);
  return user;
}
