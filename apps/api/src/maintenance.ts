import type { Ctx } from "./context";
import { recomputeHot } from "./levelStore";

/** Housekeeping on a timer (Node's interval, or a Worker's cron): hot scores and expired rows. */
export async function maintain(ctx: Ctx): Promise<{ hot: number }> {
  const now = ctx.now();
  const day = 86_400_000;
  await ctx.db.batch([
    { sql: "DELETE FROM magic_links WHERE expires_at < ?", params: [now - day] },
    { sql: "DELETE FROM oauth_states WHERE expires_at < ?", params: [now] },
    { sql: "DELETE FROM auth_codes WHERE expires_at < ?", params: [now - day] },
  ]);
  await ctx.limiter.prune();
  return { hot: await recomputeHot(ctx) };
}
