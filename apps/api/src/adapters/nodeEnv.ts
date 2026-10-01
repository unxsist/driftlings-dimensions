import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import type { Env } from "../config";
import type { Migration } from "../db";
import type { GameRules } from "../game";
import { sqliteDb } from "./sqlite";

/** Node-only plumbing shared by the server entry and the admin script: paths, .env, migrations. */

/** apps/api */
export const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const REPO = resolve(API_DIR, "../..");

/** apps/api/.env (if there is one) under the real environment, which wins. */
export function readEnv(): Env {
  const file = join(API_DIR, ".env");
  const fromFile = existsSync(file) ? (parseEnv(readFileSync(file, "utf8")) as Env) : {};
  return { ...fromFile, ...process.env };
}

const inApi = (p: string) => (isAbsolute(p) ? p : join(API_DIR, p));

export const dbPath = (env: Env) => inApi(env.DB_PATH || "data/driftlings.sqlite");
export const blobsDir = (env: Env) => inApi(env.BLOBS_DIR || "data/blobs");

/** Every `migrations/*.sql`, by name. */
export function readMigrations(): Migration[] {
  const dir = join(API_DIR, "migrations");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), "utf8") }));
}

/** The database file, created (with its folder) if needed. */
export function openDb(env: Env) {
  const path = dbPath(env);
  mkdirSync(dirname(path), { recursive: true });
  return sqliteDb(path);
}

/** The campaign's level files, read from packages/levels3/levels. */
export function campaignFromDisk() {
  const dir = join(REPO, "packages/levels3/levels");
  return {
    read(file: string): string | null {
      if (!/^[a-z0-9-]+$/.test(file)) return null;
      const path = join(dir, `${file}.level.json5`);
      return existsSync(path) ? readFileSync(path, "utf8") : null;
    },
  };
}

/** The game rules: the real ones, or the stand-in when `GAME_RULES=fake`. */
export async function loadGameRules(env: Env): Promise<GameRules> {
  if (env.GAME_RULES === "fake") {
    const { fakeGame } = await import("../fakeGame");
    return fakeGame();
  }
  try {
    const { realGameRules } = await import("../gameRules");
    const rules = realGameRules(campaignFromDisk());
    if (!rules.simVersion || rules.simVersion === "undefined") throw new Error("pathsim has no SIM_VERSION yet");
    return rules;
  } catch (e) {
    throw new Error(
      `The real game rules didn't load (${(e as Error).message}).\n` +
        "pathsim's replay verifier may not be merged yet: set GAME_RULES=fake in apps/api/.env to run on the stand-in.",
    );
  }
}
