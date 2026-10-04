import type { CommunityInsight, FunnelInsight, HealthInsight, InsightRange, MixInsight, PlayersInsight } from "@driftlings/net";
import { authed } from "./account";

/** The owner's insights (admins only; everyone else gets ApiError `forbidden`). */

const read = <T>(part: string) => (range: InsightRange, signal?: AbortSignal) => authed<T>("GET", `/api/insights/${part}?range=${range}`, undefined, { signal, timeout: 20_000 });

export const insightPlayers = read<PlayersInsight>("players");
export const insightFunnel = read<FunnelInsight>("funnel");
export const insightMix = read<MixInsight>("mix");
export const insightCommunity = read<CommunityInsight>("community");
export const insightHealth = read<HealthInsight>("health");
