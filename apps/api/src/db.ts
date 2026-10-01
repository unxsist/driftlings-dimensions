/**
 * The database the API talks to: plain SQL with `?` parameters, async so it fits SQLite on Node
 * (`adapters/sqlite.ts`), Cloudflare D1, libSQL or anything else SQLite-flavoured.
 *
 * There are no interactive transactions (D1 has none): a write that must be atomic is one
 * `batch` of statements, written so that no statement depends on reading the result of another.
 */
export type Param = string | number | bigint | null | Uint8Array;

/** One prepared statement and its parameters. */
export interface Stmt {
  sql: string;
  params: Param[];
}

export interface RunResult {
  /** Rows inserted, updated or deleted. */
  changes: number;
}

export type Row = Record<string, unknown>;

export interface Db {
  /** The first row, or undefined. */
  get<T = Row>(sql: string, ...params: Param[]): Promise<T | undefined>;
  all<T = Row>(sql: string, ...params: Param[]): Promise<T[]>;
  run(sql: string, ...params: Param[]): Promise<RunResult>;
  /** Run statements in order, all or nothing. */
  batch(stmts: Stmt[]): Promise<RunResult[]>;
  /** Run a script of several statements (migrations). */
  exec(sql: string): Promise<void>;
}

/** Build a statement for `batch`. */
export function sql(text: string, ...params: Param[]): Stmt {
  return { sql: text, params };
}

/** A migration: a name (applied in name order) and its SQL script. */
export interface Migration {
  name: string;
  sql: string;
}

/** Apply every migration not applied yet, each in its own transaction. Returns the names applied. */
export async function migrate(db: Db, migrations: Migration[]): Promise<string[]> {
  await db.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  const done = new Set((await db.all<{ name: string }>("SELECT name FROM _migrations")).map((r) => r.name));
  const applied: string[] = [];
  for (const m of [...migrations].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(m.name)) continue;
    const name = m.name.replace(/'/g, "''");
    try {
      await db.exec(`BEGIN;\n${m.sql}\n;INSERT INTO _migrations (name, applied_at) VALUES ('${name}', ${Date.now()});\nCOMMIT;`);
    } catch (e) {
      await db.exec("ROLLBACK").catch(() => undefined);
      throw new Error(`migration ${m.name} failed: ${(e as Error).message}`);
    }
    applied.push(m.name);
  }
  return applied;
}
