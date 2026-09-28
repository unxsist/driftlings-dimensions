import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sql, type SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbHandle {
  db: Db;
  kind: "pglite" | "postgres";
  close(): Promise<void>;
}

export const DEFAULT_PGLITE_DIR = fileURLToPath(new URL("../../data/pglite", import.meta.url));

export interface CreateDbOptions {
  /** postgres:// URL. When set, postgres-js is used; otherwise PGlite. */
  databaseUrl?: string;
  /** PGlite data dir, or "memory://" for an in-memory database. */
  pgliteDir?: string;
}

export async function createDb(opts: CreateDbOptions = {}): Promise<DbHandle> {
  let handle: DbHandle;
  if (opts.databaseUrl) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const client = postgres(opts.databaseUrl, { max: 10, onnotice: () => {} });
    handle = {
      db: drizzle(client, { schema }) as unknown as Db,
      kind: "postgres",
      close: () => client.end(),
    };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const dir = opts.pgliteDir ?? DEFAULT_PGLITE_DIR;
    if (!dir.startsWith("memory://")) mkdirSync(dir, { recursive: true });
    const client = new PGlite(dir);
    await client.waitReady;
    handle = {
      db: drizzle(client, { schema }) as unknown as Db,
      kind: "pglite",
      close: () => client.close(),
    };
  }
  await bootstrap(handle.db);
  return handle;
}

export async function bootstrap(db: Db): Promise<void> {
  for (const stmt of schema.BOOTSTRAP_SQL) await db.execute(sql.raw(stmt));
}

/** Run raw SQL and return rows, normalising PGlite ({rows}) vs postgres-js (array) results. */
export async function queryRows<T>(db: Db, query: SQL): Promise<T[]> {
  const r = (await db.execute(query)) as unknown;
  if (Array.isArray(r)) return r as T[];
  return ((r as { rows?: T[] }).rows ?? []) as T[];
}
