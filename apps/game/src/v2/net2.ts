import type { Replay2 } from "@lr/sim2";
import { api } from "../net";

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? `${location.protocol}//${location.hostname}:8787`;

/** Submit a v2 run for server-side re-simulation. Returns a short line for the results card. */
export async function submitReplay2(r: Replay2, claimedScore: number): Promise<string> {
  try {
    const token = api.getToken() ?? (await api.createAnon()).token;
    // Plain JSON: any skill the sim gains is sent as-is (the v1 byte format has a fixed skill list).
    const bytes = new TextEncoder().encode(JSON.stringify(r.inputs));
    const res = await fetch(`${BASE}/api/v2/runs`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ levelId: r.levelId, simVersion: r.simVersion, inputs: btoa(String.fromCharCode(...bytes)), ticks: r.ticks, seed: r.seed ?? 1, claimedScore }),
    });
    const j = (await res.json()) as { rank?: number; personalBest?: boolean; message?: string; verifyMs?: number };
    if (!res.ok) return `the leaderboard said no: ${j.message ?? res.status}`;
    return `verified by the server ✓ · rank #${j.rank}${j.personalBest ? " · personal best!" : ""}`;
  } catch {
    return "leaderboard is offline. Your score is still yours ✿";
  }
}
