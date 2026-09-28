import { createApp } from "./app";
import { createDb } from "./db/client";
import { VerifyPool } from "./verify/pool";

const port = Number(process.env.PORT ?? 8787);
const handle = await createDb({ databaseUrl: process.env.DATABASE_URL, pgliteDir: process.env.PGLITE_DIR });
const poolSize = Number(process.env.VERIFY_WORKERS ?? Math.min(4, Math.max(2, navigator.hardwareConcurrency - 1 || 2)));
const verifier = new VerifyPool({ size: poolSize, timeoutMs: Number(process.env.VERIFY_TIMEOUT_MS ?? 5000) });
const app = createApp({ db: handle.db, dbKind: handle.kind, verifier });

const server = Bun.serve({ port, fetch: app.fetch });
console.log(`[server] Driftlings API on http://localhost:${server.port} (db: ${handle.kind}, verify workers: ${poolSize})`);

let stopping = false;
async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  console.log("[server] shutting down");
  await server.stop();
  verifier.close();
  await handle.close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
