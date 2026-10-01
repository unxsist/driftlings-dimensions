import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import type { Db, Param, Row, RunResult, Stmt } from "../db";

/** The `Db` on Node's built-in SQLite. `path` is a file, or ":memory:" for tests. */
export function sqliteDb(path: string): Db & { close(): void } {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;");
  const cache = new Map<string, StatementSync>();
  const prep = (text: string) => {
    let s = cache.get(text);
    if (!s) {
      s = db.prepare(text);
      cache.set(text, s);
    }
    return s;
  };
  const args = (params: Param[]) => params as SQLInputValue[];
  // Rows come back with a null prototype; give them a plain one so they spread and compare normally.
  const plain = <T>(r: unknown) => (r ? ({ ...(r as object) } as T) : undefined);
  const run = (s: Stmt): RunResult => ({ changes: Number(prep(s.sql).run(...args(s.params)).changes) });
  return {
    async get<T = Row>(text: string, ...params: Param[]) {
      return plain<T>(prep(text).get(...args(params)));
    },
    async all<T = Row>(text: string, ...params: Param[]) {
      return prep(text).all(...args(params)).map((r) => plain<T>(r)!);
    },
    async run(text: string, ...params: Param[]) {
      return run({ sql: text, params });
    },
    async batch(stmts: Stmt[]) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const out = stmts.map(run);
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    async exec(text: string) {
      db.exec(text);
    },
    close() {
      db.close();
    },
  };
}
