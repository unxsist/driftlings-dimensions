import type {
  ModActionsResponse, ModLevelAction, ModPlayerAction, ModQueueResponse, ModResponse, RecomputeResponse,
} from "@driftlings/net";
import { authed } from "./account";

/** Moderation calls (admins only; everyone else gets ApiError `forbidden`). */

/** Hidden levels and levels with open reports, with their reports. */
export const modQueue = () => authed<ModQueueResponse>("GET", "/api/mod/queue");

/** Restore, remove, feature, unfeature or mark a level reviewed. */
export const modLevel = (code: string, action: ModLevelAction, note?: string) =>
  authed<ModResponse>("POST", `/api/mod/levels/${encodeURIComponent(code)}`, note ? { action, note } : { action });

/** Ban or unban a player (they keep browsing, but can't post). */
export const modPlayer = (id: string, action: ModPlayerAction, note?: string) =>
  authed<ModResponse>("POST", `/api/mod/players/${encodeURIComponent(id)}`, note ? { action, note } : { action });

/** The moderation log, newest first. */
export const modActions = (limit = 50) => authed<ModActionsResponse>("GET", `/api/mod/actions?limit=${limit}`);

/** Refresh every live level's hot score now. */
export const modRecompute = () => authed<RecomputeResponse>("POST", "/api/mod/recompute");
