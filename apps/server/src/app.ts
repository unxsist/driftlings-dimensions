import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { SIM_VERSION } from "@lr/sim";
import type { HealthResponse } from "@lr/net/types";
import { loadPlayer, type AppEnv } from "./auth";
import { configFromEnv, type App, type AppDeps, type Ctx } from "./context";
import { HttpError } from "./http";
import { defaultRateLimits } from "./ratelimit";
import { authRoutes } from "./routes/auth";
import { leaderboardRoutes } from "./routes/leaderboards";
import { runRoutes } from "./routes/runs";
import { runV2Routes } from "./routes/runsV2";
import { socialRoutes } from "./routes/social";
import { ugcRoutes } from "./routes/ugc";

const DEFAULT_BODY_LIMIT = 64 * 1024;

export function createApp(deps: AppDeps): App {
  const ctx: Ctx = {
    db: deps.db,
    dbKind: deps.dbKind,
    verifier: deps.verifier,
    config: { ...configFromEnv(), ...deps.config },
    limits: deps.rateLimits === undefined ? defaultRateLimits() : deps.rateLimits,
    now: deps.now ?? (() => new Date()),
    fetch: deps.fetch ?? ((input, init) => fetch(input, init)),
  };

  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      if (err.status === 429 && typeof err.extra.retryAfter === "number") c.header("Retry-After", String(err.extra.retryAfter));
      return c.json(err.body(), err.status);
    }
    if (err instanceof HTTPException) return c.json({ error: `http_${err.status}`, message: err.message }, err.status);
    console.error("[server] unhandled error", err);
    return c.json({ error: "internal", message: "Internal server error" }, 500);
  });
  app.notFound((c) => c.json({ error: "not_found", message: `No route for ${c.req.method} ${c.req.path}` }, 404));

  app.use(
    "/api/*",
    cors({
      origin: (origin) => (ctx.config.clientOrigins.includes(origin) ? origin : null),
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization"],
      exposeHeaders: ["Retry-After", "X-Auth-Invalid"],
      maxAge: 86400,
    }),
  );
  const defaultLimit = bodyLimit({
    maxSize: DEFAULT_BODY_LIMIT,
    onError: () => {
      throw new HttpError(413, "too_large", `Request body exceeds ${DEFAULT_BODY_LIMIT} bytes`);
    },
  });
  app.use("/api/*", async (c, next) => {
    // POST /api/levels has its own, larger limit.
    if (c.req.method === "POST" && c.req.path === "/api/levels") return next();
    return defaultLimit(c, next);
  });
  app.use("/api/*", loadPlayer(ctx.db));

  app.get("/api/health", (c) => {
    const res: HealthResponse = { ok: true, simVersion: SIM_VERSION, db: ctx.dbKind, time: ctx.now().toISOString() };
    return c.json(res);
  });

  authRoutes(app, ctx);
  runRoutes(app, ctx);
  runV2Routes(app, ctx);
  leaderboardRoutes(app, ctx);
  socialRoutes(app, ctx);
  ugcRoutes(app, ctx);
  return app;
}
