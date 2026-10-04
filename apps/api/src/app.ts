import { Hono } from "hono";
import { cors } from "hono/cors";
import type { HealthResponse } from "@driftlings/net";
import type { AppEnv, Ctx, Deps } from "./context";
import { secureRandom } from "./crypto";
import { session } from "./guards";
import { ApiError } from "./http";
import { dbRateLimiter } from "./limits";
import { metricsCollector, requestMetrics, routeOf } from "./metrics";
import { events } from "./routes/events";
import { insights } from "./routes/insights";
import { auth } from "./routes/auth";
import { levels } from "./routes/levels";
import { mod } from "./routes/mod";
import { runs } from "./routes/runs";
import { share } from "./routes/share";
import { standingsRoutes } from "./routes/standings";

export type { Deps } from "./context";

/** Fill in the defaults for anything the platform didn't provide. */
export function contextOf(deps: Deps): Ctx {
  const now = deps.now ?? Date.now;
  return {
    ...deps,
    now,
    random: deps.random ?? secureRandom,
    fetch: deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a)),
    limiter: deps.limiter ?? dbRateLimiter(deps.db, now),
    log: deps.log ?? ((line: string) => console.log(line)),
    metrics: deps.metrics ?? metricsCollector(),
    startedAt: deps.startedAt ?? now(),
    runtime: deps.runtime ?? "",
  };
}

/**
 * The Driftlings community API as a Hono app. Portable: everything platform-specific (database,
 * blob store, mail, clock, randomness) comes in through `deps`, so the same app runs on Node
 * (`node.ts`), and later on Workers, Deno or Bun with their own adapters.
 */
export function createApp(deps: Deps): Hono<AppEnv> {
  const ctx = contextOf(deps);
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    c.set("ctx", ctx);
    await next();
    c.header("X-Content-Type-Options", "nosniff");
  });
  app.use("*", requestMetrics);
  app.use(
    "/api/*",
    cors({
      origin: (origin) => (ctx.config.origins.includes(origin) ? origin : null),
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Authorization", "Content-Type"],
      exposeHeaders: ["Retry-After"],
      maxAge: 86_400,
    }),
  );
  app.use("/api/*", session);

  app.get("/api/health", (c) => {
    const body: HealthResponse = { ok: true, simVersion: ctx.game.simVersion, rules: ctx.game.label, time: ctx.now() };
    c.header("Cache-Control", "no-store");
    return c.json(body);
  });
  app.route("/", auth);
  app.route("/", runs);
  app.route("/", standingsRoutes);
  app.route("/", levels);
  app.route("/", mod);
  app.route("/", share);
  app.route("/", events);
  app.route("/", insights);

  app.notFound((c) => {
    ctx.metrics.count("err", "not_found", ctx.now());
    return c.json({ error: "not_found", message: "Nothing lives at that path." }, 404);
  });
  app.onError((err, c) => {
    /** Note a server error for the insights page: its first lines, never anything about who asked. */
    const keep = (status: number, code: string, message: string) =>
      ctx.db
        .run("INSERT INTO api_errors (at, route, status, code, message) VALUES (?, ?, ?, ?, ?)", ctx.now(), routeOf(c), status, code, message.split("\n").slice(0, 4).join("\n").slice(0, 600))
        .catch(() => undefined);
    if (err instanceof ApiError) {
      if (err.extra.retryAfter) c.header("Retry-After", String(err.extra.retryAfter));
      if (err.status < 500) ctx.metrics.count("err", err.code, ctx.now());
      else void keep(err.status, err.code, err.message);
      return c.json(err.body(), err.status as 400);
    }
    ctx.log(`error ${c.req.method} ${c.req.path}: ${(err as Error)?.stack ?? err}`);
    void keep(500, "server_error", String((err as Error)?.stack ?? err));
    return c.json({ error: "server_error", message: "Something went wrong on our side." }, 500);
  });
  return app;
}
