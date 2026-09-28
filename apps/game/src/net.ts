import { createApi, OfflineError, type Api, type LeaderboardResponse, type SubmitRunResponse } from "@lr/net";
import { encodeInputs, type Replay } from "@lr/sim";

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? `${location.protocol}//${location.hostname}:8787`;

export const api: Api = createApi({ baseUrl: BASE });

export let online = true;

/** Submit a run for server-side replay verification; queues it for later when offline. */
export async function submitRun(replay: Replay, claimedScore: number, daily?: number): Promise<SubmitRunResponse | null> {
  try {
    const r = await api.submitRunQueued({
      levelId: replay.levelId, simVersion: replay.simVersion, inputs: encodeInputs(replay.inputs), ticks: replay.ticks, rewinds: replay.rewinds,
      perks: replay.perks ?? [], mods: replay.mods ?? [], claimedScore, ...(daily !== undefined ? { daily } : {}),
    });
    online = true;
    return r.queued ? null : r.result;
  } catch (e) {
    if (e instanceof OfflineError) online = false;
    console.warn("Run submission failed", e);
    return null;
  }
}

export async function board(levelId: string, type: "score" | "time" | "saved" = "score", scope: "global" | "friends" | "daily" = "global"): Promise<LeaderboardResponse | null> {
  try {
    const r = await api.leaderboard(levelId, { type, scope, limit: 20 });
    online = true;
    return r;
  } catch (e) {
    if (e instanceof OfflineError) online = false;
    return null;
  }
}

export function flush() {
  api.flushQueue().catch(() => {});
}
