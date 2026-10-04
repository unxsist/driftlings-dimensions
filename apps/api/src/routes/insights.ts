import { Hono } from "hono";
import type { AppEnv } from "../context";
import { needAdmin } from "../guards";
import { communityInsight, funnelInsight, healthInsight, mixInsight, playersInsight, rangeOf } from "../insights";
import { flushMetrics } from "../metrics";

/** The owner's insights (insights.html), for admins: `?range=24h|7d|30d|90d` on each. */
export const insights = new Hono<AppEnv>();

const parts = {
  players: playersInsight,
  funnel: funnelInsight,
  mix: mixInsight,
  community: communityInsight,
  health: healthInsight,
} as const;

for (const [name, read] of Object.entries(parts)) {
  insights.get(`/api/insights/${name}`, async (c) => {
    needAdmin(c);
    const ctx = c.get("ctx");
    // What's still in memory first, so the page is up to this minute.
    await flushMetrics(ctx);
    c.header("Cache-Control", "no-store");
    return c.json(await read(ctx, rangeOf(c.req.query("range"))));
  });
}
