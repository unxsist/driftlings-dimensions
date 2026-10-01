/**
 * The server's settings, read from environment variables (documented in `.env.example`). Kept
 * free of `process` so a Worker can pass its own env record.
 */
export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}

export interface Config {
  /** Where players reach the API (magic links and OAuth callbacks point here). No trailing slash. */
  publicUrl: string;
  /** Where the game is (redirects after sign-in, the share page). No trailing slash. */
  appUrl: string;
  /** Origins allowed to call the API from a browser (CORS). */
  origins: string[];
  /** Mixed into address hashes so stored hashes can't be reversed by guessing addresses. */
  ipSalt: string;
  /** Read the client address from X-Forwarded-For (only behind a proxy you trust). */
  trustProxy: boolean;
  google: OAuthClient | null;
  discord: OAuthClient | null;
}

export type Env = Record<string, string | undefined>;

const trimSlash = (s: string) => s.replace(/\/+$/, "");

function client(env: Env, prefix: string): OAuthClient | null {
  const clientId = env[`${prefix}_CLIENT_ID`]?.trim();
  const clientSecret = env[`${prefix}_CLIENT_SECRET`]?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function loadConfig(env: Env): Config {
  const publicUrl = trimSlash(env.PUBLIC_URL?.trim() || "http://localhost:5173");
  const appUrl = trimSlash(env.APP_URL?.trim() || publicUrl);
  const origins = (env.ORIGINS ?? "")
    .split(",")
    .map((s) => trimSlash(s.trim()))
    .filter(Boolean);
  // Unset: the game's own origin and the local dev server.
  const defaults = origins.length ? [appUrl] : [appUrl, "http://localhost:5173", "http://127.0.0.1:5173"];
  for (const o of defaults) if (!origins.includes(o)) origins.push(o);
  return {
    publicUrl,
    appUrl,
    origins,
    ipSalt: env.IP_SALT?.trim() || "driftlings-dev-salt",
    trustProxy: env.TRUST_PROXY === "1" || env.TRUST_PROXY === "true",
    google: client(env, "GOOGLE"),
    discord: client(env, "DISCORD"),
  };
}
