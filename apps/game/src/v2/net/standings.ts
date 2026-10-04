import type { StandingScope, StandingsIndexResponse, StandingsResponse } from "@driftlings/net";
import { maybeAuthed } from "./account";

/**
 * The campaign boards: every campaign board at a glance (with the player's places), and the
 * boards over many levels (overall, or one world's). A level's own board is `leaderboard()`.
 */

/** Every campaign level's board size and the player's place on it, and the overall and world boards'. */
export const standingsIndex = (signal?: AbortSignal) => maybeAuthed<StandingsIndexResponse>("GET", "/api/standings", undefined, { signal });

/** A board over many levels: the top `limit` (default 20), plus the player's row and their neighbours. */
export function standings(scope: StandingScope, opts: { around?: "me"; limit?: number; signal?: AbortSignal } = {}): Promise<StandingsResponse> {
  const q = new URLSearchParams();
  if (opts.limit) q.set("limit", String(opts.limit));
  if (opts.around) q.set("around", opts.around);
  const qs = q.toString();
  const path = scope === "overall" ? "/api/standings/overall" : `/api/standings/world/${encodeURIComponent(scope.slice(6))}`;
  return maybeAuthed<StandingsResponse>("GET", `${path}${qs ? `?${qs}` : ""}`, undefined, { signal: opts.signal });
}
