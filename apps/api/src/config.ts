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
  /**
   * Read the client address from a proxy's header (only behind a proxy you trust): `true` tries
   * CF-Connecting-IP, then X-Forwarded-For, then X-Real-IP; a header name reads only that header
   * (e.g. `x-real-ip` behind the proxy, which overwrites it, where a client could still send its own
   * CF-Connecting-IP).
   */
  trustProxy: boolean | string;
  google: OAuthClient | null;
  discord: OAuthClient | null;
  /** This server's build, as the deploy names it (`APP_VERSION`, e.g. a commit hash), for the insights page. */
  version: string;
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
    trustProxy: trustProxyOf(env.TRUST_PROXY),
    google: client(env, "GOOGLE"),
    discord: client(env, "DISCORD"),
    version: env.APP_VERSION?.trim() || "dev",
  };
}

/** `TRUST_PROXY`: off, on (the usual headers), or the one header to read. */
function trustProxyOf(v: string | undefined): boolean | string {
  const t = v?.trim().toLowerCase() ?? "";
  if (!t || t === "0" || t === "false") return false;
  if (t === "1" || t === "true") return true;
  return /^[a-z0-9-]+$/.test(t) ? t : false;
}
