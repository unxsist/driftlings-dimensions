import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fsBlobs } from "../src/adapters/fsBlobs";
import { readMigrations } from "../src/adapters/nodeEnv";
import { sqliteDb } from "../src/adapters/sqlite";
import { migrate, sql } from "../src/db";
import { dbRateLimiter, memoryRateLimiter } from "../src/limits";
import { hotScore } from "../src/levelStore";
import { normaliseCode } from "../src/crypto";

describe("database", () => {
  it("applies migrations once", async () => {
    const db = sqliteDb(":memory:");
    expect(await migrate(db, readMigrations())).toEqual(["0001_init.sql", "0002_insights.sql"]);
    expect(await migrate(db, readMigrations())).toEqual([]);
    const tables = (await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).map((r) => r.name);
    for (const t of ["players", "sessions", "identities", "magic_links", "oauth_states", "auth_codes", "levels", "levels_fts", "likes", "plays", "best_scores", "reports", "mod_actions", "run_mismatches", "quotas",
      "tm_installs", "tm_sessions", "tm_events", "tm_progress", "stat_hourly", "stat_daily", "api_minutes", "api_hours", "api_errors"]) expect(tables).toContain(t);
  });

  it("rolls back a failed migration", async () => {
    const db = sqliteDb(":memory:");
    await expect(migrate(db, [{ name: "0001_bad.sql", sql: "CREATE TABLE a (x); INSERT INTO nowhere VALUES (1);" }])).rejects.toThrow(/0001_bad/);
    expect(await db.all("SELECT name FROM sqlite_master WHERE name = 'a'")).toEqual([]);
    expect(await db.all("SELECT * FROM _migrations")).toEqual([]);
  });

  it("runs a batch all or nothing", async () => {
    const db = sqliteDb(":memory:");
    await db.exec("CREATE TABLE t (k TEXT PRIMARY KEY)");
    await expect(db.batch([sql("INSERT INTO t VALUES (?)", "a"), sql("INSERT INTO t VALUES (?)", "a")])).rejects.toThrow(/UNIQUE/);
    expect(await db.all("SELECT * FROM t")).toEqual([]);
    expect(await db.batch([sql("INSERT INTO t VALUES (?)", "a"), sql("INSERT INTO t VALUES (?)", "b")])).toEqual([{ changes: 1 }, { changes: 1 }]);
  });
});

describe("rate limits", () => {
  const inDb = async (now: () => number) => {
    const db = sqliteDb(":memory:");
    await migrate(db, readMigrations());
    return dbRateLimiter(db, now);
  };
  for (const [name, make] of [["database", inDb], ["memory", async (now: () => number) => memoryRateLimiter(now)]] as const) {
    it(`${name}: counts within a window and refills after it`, async () => {
      let t = 1_000_000_000_000;
      const lim = await make(() => t);
      for (let k = 0; k < 3; k++) expect((await lim.take("k", 3, 60)).ok).toBe(true);
      const full = await lim.take("k", 3, 60);
      expect(full.ok).toBe(false);
      expect(full.retryAfter).toBeGreaterThan(0);
      expect(full.retryAfter).toBeLessThanOrEqual(60);
      expect(await lim.used("k", 60)).toBe(3);
      expect((await lim.take("other", 3, 60)).ok).toBe(true);
      t += 60_000;
      expect((await lim.take("k", 3, 60)).ok).toBe(true);
      await lim.prune();
    });
  }
});

describe("bits", () => {
  it("stores blobs in a folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "driftlings-blobs-"));
    try {
      const blobs = fsBlobs(dir);
      await blobs.put("abc-1.png", Uint8Array.from([1, 2, 3]), "image/png");
      expect(await blobs.get("abc-1.png")).toEqual({ body: Uint8Array.from([1, 2, 3]), contentType: "image/png" });
      await blobs.delete("abc-1.png");
      expect(await blobs.get("abc-1.png")).toBeNull();
      await expect(blobs.get("../escape")).rejects.toThrow(/bad blob key/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads level codes the way people type them", () => {
    expect(normaliseCode("7k3m-9qxa")).toBe("7K3M9QXA");
    expect(normaliseCode("OIL0ABCD")).toBe("0110ABCD");
    expect(normaliseCode("TOOLONGCODE")).toBeNull();
    expect(normaliseCode("UUUUUUUU")).toBeNull();
  });

  it("hot scores favour likes and cool with age", () => {
    const now = 1_000_000_000_000;
    expect(hotScore(10, 10, 5, now, now)).toBeGreaterThan(hotScore(0, 10, 5, now, now));
    expect(hotScore(10, 10, 5, now, now)).toBeGreaterThan(hotScore(10, 10, 5, now - 48 * 3_600_000, now));
  });
});
