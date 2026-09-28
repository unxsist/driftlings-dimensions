import { encodeInputs, runReplay, SIM_VERSION, type Input, type Level } from "@lr/sim";
import { getLevelDef, runSolution } from "@lr/levels";
import type { AuthResponse, SubmitRunRequest } from "@lr/net/types";
import { createApp } from "../src/app";
import { createDb, type DbHandle } from "../src/db/client";
import { VerifyPool } from "../src/verify/pool";

export interface TestServer {
  app: ReturnType<typeof createApp>;
  handle: DbHandle;
  pool: VerifyPool;
  close(): Promise<void>;
  req(method: string, path: string, opts?: { token?: string; body?: unknown }): Promise<{ status: number; body: any }>;
  anon(): Promise<AuthResponse>;
}

export async function startTestServer(now = new Date("2026-09-28T12:00:00Z")): Promise<TestServer> {
  const handle = await createDb({ pgliteDir: "memory://" });
  const pool = new VerifyPool({ size: 2, timeoutMs: 20_000 });
  const app = createApp({ db: handle.db, dbKind: handle.kind, verifier: pool, rateLimits: null, now: () => now });
  const req: TestServer["req"] = async (method, path, opts = {}) => {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return {
    app,
    handle,
    pool,
    req,
    anon: async () => (await req("POST", "/api/auth/anon")).body as AuthResponse,
    close: async () => {
      pool.close();
      await handle.close();
    },
  };
}

export const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

/** A valid, solved replay for a campaign level (via its golden solution). */
export function solvedReplay(levelId: string): { level: Level; inputs: Input[]; ticks: number } {
  const def = getLevelDef(levelId);
  if (!def) throw new Error(`no level ${levelId}`);
  const { sim, inputs } = runSolution(def.level, def.solution);
  return { level: def.level, inputs, ticks: sim.tick };
}

/** Build a run submission with the correct claimed score (computed locally, like the client does). */
export function runBody(level: Level, inputs: Input[], ticks: number, extra: Partial<SubmitRunRequest> = {}): SubmitRunRequest {
  const perks = extra.perks ?? [];
  const rewinds = extra.rewinds ?? 0;
  const score = runReplay(level, { simVersion: SIM_VERSION, levelId: level.id, inputs, ticks, rewinds, perks, mods: [] }).score.total;
  return {
    levelId: level.id,
    simVersion: SIM_VERSION,
    inputs: b64(encodeInputs(inputs)),
    ticks,
    rewinds,
    perks,
    mods: [],
    claimedScore: score,
    ...extra,
  };
}
