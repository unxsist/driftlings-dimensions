import type { HealthResponse } from "@driftlings/net";
import { SIM_VERSION } from "@driftlings/pathsim";
import { api, isApiError } from "./client";

/**
 * Is the community reachable? One cached probe of `GET /api/health`:
 * - "online": the server answered and plays the same simulation as this game.
 * - "outdated": it answered, but with another simulation version (this game needs an update).
 * - "offline": nobody answered (the live site has no server yet, or the network is down).
 */
export type ServerStatus = "online" | "outdated" | "offline";

/** How long an answer stays good (an offline answer is re-checked sooner). */
const FRESH_MS = 60_000;
const FRESH_OFFLINE_MS = 15_000;

let cached: { status: ServerStatus; at: number } | null = null;
let probing: Promise<ServerStatus> | null = null;
const listeners = new Set<(s: ServerStatus) => void>();

async function probe(): Promise<ServerStatus> {
  try {
    const h = await api<HealthResponse>("GET", "/api/health", undefined, { anonymous: true, timeout: 6000 });
    if (!h || h.ok !== true) return "offline";
    return h.simVersion === String(SIM_VERSION) ? "online" : "outdated";
  } catch (e) {
    // The server answered but refused: something's there, yet not one we can talk to.
    if (isApiError(e, "sim_outdated")) return "outdated";
    return "offline";
  }
}

/** The community's status, probing at most once a minute (pass `fresh` to ask again now). */
export function serverStatus(fresh = false): Promise<ServerStatus> {
  const now = Date.now();
  if (!fresh && cached && now - cached.at < (cached.status === "offline" ? FRESH_OFFLINE_MS : FRESH_MS)) return Promise.resolve(cached.status);
  if (probing) return probing;
  probing = probe().then((status) => {
    const changed = cached?.status !== status;
    cached = { status, at: Date.now() };
    probing = null;
    if (changed) for (const l of listeners) l(status);
    return status;
  });
  return probing;
}

/** The last known status without asking (null before the first probe). */
export const lastStatus = (): ServerStatus | null => cached?.status ?? null;

/** Called whenever the status changes. Returns a function that stops listening. */
export function onStatus(listener: (s: ServerStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A request just failed for want of a server: remember that until the next probe. */
export function markOffline(): void {
  const was = cached?.status;
  cached = { status: "offline", at: Date.now() };
  if (was !== "offline") for (const l of listeners) l("offline");
}

/** Forget the cached answer (tests, or after changing the API address). */
export function resetStatus(): void {
  cached = null;
  probing = null;
}

// Coming back online is a good moment to look again.
if (typeof window !== "undefined") window.addEventListener("online", () => void serverStatus(true));
