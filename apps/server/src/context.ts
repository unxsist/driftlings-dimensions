import type { Context, Hono } from "hono";
import { getConnInfo } from "hono/bun";
import { OAUTH_PROVIDERS, type OAuthProvider } from "@lr/net/types";
import type { AppEnv } from "./auth";
import type { Db } from "./db/client";
import { HttpError } from "./http";
import type { RateLimits, TokenBucket } from "./ratelimit";
import type { Verifier } from "./verify/pool";

export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface OAuthCreds {
  clientId: string;
  clientSecret: string;
}

export interface ServerConfig {
  /** Allowed CORS origins (and OAuth redirect targets). */
  clientOrigins: string[];
  /** Public base URL of this server, used for OAuth redirect_uri. */
  publicUrl: string;
  oauth: Partial<Record<OAuthProvider, OAuthCreds>>;
  /** Trust X-Forwarded-For for client IPs (behind a reverse proxy). */
  trustProxy: boolean;
}

export function configFromEnv(env: Record<string, string | undefined> = process.env): ServerConfig {
  const port = env.PORT ?? "8787";
  const oauth: ServerConfig["oauth"] = {};
  for (const p of OAUTH_PROVIDERS) {
    const id = env[`${p.toUpperCase()}_CLIENT_ID`];
    const secret = env[`${p.toUpperCase()}_CLIENT_SECRET`];
    if (id && secret) oauth[p] = { clientId: id, clientSecret: secret };
  }
  const origins = ["http://localhost:5173", "http://127.0.0.1:5173"];
  for (const o of (env.CLIENT_ORIGIN ?? "").split(",")) if (o.trim()) origins.push(o.trim().replace(/\/+$/, ""));
  return {
    clientOrigins: origins,
    publicUrl: (env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/+$/, ""),
    oauth,
    trustProxy: env.TRUST_PROXY === "1" || env.TRUST_PROXY === "true",
  };
}

export interface AppDeps {
  db: Db;
  dbKind: "pglite" | "postgres";
  verifier: Verifier;
  config?: Partial<ServerConfig>;
  /** Pass null to disable rate limiting (tests). */
  rateLimits?: RateLimits | null;
  /** Clock override (tests). */
  now?: () => Date;
  /** fetch used for OAuth provider calls (tests). */
  fetch?: FetchFn;
}

export interface Ctx {
  db: Db;
  dbKind: "pglite" | "postgres";
  verifier: Verifier;
  config: ServerConfig;
  limits: RateLimits | null;
  now: () => Date;
  fetch: FetchFn;
}

export type App = Hono<AppEnv>;

export function clientIp(c: Context, ctx: Ctx): string {
  if (ctx.config.trustProxy) {
    const xff = c.req.header("x-forwarded-for");
    if (xff) return xff.split(",")[0]!.trim();
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}

/** Throws 429 when the bucket for `key` is empty. */
export function rateLimit(ctx: Ctx, pick: (l: RateLimits) => TokenBucket, key: string): void {
  if (!ctx.limits) return;
  const bucket = pick(ctx.limits);
  if (!bucket.take(key)) {
    throw new HttpError(429, "rate_limited", "Slow down a little!", { retryAfter: bucket.retryAfter(key) });
  }
}
