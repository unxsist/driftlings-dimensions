import type { Ctx } from "./context";
import { recomputeHot } from "./levelStore";
import { upgradeBoards } from "./upgrade";

/**
 * Housekeeping on a timer (Node's interval, or a Worker's cron): hot scores, expired rows, and
 * best runs from an older simulation carried over (or dropped) a batch at a time.
 */
export async function maintain(ctx: Ctx): Promise<{ hot: number; boards: { kept: number; dropped: number } }> {
  const now = ctx.now();
  const day = 86_400_000;
  await ctx.db.batch([
    { sql: "DELETE FROM magic_links WHERE expires_at < ?", params: [now - day] },
    { sql: "DELETE FROM oauth_states WHERE expires_at < ?", params: [now] },
    { sql: "DELETE FROM auth_codes WHERE expires_at < ?", params: [now - day] },
  ]);
  await ctx.limiter.prune();
  const boards = await upgradeBoards(ctx);
  return { hot: await recomputeHot(ctx), boards };
}
